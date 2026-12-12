#!/usr/bin/env bash
# Runs the project's checks in order: lint, typecheck, test. Stops at the first failure.
#
#   Usage: verify.sh [dir]
#   dir defaults to the current directory. The reviewer passes a task's worktree path.
#
# Exit 0: every configured step passed.
# Exit 2: a step failed. One line goes to stdout ("verify failed at <step>") and the last 60
#         lines of that step's output go to stderr. As a TeammateIdle or TaskCompleted hook,
#         exit 2 blocks the idle or the completion and sends stderr back as feedback. The stdout
#         line matters: with empty stdout, a "No such file" error in stderr makes exit 2 non-blocking.
#
# The commands come from verify-commands.sh, next to this file. Empty commands are skipped.

set -uo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

fail_setup() {
  echo "verify failed at setup"
  echo "verify.sh: $1" >&2
  exit 2
}

[[ -f "$here/verify-commands.sh" ]] || fail_setup "missing $here/verify-commands.sh"
# shellcheck source=verify-commands.sh
source "$here/verify-commands.sh"

target="${1:-$PWD}"
cd "$target" 2>/dev/null || fail_setup "cannot enter directory: $target"

log="$(mktemp)"
trap 'rm -f "$log"' EXIT

ran=0
skipped=()
for step in lint typecheck test; do
  case "$step" in
    lint)      cmd="${LINT_CMD:-}" ;;
    typecheck) cmd="${TYPECHECK_CMD:-}" ;;
    test)      cmd="${TEST_CMD:-}" ;;
  esac

  if [[ -z "$cmd" ]]; then
    skipped+=("$step")
    continue
  fi

  # stdin from /dev/null: as a hook, stdin carries the hook JSON, which no test runner should read.
  if ! bash -c "$cmd" </dev/null >"$log" 2>&1; then
    echo "verify failed at $step"
    tail -n 60 "$log" >&2
    exit 2
  fi
  ran=$((ran + 1))
done

msg="verify passed in $PWD: $ran of 3 steps ran"
if (( ${#skipped[@]} > 0 )); then
  msg+="; not configured: ${skipped[*]} (set them in .claude/hooks/verify-commands.sh)"
fi
echo "$msg"
exit 0
