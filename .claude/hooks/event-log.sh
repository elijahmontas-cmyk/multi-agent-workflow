#!/usr/bin/env bash
# Background (async) hook for every event: appends one JSON line per hook event to the open run's
# log, and records which implementer is working on which task.
#
# Log: orchestration/logs/<run_id>.jsonl for the run open in orchestration/run.json (see
# run-record.sh), or orchestration/logs/no-run.jsonl when no run is open. Both are gitignored.
# One line per event:
#   {"ts","run_id","project","source","event","session_id","agent_id","agent_type","task_id",
#    "tool_name","tool_use_id","detail","cwd"}
#   detail: a short summary, at most 200 characters: the Bash command, the file path, the
#   subagent type and description, or the notification message. File contents are never logged.
#   last_message: on Stop and SubagentStop only, the agent's last message
#   (last_assistant_message), at most 600 characters. The dashboard uses it to say why a run
#   ended, for example with questions for the owner. Empty on other events.
#
# task_id is found this way:
#   - an implementer: the task whose agent_id in task-graph.json is this agent_id;
#   - a reviewer: the one task in status "review", if exactly one is;
#   - the orchestrator's Agent call: the task id at the start of the call's description ("T1: ...").
# Otherwise it is "".
#
# Linking an implementer to its task: the implementer copies the handoff template to
# orchestration/handoffs/<task_id>.md in its worktree as its first change. On its next event this
# hook finds that file, and sets the task's agent_id, worktree_path and branch in the main
# checkout's task-graph.json (under a lock, written through a temp file). The orchestrator is
# waiting on the Agent call meanwhile, so it doesn't write the file at the same time.
#
# Never blocks and never fails the event: it always exits 0.

set -uo pipefail

input="$(cat)"
command -v jq >/dev/null 2>&1 || exit 0

cwd="$(jq -r '.cwd // empty' <<<"$input" 2>/dev/null)" || exit 0
project="${CLAUDE_PROJECT_DIR:-$cwd}"
[[ -n "$project" ]] || exit 0
o="$project/orchestration"
graph="$o/task-graph.json"
logs="$o/logs"
mkdir -p "$logs" 2>/dev/null || exit 0

agent_id="$(jq -r '.agent_id // empty' <<<"$input")"
agent_type="$(jq -r '.agent_type // empty' <<<"$input")"

# Link an implementer to its task, once per agent.
if [[ "$agent_type" == implementer && -n "$agent_id" && -f "$graph" && "$cwd" == "$project/.claude/worktrees/"* ]]; then
  wt="$project/.claude/worktrees/"
  name="${cwd#"$wt"}"
  root="$wt${name%%/*}"
  shopt -s nullglob
  handoffs=("$root"/orchestration/handoffs/*.md)
  shopt -u nullglob
  if (( ${#handoffs[@]} == 1 )); then
    task="$(basename "${handoffs[0]}" .md)"
    linked="$(jq -r --arg t "$task" '[.tasks[]? | select(.task_id == $t) | .agent_id // ""] | first // "none"' "$graph" 2>/dev/null)"
    if [[ "$linked" != "none" && "$linked" != "$agent_id" ]]; then
      lock="$logs/.task-graph.lock"
      for _ in $(seq 1 50); do
        mkdir "$lock" 2>/dev/null && break
        sleep 0.1
      done
      if [[ -d "$lock" ]]; then
        branch="$(git -C "$root" branch --show-current 2>/dev/null)"
        jq --arg t "$task" --arg a "$agent_id" --arg w "$root" --arg b "$branch" \
          '.tasks |= map(if .task_id == $t then .agent_id = $a | .worktree_path = $w | .branch = $b else . end)' \
          "$graph" >"$graph.tmp.$$" 2>/dev/null && mv "$graph.tmp.$$" "$graph"
        rm -f "$graph.tmp.$$"
        rmdir "$lock" 2>/dev/null
      fi
    fi
  fi
fi

run="{}"
if [[ -f "$o/run.json" ]]; then
  run="$(jq -c 'if (.ended_at // "") == "" then . else {} end' "$o/run.json" 2>/dev/null)" || run="{}"
fi
graph_json="{}"
[[ -f "$graph" ]] && { graph_json="$(jq -c . "$graph" 2>/dev/null)" || graph_json="{}"; }

line="$(jq -c --argjson run "$run" --argjson g "$graph_json" '
  def cut: tostring | if length > 200 then .[0:200] + "…" else . end;
  (.tool_input // {}) as $in
  | (.agent_id // "") as $aid
  | ([$g.tasks[]? | select(.status == "review") | .task_id]) as $in_review
  | {
      ts: (now | (floor | todate | sub("Z$"; "")) + "." + ((. * 1000 | floor) % 1000 | tostring | ("00" + .)[-3:]) + "Z"),
      run_id: ($run.run_id // ""),
      project: ($run.project // ""),
      source: ($run.source // ""),
      event: (.hook_event_name // ""),
      session_id: (.session_id // ""),
      agent_id: $aid,
      agent_type: (.agent_type // ""),
      task_id: (
        if $aid != "" and .agent_type == "implementer" then
          ([$g.tasks[]? | select(.agent_id == $aid) | .task_id] | first // "")
        elif .agent_type == "reviewer" and ($in_review | length) == 1 then $in_review[0]
        elif (.tool_name == "Agent" or .tool_name == "Task") then
          (($in.description // "") | capture("^(?<t>T[0-9]+)\\b") | .t) // ""
        else "" end),
      tool_name: (.tool_name // ""),
      tool_use_id: (.tool_use_id // ""),
      detail: (
        if .tool_name == "Bash" then ($in.command // "")
        elif (.tool_name == "Agent" or .tool_name == "Task") then (($in.subagent_type // "") + ": " + ($in.description // ""))
        elif $in.file_path then $in.file_path
        elif $in.notebook_path then $in.notebook_path
        elif $in.pattern then $in.pattern
        elif .message then .message
        elif .source then .source
        elif .reason then .reason
        else "" end | cut),
      cwd: (.cwd // ""),
      last_message: (if (.hook_event_name == "Stop" or .hook_event_name == "SubagentStop")
        then (.last_assistant_message // "" | tostring | if length > 600 then .[0:600] + "…" else . end) else "" end)
    }' <<<"$input" 2>/dev/null)" || exit 0

id="$(jq -r '.run_id // ""' <<<"$run")"
printf '%s\n' "$line" >>"$logs/${id:-no-run}.jsonl"
exit 0
