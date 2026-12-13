#!/usr/bin/env bash
# Appends one event to a run's message log, orchestration/messages/<run_id>.jsonl: the only
# writer of that file (dashboard/MESSAGES.md). Used by agents (through Bash), by the dashboard
# server (for the owner's decisions) and by deliver.sh (receipts).
#
#   message.sh <type> [json] the event's other fields as JSON: the second argument, or else
#                            standard input. Agents pass it as the argument, so the allow rule
#                            Bash(.claude/hooks/message.sh *) covers the call; the dashboard
#                            server sends it on standard input and never builds a command line.
#
# Input: {"run_id"?, "from"?, "to"?, "thread"?, "task_id"?, "refers_to"?, "body"}
#   run_id   default: the open run in orchestration/run.json. It must match
#            <yyyymmddThhmmssZ>-<6 hex> and be a run that exists here (run.json or its event log).
#   from/to  defaults by type: team types come from {"role":"team"} to {"role":"owner"}; owner
#            types from {"role":"owner"} to {"role":"team"}; delivered from {"role":"hook"}.
#   thread   default: the new event's own id. A question or review_request in an existing thread
#            is a new revision of it.
# Set here, never by the sender: v, id, ts, type, task_state (the task's status and attempts
# from task-graph.json, and the plan's first line), and for a question or review_request its
# revision and body_hash (sha256 of the body without those two fields, keys sorted).
#
# Prints the new event's id. Exit 1, with the reason on stderr and nothing written, for an
# unknown type, a bad or unknown run, a body missing a required field, or an event over 16 KB
# after cutting long text.

set -uo pipefail

die() { echo "message.sh: $*" >&2; exit 1; }
command -v jq >/dev/null 2>&1 || die "jq is required"

type="${1:-}"
case "$type" in
  notify | question | review_request | read | acted_on) side=team ;;
  reply | direction | stop_request) side=owner ;;
  delivered) side=hook ;;
  *) die "unknown type \"$type\": one of notify, question, review_request, reply, direction, stop_request, delivered, read, acted_on" ;;
esac

if (( $# >= 2 )); then input="$2"; else input="$(cat)"; fi
jq -e 'type == "object"' >/dev/null 2>&1 <<<"$input" || die "standard input must be a JSON object"

# Nobody but the owner's side writes as the owner: a team or hook event can't claim to be from the
# owner (or the hook), whatever its "from" says.
claimed="$(jq -r '.from.role // empty' <<<"$input")"
case "$side:$claimed" in
  *:) ;;
  team:team | team:agent | owner:owner | hook:hook) ;;
  *) die "a $type event can't be from \"$claimed\"" ;;
esac

project="${CLAUDE_PROJECT_DIR:-$PWD}"
o="$project/orchestration"
run_id="$(jq -r '.run_id // empty' <<<"$input")"
if [[ -z "$run_id" && -f "$o/run.json" ]]; then
  run_id="$(jq -r 'select(.ended_at == "") | .run_id // empty' "$o/run.json" 2>/dev/null)"
fi
[[ -n "$run_id" ]] || die "no run_id given and no open run in $o/run.json"
[[ "$run_id" =~ ^[0-9]{8}T[0-9]{6}Z-[0-9a-f]{6}$ ]] || die "run_id \"$run_id\" is not <yyyymmddThhmmssZ>-<6 hex>"
known=""
[[ -f "$o/run.json" ]] && [[ "$(jq -r '.run_id // empty' "$o/run.json" 2>/dev/null)" == "$run_id" ]] && known=1
[[ -f "$o/logs/$run_id.jsonl" ]] && known=1
[[ -n "$known" ]] || die "run $run_id doesn't exist here"

# Required body fields by type.
case "$type" in
  notify) need='.text' ;;
  question) need='.summary, .text, .what_changes, .undo' ;;
  review_request) need='.summary, .what, .what_changes, .undo' ;;
  reply) need='.decision' ;;
  direction) need='.text' ;;
  stop_request) need='.mode' ;;
  delivered) need='.via' ;;
  read | acted_on) need='.agent_id' ;;
esac
missing="$(jq -r --arg need "$need" '
  .body as $b | ($need | split(", ") | map(ltrimstr("."))) as $keys
  | [$keys[] | select(($b // {})[.] | type != "string")] | join(", ")' <<<"$input")"
[[ -z "$missing" ]] || die "$type body needs string field(s): $missing"
case "$type" in
  reply) jq -e '.body.decision | IN("approve","edit","reply","decline")' >/dev/null <<<"$input" || die "reply decision must be approve, edit, reply or decline"
         jq -e '.refers_to.id | type == "string" and length > 0' >/dev/null <<<"$input" || die "a reply needs refers_to.id" ;;
  stop_request) jq -e '.body.mode | IN("after_step","now")' >/dev/null <<<"$input" || die "stop_request mode must be after_step or now"
                jq -e '.body.confirmed == true' >/dev/null <<<"$input" || die "a stop_request needs confirmed: true" ;;
  delivered) jq -e '.body.via | IN("PostToolUse","Stop","SessionStart","SIGINT")' >/dev/null <<<"$input" || die "delivered via must be PostToolUse, Stop, SessionStart or SIGINT"
             jq -e '.refers_to.id | type == "string" and length > 0' >/dev/null <<<"$input" || die "delivered needs refers_to.id" ;;
  read | acted_on) jq -e '.refers_to.id | type == "string" and length > 0' >/dev/null <<<"$input" || die "$type needs refers_to.id" ;;
esac

log="$o/messages/$run_id.jsonl"
mkdir -p "$o/messages" || die "can't create $o/messages"

# task_state: a snapshot for expiry (MESSAGES.md rule 3).
task_id="$(jq -r '.task_id // ""' <<<"$input")"
status="" attempts=0
if [[ -n "$task_id" && -f "$o/task-graph.json" ]]; then
  status="$(jq -r --arg t "$task_id" '[.tasks[]? | select(.task_id == $t)][0].status // ""' "$o/task-graph.json" 2>/dev/null)"
  attempts="$(jq -r --arg t "$task_id" '[.tasks[]? | select(.task_id == $t)][0].attempts // 0' "$o/task-graph.json" 2>/dev/null)"
fi
spec=""
[[ -f "$o/spec.md" ]] && spec="$(head -n 1 "$o/spec.md" | sed -n 's/^Status: *\([A-Z]*\).*/\1/p')"

sha256() { if command -v sha256sum >/dev/null 2>&1; then sha256sum | cut -d' ' -f1; else shasum -a 256 | cut -d' ' -f1; fi; }

now_ms() { node -e 'process.stdout.write(new Date().toISOString())' 2>/dev/null || date -u +%Y-%m-%dT%H:%M:%S.000Z; }

lock="$o/messages/.lock"
for _ in $(seq 1 100); do mkdir "$lock" 2>/dev/null && break; sleep 0.05; done
[[ -d "$lock" ]] || die "the message log is locked"
trap 'rmdir "$lock" 2>/dev/null' EXIT

ts="$(now_ms)"
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
id="m-$stamp-$(od -An -N3 -tx1 /dev/urandom | tr -d ' \n')"
thread="$(jq -r '.thread // empty' <<<"$input")"
[[ -n "$thread" ]] || thread="$id"

# Long text is cut so one event stays under 16 KB (MESSAGES.md rule 6).
body="$(jq -c '(.body // {}) | with_entries(if (.value | type) == "string" and (.value | length) > 4000
  then .value = (.value[0:4000] + " (cut: \((.value | length) - 4000) characters)") else . end)' <<<"$input")"

revision=null body_hash='""'
if [[ "$type" == question || "$type" == review_request ]]; then
  last=0
  [[ -f "$log" ]] && last="$(jq -Rn --arg t "$thread" '[inputs | fromjson? | select(.thread == $t and (.type == "question" or .type == "review_request")) | .body.revision // 0] | max // 0' "$log")"
  revision=$((last + 1))
  body_hash="\"$(jq -cS 'del(.revision, .body_hash)' <<<"$body" | tr -d '\n' | sha256)\""
fi

case "$side" in
  team) dfrom='{"role":"team"}' dto='{"role":"owner"}' ;;
  owner) dfrom='{"role":"owner"}' dto='{"role":"team"}' ;;
  hook) dfrom='{"role":"hook"}' dto='{"role":"owner"}' ;;
esac

line="$(jq -c --arg id "$id" --arg ts "$ts" --arg run "$run_id" --arg type "$type" --arg thread "$thread" \
  --arg st "$status" --argjson at "${attempts:-0}" --arg spec "$spec" --argjson body "$body" \
  --argjson rev "$revision" --argjson hash "$body_hash" --argjson dfrom "$dfrom" --argjson dto "$dto" '
  {v: 1, id: $id, ts: $ts, run_id: $run, type: $type,
   from: (.from // $dfrom), to: (.to // $dto), thread: $thread, task_id: (.task_id // ""),
   task_state: {status: $st, attempts: $at, spec: $spec},
   refers_to: (.refers_to // null),
   body: (if $rev == null then $body else $body + {revision: $rev, body_hash: $hash} end)}' <<<"$input")" || die "couldn't build the event"
(( ${#line} <= 16384 )) || die "the event is over 16 KB"
printf '%s\n' "$line" >>"$log" || die "couldn't append to $log"
echo "$id"
