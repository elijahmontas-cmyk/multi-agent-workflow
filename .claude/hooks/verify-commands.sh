# The project's check commands, in one place. Sourced by verify.sh and reviewer-bash-guard.sh.
#
# Leave a value empty to skip that step. When you set one, also add it to
# .claude/settings.json permissions.allow as "Bash(<command> *)" so agents can run it without a prompt.
#
# No lint, typecheck or test command was found when this was set up: the repository was empty
# (no package.json, Makefile, pyproject.toml or similar). Examples:
#   LINT_CMD="npm run lint"     TYPECHECK_CMD="npm run typecheck"     TEST_CMD="npm run test"
#   LINT_CMD="ruff check ."     TYPECHECK_CMD="mypy ."                TEST_CMD="pytest -q"

LINT_CMD=""
TYPECHECK_CMD=""
TEST_CMD=""
