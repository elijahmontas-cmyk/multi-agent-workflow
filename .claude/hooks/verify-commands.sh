# The project's check commands, in one place. Sourced by verify.sh and reviewer-bash-guard.sh.
#
# Leave a value empty to skip that step. When you set one, also add it to
# .claude/settings.json permissions.allow as "Bash(<command> *)" so agents can run it without a prompt.
#
# Node + TypeScript: these need a package.json with "lint" and "test" scripts, and
# typescript installed as a devDependency (without it, npx would fetch an unrelated "tsc" package).

LINT_CMD="npm run lint"
TYPECHECK_CMD="npx tsc --noEmit"
TEST_CMD="npm test"
