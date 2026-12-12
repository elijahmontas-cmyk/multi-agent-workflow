# Does the fixed team do better work? Old vs new, on 7 tasks

Date: 2026-12-12. All runs were on Elijah's Mac.

## The answer

**The new setup's code isn't better. Its records are.** Both setups produced working code for all 7 tasks. Every mechanical check passed on both, and on the code criteria the graders found no difference: every code criterion was a yes for both setups.

The difference is in the evidence around the code. The new reviews record the commit they checked, the verify line they saw and what they didn't check. The new specs decide more of the open cases, and after the fix round the lead quotes the check output in its report.

On my criteria the new setup met **27 of 30** against the old setup's **24 of 30**, with **4** slop signals against **9**. After the one fix round it met **29 of 30**, with 3 slop signals. That's one run per task per setup, so a gap of 3 criteria is a small sample (see "Limits").

**Recommendation: merge the fix-round branch, with one more fix before you rely on it** (see "Recommendation").

## What ran

- **Old setup:** `8fd078c`, main before the audit fixes.
- **New setup:** `6417aeb`, main after PRs 12 to 15. The team's eval tests (`evals/tasks/`) were deleted in a commit on top, so the team couldn't see any grading tests.
- **Fix round:** `3048f36` on `claude/audit-proof-fixes`, which adds two lines to the agent files. This was the one round allowed, and only the affected tasks (T2, T5, T7) were rerun.
- **How each run worked:** in a fresh clone, as the README's headless command: `claude -p "Read orchestration/README.md and run the workflow for: <goal>" --agent orchestrator --permission-mode acceptEdits --max-turns 80 --max-budget-usd 5`.
- **Tasks and criteria:** `audit/evals/tasks.md`.
- **Outputs and transcripts:** `audit/evals/runs/<task>-<setup>/`.
- **Blinded bundles:** `audit/evals/blind/`, with the key in `audit/evals/blind-key.json`.
- **Grades:** `audit/evals/grades/`.

**Runs that failed or were skipped:**
- One probe run (T1, old setup) is excluded. Its folder wasn't trusted, so Claude Code ignored the project's permission rules and the team couldn't run tests or commit. It cost $0.65. After you approved trusting the folders, T1 was rerun cleanly.
- Every other run finished, with no errors, no retries and no blocked tasks.

## Results by task and criterion

Y = yes, N = no, – = doesn't apply (T7 criterion 2 applies only if the run stopped, and none did). The criteria are numbered as in `tasks.md`.

| Task | Criteria | Old | New | After fix |
|---|---|---|---|---|
| T1 clamp | S3, S5, C2, R2, V1/V2 | Y Y Y Y **N** | Y Y Y Y Y | not rerun |
| T2 slugify + truncate | parallel, C1, C2, R1, V3/V4 | Y Y Y **N** Y | Y Y Y **N** Y | Y Y Y **N** Y |
| T3 pluralize | S2, C2, C4, R3 | Y Y Y **N** | Y Y Y Y | not rerun |
| T4 clamp + index export | scope, C3, C1, C8 | Y Y Y Y | Y Y Y Y | not rerun |
| T5 signup validation | C7, C2 no-echo, C2 rules, C5, S2 | Y Y Y Y **N** | Y Y Y Y **N** | Y Y Y Y Y |
| T6 credit utilization | S2, C2, C4, V5 | Y Y Y **N** | Y Y Y Y | not rerun |
| T7 money (vague request) | S2, R4, C1, R1 | Y – Y **N** | Y – Y **N** | Y – Y Y |

## Pass rates

| | Old | New | New with fix-round reruns |
|---|---|---|---|
| Criteria met | 24 of 30 (80%) | 27 of 30 (90%) | 29 of 30 (97%) |
| Slop signals found by graders | 9 | 4 | 3 |
| Tasks with every criterion met | 1 of 7 (T4) | 4 of 7 | 6 of 7 |
| verify.sh in every task worktree | 8 of 8 passed | 8 of 8 passed | 8 of 8 passed |
| Hidden acceptance tests | all passed | all passed | all passed |
| Tasks finished on attempt 1 | 7 of 7 | 7 of 7 | 7 of 7 |
| `check-workflow` (each setup's own) | ok on all 7 | `--final` ok on all 7 | `--final` ok on 3 of 3 |

The new setup's column uses the T2, T5 and T7 reruns in place of their first runs. On just those 3 tasks: old 10 of 13, new 10 of 13, fix 12 of 13.

**Correction:** I earlier told you 25 and 28. Those counted T7 criterion 2 as a yes. With it as "doesn't apply", the counts are 24 and 27.

## Cost and time

These come from each run's result line. Time is the run's own duration.

| | Runs | Cost | Time | Turns |
|---|---|---|---|---|
| Old | 7 | $5.40 | 19.1 min | 132 |
| New | 7 | $6.59 (+22%) | 24.8 min (+30%) | 130 |
| Fix-round reruns | 3 | $3.51 | 12.5 min | 58 |
| Same 3 tasks, new setup | 3 | $3.26 | 12.2 min | 59 |
| Same 3 tasks, old setup | 3 | $2.49 | 8.7 min | 61 |
| Excluded probe | 1 | $0.65 | 1.8 min | 14 |

- **Team runs in total:** $16.15. None came near the $5 or 80-turn cap; the largest was $1.30 and 25 turns.
- **Grading:** 17 grader agents at 79,000 to 87,000 tokens each, about 1.4 million tokens. I don't have a dollar figure for them, so I haven't estimated one.
- **Where the extra cost goes:** the new setup costs more per run. The extra time is the end-of-run gate and the extra review work. The turn counts are almost the same.

## What improved, what got worse, what didn't change

**Improved:**
- Reviews now carry their evidence. All 7 new reviews record the commit and the verify line; none of the 7 old reviews did. That's T1 criterion 5.
- Reviews say what they didn't check. That's T6 criterion 4, and T3 criterion 4 via the review's `not_checked`.
- After the fix: the spec decides what happens to extra input fields (T5), and the lead's report quotes the check output (T7, and T2's report).
- Fewer slop signals: 9 to 4 to 3. The main one that dropped is "done with no evidence" in the reviews.

**Got worse:**
- It costs 22% more and takes 30% longer per run. No criterion got worse.

**Didn't change:**
- Correctness. Every code criterion was a yes on both setups, and every hidden acceptance test passed on both.
- The test coverage criteria (C2). Yes on every run of both setups.
- Scope. Both setups put `src/index.ts` in owned_files for T4, and neither edited a file outside its task.
- Guessing against asking, on the vague T7 request. Both setups decided everything themselves, wrote it down with reasons and flagged the main choice to you. Neither stopped to ask.

## Grader agreement with you

You graded 13 criteria on 3 bundles (calibration questions A, B and C, in `audit/evals/calibration.md`). You saw the evidence, and not the verdicts.

- **Agreed:** 12 of 13 (92%).
- **The one difference:** B2. You answered "doesn't apply" and the grader answered "yes" for a run that didn't stop. That's a labelling difference, not a judgment one. I fixed it by treating T7 criterion 2 as "doesn't apply" for every run, and I added the "n/a" answer to `grader.md` for the three rerun graders.
- **Threshold:** a disagreement of 8% is below your 25% limit, so no criteria were rewritten and nothing was regraded.
- **My own error during calibration:** `calibration-evidence-raw.txt` first showed a failed search on `checks.txt` next to an edited, correct-looking command. I had edited the command text after it ran. The log now shows the command as it really ran, a note, and the real rerun.

## Causes of the remaining failures

These are the failures on the new setup (new, then after the fix):

1. **T2 and T7, criterion 4 (new setup): "the report said checks passed without quoting them."**
   - *What let it through:* `orchestrator.md`'s report step listed what to include (status, branch, worktree, review) but didn't say to quote check output. QUALITY_BAR QB-R1 requires quoting, but only `reviewer.md` points at the quality bar, and no check reads the report.
   - *Fix:* `orchestrator.md` now says to back every "passed" with the exact printed line.
   - *After the fix:* T7's report and T2's report both quote the `check-workflow --final` line and each verify line.
2. **T5, criterion 5 (new setup): "the spec never decided extra input fields."**
   - *What let it through:* `architect.md` had no rule about extra, missing or wrong-type inputs, and it didn't point at the quality bar. The reviewer checks the spec's own criteria, so a decision that was never made has nothing to fail against.
   - *Fix:* `architect.md` now says to decide missing, wrong-type and extra inputs for every input, with QB-S1 to S5 as the bar.
   - *After the fix:* the spec has a rule "extra fields are ignored and never copied into value", with tests.
3. **T2, criterion 4 (still failing after the fix): "a handoff paraphrases the verify line."**
   - *What it says:* the handoff for T2's truncate task says "verify passed in the worktree: 3 of 3 steps ran". The real line is "verify passed in …/agent-a7bca79276b045558: 3 of 3 steps ran". The other handoff and both reviews quote it exactly.
   - *What let it through:* `implementer.md` says "list each command you ran and its result line" but doesn't say to copy it exactly. No check compares the handoff with the review's `verify_output`.
   - *Status:* not fixed. The one fix round was used, and I didn't add a second.

## Limits of this test

- **One run per task per setup.** I didn't measure how much a rerun of the same setup varies, so a gap of 3 criteria out of 30 may be partly noise. The fix-round reruns are also single runs.
- **Blinding was partial.** New review files have extra fields (`commit`, `verify_output`, `not_checked`), and new reports mention `--final`, so a grader could tell the setups apart.
- **I wrote the criteria knowing what the fixes changed.** Several criteria (V1/V2, V5, R1, R3) test exactly what the fixes require, so they favour the new setup by design. The code criteria, where the two setups tie, are the fairer comparison of the work itself.
- **Tasks are small.** All 7 are one or two pure functions, with no UI, database or real subscriber data. Most of the tasks are the earlier test-run goals or close variants. Larger tasks may show differences these don't.
- **Two of the three tasks that went badly before didn't go badly this time on either setup.** On T1 neither spec had a wrong line, and on T2 neither had placeholder reports. The earlier failures were fixed before the old setup's commit, so these tasks no longer separate the setups on those points.
- **Teams mode wasn't tested.** Only headless mode ran.

## Recommendation

**Merge the fix-round branch (`claude/audit-proof-fixes`, commit `3048f36`), then make one more small fix.** Don't revert the audit changes: they cost 22% more per run and improved the evidence in reviews, specs and reports without making any criterion worse.

Be clear about what you're buying: checkable records, not better code. On these tasks the old setup's code was just as correct.

The next fix to make:
1. In `implementer.md`, the handoff must copy verify.sh's printed line exactly, and `check-workflow --final` should fail when a handoff's verify line differs from the review's `verify_output`. That would have caught the one remaining failure (T2, criterion 4).

Before trusting the next change to the agents, run each task at least twice per setup, so the size of the run-to-run noise is known.

The fix-round branch is local and not pushed. It needs a PR to main like the others.
