#!/usr/bin/env bash
# PreToolUse guard for the reviewer's Bash calls.
# Reads the hook JSON on stdin and checks tool_input.command.
#
# Exit 0: allowed. Exit 2: blocked; the reason on stderr goes back to the reviewer.
#
# Allowed: a single command (no ; & | < > ` $( or newline) that starts with
#   - the LINT, TYPECHECK or TEST command from verify-commands.sh,
#   - git diff, git log or git status,
#   - .claude/hooks/verify.sh, which runs exactly those three commands, optionally in a worktree,
#   - grep or find, which replace the Grep and Glob tools on native macOS/Linux/WSL builds.
#     find may not use an action that runs or writes: -exec, -execdir, -ok, -okdir, -delete,
#     -fprint, -fprint0, -fprintf or -fls.
# A configured command that itself contains ; & | and so on is allowed when matched exactly.
# git diff and git log may not use --output, which writes a file.
#
# --if-reviewer: check only when the hook input's agent_type is "reviewer", and allow every
#   other agent's commands. reviewer.md registers the guard without this flag. The docs don't
#   list frontmatter hooks among the parts of an agent definition applied to a teammate, so
#   settings.json also registers it as a PreToolUse "Bash" hook with this flag, to cover the
#   reviewer as a teammate too.

set -uo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

block() {
  echo "reviewer-bash-guard: blocked: $1" >&2
  echo "Allowed: git diff, git log, git status, .claude/hooks/verify.sh [worktree], grep, find (no -exec, -delete or other actions that run or write), and the lint/typecheck/test commands in .claude/hooks/verify-commands.sh. One command per call. Use Read for anything else, and Grep and Glob when you have them." >&2
  exit 2
}

input="$(cat)"
have_jq=1
command -v jq >/dev/null 2>&1 || have_jq=0

if [[ "${1:-}" == "--if-reviewer" ]]; then
  agent_type=""
  if (( have_jq )); then
    agent_type="$(jq -r '.agent_type // empty' <<<"$input" 2>/dev/null || true)"
  elif grep -Eq '"agent_type"[[:space:]]*:[[:space:]]*"reviewer"' <<<"$input"; then
    agent_type="reviewer"
  fi
  [[ "$agent_type" == "reviewer" ]] || exit 0
fi

(( have_jq )) || block "jq is not installed, so the command can't be checked"

cmd="$(jq -r '.tool_input.command // empty' <<<"$input" 2>/dev/null)" \
  || block "the hook input is not valid JSON"

# Trim leading and trailing whitespace.
cmd="${cmd#"${cmd%%[![:space:]]*}"}"
cmd="${cmd%"${cmd##*[![:space:]]}"}"
[[ -n "$cmd" ]] || block "no command in tool_input.command"

LINT_CMD="" TYPECHECK_CMD="" TEST_CMD=""
if [[ -f "$here/verify-commands.sh" ]]; then
  # shellcheck source=verify-commands.sh
  source "$here/verify-commands.sh"
fi

configured=()
for c in "${LINT_CMD:-}" "${TYPECHECK_CMD:-}" "${TEST_CMD:-}"; do
  [[ -n "$c" ]] && configured+=("$c")
done

# A configured command, exactly as written, is always allowed.
for c in "${configured[@]}"; do
  [[ "$cmd" == "$c" ]] && exit 0
done

# Without this, "git status; rm -rf x" would pass a starts-with check.
meta='[;&|<>`]'
if [[ "$cmd" =~ $meta || "$cmd" == *'$('* || "$cmd" == *$'\n'* || "$cmd" == *$'\r'* ]]; then
  block "one command at a time: no ; & | < > \` \$( or newlines (got: $cmd)"
fi

if [[ "$cmd" == git\ * && " $cmd " == *" --output"* ]]; then
  block "--output writes a file (got: $cmd)"
fi

if [[ "$cmd" == find || "$cmd" == find\ * ]]; then
  for a in -exec -execdir -ok -okdir -delete -fprint -fprint0 -fprintf -fls; do
    if [[ " $cmd " == *" $a "* ]]; then
      block "find $a runs or writes (got: $cmd)"
    fi
  done
fi

prefixes=(
  "${configured[@]}"
  "grep" "find"
  "git diff" "git log" "git status"
  ".claude/hooks/verify.sh" "./.claude/hooks/verify.sh" "bash .claude/hooks/verify.sh"
  "$here/verify.sh" "bash $here/verify.sh"
)
for p in "${prefixes[@]}"; do
  if [[ "$cmd" == "$p" || "$cmd" == "$p "* ]]; then
    exit 0
  fi
done

block "not on the reviewer's list (got: $cmd)"
