#!/usr/bin/env bash
# Records what an agent and a run cost, and how many turns they took, in the run's event log
# (orchestration/logs/<run_id>.jsonl, the same file event-log.sh appends to). Read by the dashboard.
#
#   SubagentStop          one "AgentUsage" line for the subagent, from agent_transcript_path
#   Stop, SessionEnd      one "RunUsage" line for the run: the lead's transcript (transcript_path)
#                         plus the newest AgentUsage line of each subagent already in the log
#
# Line: {"ts","run_id","event","session_id","agent_id","agent_type","responses","turns","models",
#        "unpriced","tokens":{"input","output","cache_read","cache_write_5m","cache_write_1h"},
#        "cost_usd","price_table"}
#   RunUsage also has "lead_cost_usd", "agents_cost_usd" and "agents".
#
# How it counts (dashboard/CONTRACT.md, "Cost and turns"):
#   - a model response is one message.id; it can span several transcript lines, the last one wins;
#   - turns: the transcript's "user" lines. On every saved eval run this equals the num_turns
#     Claude Code reports, which is what --max-turns limits;
#   - cost: tokens times dashboard/prices.json. A model missing from the table makes cost_usd null
#     ("not recorded"), never 0, and is named in "unpriced".
#
# Runs synchronously (not async): under claude -p, async hooks still running at teardown are
# killed, which would lose the final line. It only reads transcripts and appends one line.
# Logs nothing when no run is open, except at SessionEnd for the run this session logged to.
# Never blocks and never fails the event: it always exits 0 and prints nothing.

set -uo pipefail

input="$(cat)"
command -v jq >/dev/null 2>&1 || exit 0

field() { jq -r "$1 // empty" <<<"$input" 2>/dev/null; }
event="$(field .hook_event_name)"
cwd="$(field .cwd)"
project="${CLAUDE_PROJECT_DIR:-$cwd}"
[[ -n "$project" ]] || exit 0
o="$project/orchestration"
prices="$project/dashboard/prices.json"
session="$(field .session_id)"

case "$event" in
  SubagentStop) file="$(field .agent_transcript_path)"; kind=AgentUsage ;;
  Stop | SessionEnd) file="$(field .transcript_path)"; kind=RunUsage ;;
  *) exit 0 ;;
esac
[[ -n "$file" && -f "$file" ]] || exit 0

# The run: the open one in run.json. At SessionEnd, run-record.sh may have just closed it, so a
# closed run counts too if this session already logged to it.
[[ -f "$o/run.json" ]] || exit 0
run_id="$(jq -r '.run_id // ""' "$o/run.json" 2>/dev/null)"
ended="$(jq -r '.ended_at // ""' "$o/run.json" 2>/dev/null)"
[[ "$run_id" =~ ^[A-Za-z0-9._-]+$ ]] || exit 0
log="$o/logs/$run_id.jsonl"
if [[ -n "$ended" ]]; then
  [[ "$event" == SessionEnd && -n "$session" && -f "$log" ]] || exit 0
  grep -qF "\"session_id\":\"$session\"" "$log" 2>/dev/null || exit 0
fi
mkdir -p "$o/logs" 2>/dev/null || exit 0

table='{"models":{}}'
[[ -f "$prices" ]] && { table="$(jq -c . "$prices" 2>/dev/null)" || table='{"models":{}}'; }

summary="$(jq -Rnc --argjson p "$table" '
  [inputs | fromjson? | select(type == "object")] as $lines
  | ($p.models // {}) as $m
  | ([$lines[] | select(.type == "user")] | length) as $turns
  | [$lines[] | select(.type == "assistant" and (.message.id | type) == "string" and (.message.usage | type) == "object")]
  | (reduce .[] as $x ({}; .[$x.message.id] = $x.message)) | [.[]]
  | map(.usage as $u
      | ($u.cache_creation.ephemeral_1h_input_tokens // 0) as $h
      | {model: (.model // ""), input: ($u.input_tokens // 0), output: ($u.output_tokens // 0),
         read: ($u.cache_read_input_tokens // 0), w1: $h, w5: (($u.cache_creation_input_tokens // 0) - $h)}
      | (.input + .output + .read + .w5 + .w1) as $all
      | select($all > 0)
      | . + {cost: ($m[.model] as $pp
          | if $pp == null then null
            else ((if $pp.long_context != null and (.input + .read + .w5 + .w1) > $pp.long_context.over_input_tokens then $pp.long_context else $pp end) as $q
              | (.input * $q.input + .w5 * $q.cache_write_5m + .w1 * $q.cache_write_1h + .read * $q.cache_read + .output * $q.output) / 1000000)
            end)})
  | {responses: length, turns: $turns,
     models: (map(.model) | unique),
     unpriced: (map(select(.cost == null) | .model) | unique),
     tokens: {input: (map(.input) | add // 0), output: (map(.output) | add // 0), cache_read: (map(.read) | add // 0),
              cache_write_5m: (map(.w5) | add // 0), cache_write_1h: (map(.w1) | add // 0)},
     cost_usd: (if any(.[]; .cost == null) then null else (map(.cost) | add // 0) end),
     price_table: ($p.checked // "")}
' <"$file" 2>/dev/null)" || exit 0
[[ -n "$summary" ]] || exit 0

ts="$(date -u +%Y-%m-%dT%H:%M:%S.000Z)"
if [[ "$kind" == AgentUsage ]]; then
  line="$(jq -c --arg ts "$ts" --arg r "$run_id" --argjson in "$input" '
    {ts: $ts, run_id: $r, event: "AgentUsage", session_id: ($in.session_id // ""),
     agent_id: ($in.agent_id // ""), agent_type: ($in.agent_type // "")} + .' <<<"$summary" 2>/dev/null)" || exit 0
else
  # The newest AgentUsage line of each subagent in this run's log.
  agents="[]"
  [[ -f "$log" ]] && { agents="$(jq -Rnc '[inputs | fromjson? | select(type == "object" and .event == "AgentUsage")]
    | (reduce .[] as $a ({}; .[$a.agent_id] = $a)) | [.[]]' <"$log" 2>/dev/null)" || agents="[]"; }
  line="$(jq -c --arg ts "$ts" --arg r "$run_id" --argjson in "$input" --argjson a "$agents" '
    . as $lead
    | ($a | map(.cost_usd)) as $ac
    | (if any($ac[]; . == null) then null else ($ac | add // 0) end) as $agents_cost
    | {ts: $ts, run_id: $r, event: "RunUsage", session_id: ($in.session_id // ""), agent_id: "",
       agent_type: ($in.agent_type // ""), source_event: ($in.hook_event_name // "")}
      + $lead
      + {lead_cost_usd: $lead.cost_usd, agents_cost_usd: $agents_cost, agents: ($a | length),
         unpriced: (($lead.unpriced + ($a | map(.unpriced // []) | add // [])) | unique),
         cost_usd: (if $lead.cost_usd == null or $agents_cost == null then null else $lead.cost_usd + $agents_cost end)}
  ' <<<"$summary" 2>/dev/null)" || exit 0
fi

printf '%s\n' "$line" >>"$log"
exit 0
