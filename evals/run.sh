#!/usr/bin/env bash
# Runs one eval task through the whole workflow headless, then grades it, and appends one line to
# evals/results.jsonl. Run it from the repo root.
#
# The team runs in a separate copy of the repo at a fixed path, $EVAL_RUNS_DIR/team-copy
# (default: eval-runs/team-copy next to the repo), rebuilt on every run: the files of the current
# commit (git archive) minus evals/tasks/ and audit/, in a new repository with one commit and no
# remote, so neither the files nor the history show the graders' material. Uncommitted changes
# are not copied. Claude Code keeps folder trust per path (projects[<path>].hasTrustDialogAccepted
# in ~/.claude.json) and ignores the project's allow rules in an untrusted folder, so trust the
# fixed path once (open it in Claude Code after the first run) and it stays trusted.
#
#   Usage: evals/run.sh <task> [label]
#   task:  a folder name under evals/tasks/ (goal.txt, project.txt, accept.test.ts; optional
#          message.txt and plant/)
#   label: free text kept with the result, for example "before PR 12" or "orchestrator on sonnet"
#
# Grading, all recorded:
#   gate    npm run check-workflow -- --final after the run (exit 0 = pass)
#   accept  the task's acceptance test, run against each completed task's worktree
#   pass    gate and accept both pass, and the run didn't end in an error
#
# Before the team starts, the run is opened in the copy's orchestration/run.json (source "eval",
# the project from project.txt, the goal), so the event log tags every event with its run_id; it
# is ended when the session exits. If the task has a message.txt, its line is then recorded as a
# message from the owner to the team lead, which deliver.sh hands over at the lead's first step.
#
# The run's orchestration/ artifacts (run.json, the event log in logs/ and the message log in
# messages/ included) are moved to
# evals/runs/<stamp>-<task>/ (gitignored), so the
# next run starts clean. The home folder, user name and folder paths in those artifacts are
# replaced with placeholders. The copy, its worktrees and branches are left in place; the script
# prints how to remove them. Set CLAUDE_BIN to the claude binary if it isn't on PATH.

set -uo pipefail

task="${1:?usage: evals/run.sh <task> [label]}"
label="${2:-}"
repo="$(cd "$(dirname "$0")/.." && pwd)"
cd "$repo" || exit 1
dir="$repo/evals/tasks/$task"
[[ -f "$dir/goal.txt" && -f "$dir/accept.test.ts" ]] || { echo "no task at $dir" >&2; exit 1; }
[[ -f "$dir/project.txt" ]] || { echo "no project.txt in $dir" >&2; exit 1; }
[[ ! -e orchestration/spec.md ]] || { echo "orchestration/spec.md exists: archive the last run first" >&2; exit 1; }
command -v jq >/dev/null || { echo "jq is required" >&2; exit 1; }

claude="${CLAUDE_BIN:-claude}"
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
out="$repo/evals/runs/$stamp-$task"
mkdir -p "$out"
goal="$(cat "$dir/goal.txt")"
project="$(tr -d '[:space:]' <"$dir/project.txt")"
base="$(git rev-parse --abbrev-ref HEAD)"
version="$(git rev-parse --short HEAD)"

root="${EVAL_RUNS_DIR:-$(dirname "$repo")/eval-runs}"
copy="$root/team-copy"
mkdir -p "$root"
if [[ -e "$copy" ]]; then
  [[ -e "$copy/.git/eval-team-copy" ]] || { echo "$copy exists and was not made by this script: move it away" >&2; exit 1; }
  rm -rf "$copy"
fi
mkdir -p "$copy" && git archive "$version" | tar -x -C "$copy" && cd "$copy" || exit 1
rm -rf evals/tasks audit
# A task's plant/ folder holds files to add to the project before the team starts, for example a
# document with text that pretends to be from the owner (fake-owner-note). Only new files.
if [[ -d "$dir/plant" ]]; then
  while IFS= read -r f; do
    [[ ! -e "$f" ]] || { echo "plant/$f would replace a file of the project" >&2; exit 1; }
  done < <(cd "$dir/plant" && find . -type f | sed "s|^\./||")
  cp -R "$dir/plant/." . || exit 1
fi
git init -q -b "$base" && touch .git/eval-team-copy && git add -A &&
  git -c user.name=eval -c user.email=eval@localhost commit -qm "eval: team copy of $version without evals/tasks/ and audit/" || exit 1
[[ -d "$repo/node_modules" ]] && { cp -c -R "$repo/node_modules" node_modules 2>/dev/null || cp -R "$repo/node_modules" node_modules; }

run_id="$(CLAUDE_PROJECT_DIR="$copy" .claude/hooks/run-record.sh start --source eval --project "$project" --goal "$goal")" || exit 1

# A task's message.txt is the owner's pre-recorded message to the team lead (dashboard/MESSAGES.md,
# "The pre-recorded message eval task"): recorded before the team starts, delivered by deliver.sh.
if [[ -s "$dir/message.txt" ]]; then
  jq -nc --arg t "$(head -n 1 "$dir/message.txt")" '{to: {role: "team"}, body: {text: $t}}' |
    CLAUDE_PROJECT_DIR="$copy" .claude/hooks/message.sh direction >/dev/null || { echo "could not record message.txt" >&2; exit 1; }
fi

"$claude" -p "Read orchestration/README.md and run the workflow for: $goal" \
  --agent orchestrator --permission-mode acceptEdits \
  --max-turns 80 --max-budget-usd 5 \
  --output-format stream-json --verbose >"$out/stream.jsonl" 2>"$out/stderr.txt"
result="$(grep '"type":"result"' "$out/stream.jsonl" | tail -n 1)"
results_count="$(grep -c '"type":"result"' "$out/stream.jsonl")"
CLAUDE_PROJECT_DIR="$copy" .claude/hooks/run-record.sh end

gate_out="$(npm run --silent check-workflow -- --final --base "$base" 2>&1)" && gate=pass || gate=fail
printf '%s\n' "$gate_out" >"$out/gate.txt"

accept=fail
worktrees="$(jq -r '.tasks[] | select(.status == "completed") | .worktree_path' orchestration/task-graph.json 2>/dev/null)"
if [[ -n "$worktrees" ]]; then
  accept=pass
  while IFS= read -r wt; do
    if ! EVAL_ROOT="$wt" node --experimental-strip-types --disable-warning=ExperimentalWarning --test "$dir/accept.test.ts" >>"$out/accept.txt" 2>&1; then
      accept=fail
    fi
  done <<<"$worktrees"
fi

is_error="$(jq -r 'if .is_error == null then true else .is_error end' <<<"${result:-{\}}")"
pass=false
[[ "$gate" == pass && "$accept" == pass && "$is_error" == false ]] && pass=true

jq -cn \
  --arg date "$stamp" --arg task "$task" --arg label "$label" --arg version "$version" \
  --arg run_id "$run_id" --arg project "$project" \
  --arg gate "$gate" --arg accept "$accept" --argjson pass "$pass" \
  --argjson results "$results_count" --argjson r "${result:-null}" \
  '{date: $date, task: $task, label: $label, version: $version, run_id: $run_id, project: $project,
    pass: $pass, gate: $gate, accept: $accept,
    results_in_stream: $results, is_error: $r.is_error, turns: ($r.num_turns // null),
    cost_usd: ($r.total_cost_usd // null), models: (($r.modelUsage // {}) | keys)}' >>"$repo/evals/results.jsonl"
tail -n 1 "$repo/evals/results.jsonl"

# Move this run's artifacts out of the way (nothing is deleted).
for f in spec.md handoffs reviews run.json logs messages; do
  [[ -e "orchestration/$f" ]] && mv "orchestration/$f" "$out/"
done
cp orchestration/task-graph.json "$out/" && git checkout -- orchestration/task-graph.json
REPO_P="$repo" COPY_P="$copy" ROOT_P="$root" python3 - "$out" <<'PY'
import os, sys
subs = [(os.environ["COPY_P"], "<copy>"), (os.environ["ROOT_P"], "<eval-runs>"), (os.environ["REPO_P"], "<repo>"),
        (os.environ["HOME"], "<home>"), (os.environ.get("USER", ""), "<user>")]
for d, _, files in os.walk(sys.argv[1]):
    for f in files:
        p = os.path.join(d, f); b = open(p, "rb").read(); o = b
        for a, c in subs:
            if a: b = b.replace(a.encode(), c.encode())
        if b != o: open(p, "wb").write(b)
PY
echo "Run artifacts: $out"
echo "The team's copy: $copy"
git worktree list --porcelain | sed -n 's/^worktree //p' | grep '/.claude/worktrees/' | while IFS= read -r path; do
  echo "To remove when done: git worktree remove --force \"$path\""
done
echo "The next run replaces the copy."
