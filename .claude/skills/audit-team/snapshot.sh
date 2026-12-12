#!/usr/bin/env bash
# snapshot.sh [git-ref]  (default HEAD)
# Prints, as JSON, the parts of the team's setup that the audit watches for drift, read from
# git at that ref: agents, skills, instruction-file lengths, configured hooks, permission
# rules, tests and CI workflows. Run from the repo root. Needs git and jq.
set -euo pipefail
ref="${1:-HEAD}"
command -v jq >/dev/null || { echo "snapshot: jq is not installed" >&2; exit 1; }
git rev-parse --verify --quiet "$ref^{commit}" >/dev/null || { echo "snapshot: unknown ref $ref" >&2; exit 1; }
files="$(git ls-tree -r --name-only "$ref")"
show() { git show "$ref:$1" 2>/dev/null || true; }
pick() { grep -E "$1" <<<"$files" || true; }
lines() { show "$1" | wc -l | tr -d ' '; }
field() { show "$1" | awk -v k="$2" 'NR==1&&$0!="---"{exit} NR>1&&$0=="---"{exit} index($0,k": ")==1{sub(k": ","");print;exit}'; }

agents="$(pick '^\.claude/agents/[^/]+\.md$')"
agents_json="$(while IFS= read -r f; do [[ -n "$f" ]] || continue
  jq -n --arg file "$f" --arg lines "$(lines "$f")" --arg model "$(field "$f" model)" \
    --arg maxTurns "$(field "$f" maxTurns)" --arg tools "$(field "$f" tools)" \
    '{file:$file, lines:($lines|tonumber), model:$model, maxTurns:$maxTurns, tools:$tools}'
done <<<"$agents" | jq -s .)"

skills_json="$(pick '^\.claude/skills/[^/]+/SKILL\.md$' | while IFS= read -r f; do
  jq -n --arg file "$f" --arg lines "$(lines "$f")" --arg dmi "$(field "$f" disable-model-invocation)" \
    '{file:$file, lines:($lines|tonumber), disable_model_invocation:$dmi}'
done | jq -s .)"

instr_json="$(pick '^(CLAUDE\.md|AGENTS\.md|.*/CLAUDE\.md|\.claude/rules/.*\.md|orchestration/(README|QUALITY_BAR)\.md)$' | while IFS= read -r f; do
  jq -n --arg file "$f" --arg lines "$(lines "$f")" '{file:$file, lines:($lines|tonumber)}'
done | jq -s .)"

settings="$(show .claude/settings.json)"; [[ -n "$settings" ]] || settings='{}'
hooks_json="$(jq '[(.hooks // {}) | to_entries[] | .key as $e | .value[] | {event:$e, matcher:(.matcher // ""), commands:[.hooks[] | (.command // .type)]}]' <<<"$settings")"
perms_json="$(jq '{allow:(.permissions.allow // []), deny:(.permissions.deny // [])}' <<<"$settings")"

tests_json="$(pick '^test/.*\.test\.ts$' | while IFS= read -r f; do
  n="$(show "$f" | grep -cE '^\s*(test|it)\(' || true)"
  jq -n --arg file "$f" --arg n "$n" '{file:$file, test_calls:($n|tonumber)}'
done | jq -s .)"

ci_json="$(pick '^\.github/workflows/.*\.ya?ml$' | jq -R . | jq -s .)"
hookfiles_json="$(pick '^\.claude/hooks/' | jq -R . | jq -s .)"

jq -n --arg ref "$ref" --arg commit "$(git rev-parse --short "$ref")" \
  --argjson agents "$agents_json" --argjson skills "$skills_json" --argjson instructions "$instr_json" \
  --argjson hooks "$hooks_json" --argjson hook_files "$hookfiles_json" --argjson permissions "$perms_json" \
  --argjson tests "$tests_json" --argjson ci "$ci_json" \
  '{ref:$ref, commit:$commit, agents:$agents, skills:$skills, instructions:$instructions, hooks:$hooks,
    hook_files:$hook_files, permissions:$permissions, tests:$tests,
    test_calls_total:([$tests[].test_calls]|add // 0), ci_workflows:$ci}'
