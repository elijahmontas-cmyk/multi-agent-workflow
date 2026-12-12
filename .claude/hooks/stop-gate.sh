#!/usr/bin/env bash
# Stop and SubagentStop gate. Blocks an agent from finishing while its checks fail:
#
#   orchestrator (Stop)       npm run check-workflow -- --final in the project: every task finished,
#                             each completed branch matches its review, stays in owned_files, removes
#                             no test assertion, and passes verify.sh in its worktree.
#   implementer (SubagentStop) .claude/hooks/verify.sh in its worktree (the hook input's cwd).
#
# Other agents and sessions are not checked. When the agent is already continuing because of this
# hook (stop_hook_active), it is let through, so an agent that has to stop blocked can still stop:
# it gets one push back with the failing output, not a loop.
#
# Exit 0: may stop. Exit 2: keeps going; stderr goes back to the agent.

set -uo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
input="$(cat)"
command -v jq >/dev/null 2>&1 || exit 0

[[ "$(jq -r '.stop_hook_active // false' <<<"$input" 2>/dev/null)" == "true" ]] && exit 0
agent="$(jq -r '.agent_type // empty' <<<"$input" 2>/dev/null)"
event="$(jq -r '.hook_event_name // empty' <<<"$input" 2>/dev/null)"
cwd="$(jq -r '.cwd // empty' <<<"$input" 2>/dev/null)"
project="${CLAUDE_PROJECT_DIR:-$cwd}"

if [[ "$agent" == "orchestrator" && "$event" == "Stop" ]]; then
  if ! out="$(cd "$project" && npm run --silent check-workflow -- --final 2>&1 </dev/null)"; then
    {
      echo "stop-gate: the run isn't finished. check-workflow --final says:"
      echo "$out" | tail -n 40
      echo "Fix these in the task graph or send the task back, then report. If you are stopping to ask the user something, say what is unfinished in your report and stop again."
    } >&2
    exit 2
  fi
  exit 0
fi

if [[ "$agent" == "implementer" && "$event" == "SubagentStop" && "$cwd" == "$project/.claude/worktrees/"* ]]; then
  if ! out="$("$here/verify.sh" "$cwd" 2>&1 </dev/null)"; then
    {
      echo "stop-gate: verify.sh fails in your worktree:"
      echo "$out" | tail -n 60
      echo "Fix it before you report done. If you can't, report result: blocked with this log and stop again."
    } >&2
    exit 2
  fi
fi
exit 0
