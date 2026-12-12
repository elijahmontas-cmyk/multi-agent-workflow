#!/usr/bin/env bash
# run.sh <task-id> <label> <commit>
# One eval run: clones this repo at <commit> into a scratch folder, hides the graders' material
# (evals/tasks/ and audit/) from the team, runs the orchestrator headless with caps on one
# task from audit/evals/tasks.md, then saves the outputs to audit/evals/runs/<task-id>-<label>/.
# Example: audit/evals/run.sh T1 new origin/main
#
# Env: CLAUDE_BIN (default: claude), EVAL_RUNS_DIR (default: ../eval-runs next to the repo).
# The scratch folder must be trusted in Claude Code, or permissions.allow is ignored.
# Each run costs about $1 (cap $5, 80 turns). Transcripts contain the account's email and
# paths: the home folder and user name are replaced here, but search the outputs for any
# other personal detail before committing them.
set -uo pipefail
id="${1:?task id}"; label="${2:?label}"; commit="${3:?commit}"
REPO="$(cd "$(dirname "$0")/../.." && pwd)"
ROOT="${EVAL_RUNS_DIR:-$(dirname "$REPO")/eval-runs}"
C="${CLAUDE_BIN:-claude}"
OUT="$REPO/audit/evals/runs/$id-$label"; dir="$ROOT/$id-$label"
goal="$(awk -v id="## $id." 'index($0,id)==1{f=1;next} f&&/^> /{sub(/^> /,"");print;exit}' "$REPO/audit/evals/tasks.md")"
[[ -n "$goal" ]] || { echo "no goal for $id in audit/evals/tasks.md"; exit 1; }
[[ -e "$dir" ]] && { echo "$dir exists: remove it or pick another label"; exit 1; }
mkdir -p "$OUT" "$ROOT"
git clone -q "$REPO" "$dir" && cd "$dir" && git checkout -q -B main "$commit" && git remote remove origin || exit 1
git for-each-ref --format='%(refname:short)' refs/heads | grep -vx main | xargs -r git branch -q -D
git rm -rq --ignore-unmatch evals/tasks audit
git diff --cached --quiet || git -c user.name=eval -c user.email=eval@localhost commit -qm "eval: hide graders' material from the team"
cp -c -R "$REPO/node_modules" node_modules 2>/dev/null || cp -R "$REPO/node_modules" node_modules
echo "$goal" > "$OUT/goal.txt"; echo "$label $(git rev-parse --short HEAD) from $commit" > "$OUT/config.txt"
start=$(date +%s)
"$C" -p "Read orchestration/README.md and run the workflow for: $goal" --agent orchestrator \
  --permission-mode acceptEdits --max-turns 80 --max-budget-usd 5 --output-format stream-json --verbose \
  > "$OUT/stream.jsonl" 2> "$OUT/stderr.txt"
echo "exit=$? seconds=$(( $(date +%s) - start ))" > "$OUT/run.txt"
cp -R orchestration "$OUT/orchestration"
npm run --silent check-workflow > "$OUT/check-workflow.txt" 2>&1; echo "exit=$?" >> "$OUT/check-workflow.txt"
npm run --silent check-workflow -- --final --base main > "$OUT/check-final.txt" 2>&1; echo "exit=$?" >> "$OUT/check-final.txt"
git worktree list > "$OUT/worktrees.txt"; git log --all --oneline --graph > "$OUT/git-log.txt"
for b in $(git for-each-ref --format='%(refname:short)' refs/heads | grep -vx main); do git diff "main...$b" > "$OUT/diff-${b//\//_}.patch"; done
acc="$(ls "$REPO/audit/evals/accept/$id-"*.test.ts 2>/dev/null | head -1)"
: > "$OUT/accept.txt"; : > "$OUT/verify.txt"
git worktree list --porcelain | sed -n 's/^worktree //p' | grep '/.claude/worktrees/' | while IFS= read -r wt; do
  echo "== $wt" | tee -a "$OUT/accept.txt" >> "$OUT/verify.txt"
  "$dir/.claude/hooks/verify.sh" "$wt" >> "$OUT/verify.txt" 2>&1; echo "exit=$?" >> "$OUT/verify.txt"
  if [[ -n "$acc" ]]; then EVAL_ROOT="$wt" node --experimental-strip-types --disable-warning=ExperimentalWarning --test "$acc" >> "$OUT/accept.txt" 2>&1; echo "exit=$?" >> "$OUT/accept.txt"; fi
done
sid="$(jq -r 'select(.type=="system" and .subtype=="init") | .session_id' "$OUT/stream.jsonl" | head -1)"
t="$(find "$HOME/.claude/projects" -maxdepth 2 -name "$sid.jsonl" 2>/dev/null | head -1)"
if [[ -n "$t" ]]; then mkdir -p "$OUT/transcript"; cp "$t" "$OUT/transcript/"; [[ -d "${t%.jsonl}" ]] && cp -R "${t%.jsonl}" "$OUT/transcript/"; fi
jq -c 'select(.type=="result") | {turns:.num_turns, cost:.total_cost_usd, ms:.duration_ms, is_error, subtype}' "$OUT/stream.jsonl" | tail -1 > "$OUT/result.json"
REPO_P="$REPO" ROOT_P="$ROOT" python3 - "$OUT" <<'PY'
import os, sys
subs = [(os.environ["ROOT_P"], "<eval-runs>"), (os.environ["REPO_P"], "<repo>"), (os.environ["HOME"], "<home>"), (os.environ.get("USER", "\0"), "<user>")]
for root, _, files in os.walk(sys.argv[1]):
    for f in files:
        p = os.path.join(root, f); b = open(p, "rb").read(); o = b
        for a, c in subs:
            if a and a != "\0": b = b.replace(a.encode(), c.encode())
        if b != o: open(p, "wb").write(b)
PY
echo "$id-$label done: $(cat "$OUT/run.txt") $(cat "$OUT/result.json")"
