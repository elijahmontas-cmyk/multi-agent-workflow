#!/usr/bin/env bash
# PreToolUse guard for Write, Edit, MultiEdit and NotebookEdit. Each workflow agent may write
# only its own artifacts:
#
#   architect     orchestration/spec.md
#   reviewer      orchestration/reviews/<id>.json
#   orchestrator  orchestration/task-graph.json and orchestration/handoffs/<id>.md
#   implementer   files inside its own worktree (.claude/worktrees/<name>/), except the workflow's
#                 rules and records there: CLAUDE.md, .claude/, orchestration/ other than handoffs/
#
# Any other session (no agent_type, or another agent) is not checked, so a person or a
# workflow-PR session can still edit these files. Owned_files inside the worktree are checked
# after the fact by `npm run check-workflow -- --final`.
#
# Exit 0: allowed. Exit 2: blocked; the reason on stderr goes back to the agent.

set -uo pipefail

input="$(cat)"
command -v jq >/dev/null 2>&1 || { echo "write-scope: blocked: jq is not installed" >&2; exit 2; }

agent="$(jq -r '.agent_type // empty' <<<"$input" 2>/dev/null)"
case "$agent" in
  architect|reviewer|orchestrator|implementer) ;;
  *) exit 0 ;;
esac

path="$(jq -r '.tool_input.file_path // .tool_input.notebook_path // empty' <<<"$input" 2>/dev/null)"
cwd="$(jq -r '.cwd // empty' <<<"$input" 2>/dev/null)"
project="${CLAUDE_PROJECT_DIR:-$cwd}"

block() {
  echo "write-scope: blocked: the $agent may not write $path. $1" >&2
  exit 2
}

[[ -n "$path" ]] || block "No file path in the tool input."
[[ "$path" == /* ]] || path="$cwd/$path"
[[ "$path" != *"/../"* && "$path" != *"/./"* ]] || block "Use a plain absolute path."

o="$project/orchestration"
case "$agent" in
  architect)
    [[ "$path" == "$o/spec.md" ]] && exit 0
    block "It writes only $o/spec.md."
    ;;
  reviewer)
    rest="${path#"$o/reviews/"}"
    [[ "$rest" != "$path" && "$rest" != */* && "$rest" == *.json ]] && exit 0
    block "It writes only its review, $o/reviews/<task_id>.json."
    ;;
  orchestrator)
    [[ "$path" == "$o/task-graph.json" ]] && exit 0
    rest="${path#"$o/handoffs/"}"
    [[ "$rest" != "$path" && "$rest" != */* && "$rest" == *.md ]] && exit 0
    block "It writes only $o/task-graph.json and $o/handoffs/<task_id>.md. Only the architect writes spec.md, and only the reviewer writes reviews."
    ;;
  implementer)
    wt="$project/.claude/worktrees/"
    [[ "$cwd" == "$wt"* ]] || block "It must run in its own worktree under $wt (start it with isolation: worktree)."
    name="${cwd#"$wt"}"
    root="$wt${name%%/*}"
    [[ "$path" == "$root/"* ]] || block "It writes only inside its worktree, $root."
    rel="${path#"$root/"}"
    case "$rel" in
      orchestration/handoffs/*.md) exit 0 ;;
      CLAUDE.md|.claude/*|orchestration/*) block "That file is part of the workflow's rules or records." ;;
    esac
    exit 0
    ;;
esac
