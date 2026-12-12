# BUILD_NOTES

## Plan

Goal: run this repo's multi-agent workflow end to end on a test goal and fix whatever it shows is wrong. Done means every task reaches a verdict through the real flow (architect, then implementers in worktrees, then the reviewer) and the test suite passes.

1. Let the running headless test run (run 3) finish.
2. Inspect what it produced: `spec.md`, `task-graph.json`, handoffs, reviews, worktree branches, and the tool calls in the run log.
3. Check the results independently: run `node --test` on each task branch, look at what the guard and the hooks did, and check each rule (contract first, owned_files, parallel worktrees, 500-token summaries).
4. Fix the workflow defects the run shows, in this repo, on branch `claude/workflow-test-run`.
5. If a fix changes behaviour, rerun once to confirm it.
6. Write the final report.

Test goal (from the earlier turn): a zero-dependency CommonJS string library with two modules, `src/slugify.js` and `src/truncate.js`, each with `node:test` tests. The two modules own separate files, so the orchestrator should run them as two parallel worktree tasks.

## Decisions and assumptions

1. **The build is the test run.** The brief's BUILD section was left as the template placeholder. The work in progress was "run the workflow on a test goal", so that is the build.
2. **The test runs in a throwaway clone outside this folder**, at `/tmp/claude-0/s/517731825533/scratchpad/wf-test`, the session's scratch space. That keeps test code and test branches out of this repo. It was set up before this brief arrived. Nothing else outside this folder is touched.
3. **The clone uses `TEST_CMD="node --test"`.** This repo has no code, so it has no real test command. Node 22 is installed and `node --test` needs no dependencies. The clone also has the matching allow rule. This repo's own `verify-commands.sh` stays empty, because it still has no code.
4. **Run flags:** `claude -p … --agent orchestrator --permission-mode auto --disallowedTools AskUserQuestion`, as you asked in the earlier turn. Teams mode (named teammates in panes) needs an interactive terminal, so it can't be tested from here. Headless mode is the path I can test, and the workflow is meant to support it.
5. **The clone is marked as trusted** in `/root/.claude.json`. You approved this in the earlier turn. Without it, headless runs ignore the project's allow rules.
6. **Fixes go on branch `claude/workflow-test-run` and aren't pushed.** The brief forbids pushing to main, and the project's own `Bash(git push *)` deny rule blocks pushes. Lifting that rule has needed your OK each time.

## Progress

- [x] Runs 1 and 2 were stopped early. Run 1 ignored the allow rules (folder not trusted). Run 2 was replaced by run 3 with the new flags.
- [x] Fixes from run 1, committed and pushed earlier as `0abacf6`: headless has no task-list tools, and an untrusted folder ignores allow rules.
- [x] Run 3 (auto mode) finished: success. Findings F1 to F6 and results are below.
- [x] Fixed F1, F2, F4 and F6 and documented F3 and F5, in commit `fb15e19` on `claude/workflow-test-run`.
- [x] Run 4, a confirmation run in the same clone, finished: success. Results are below. Before it, I archived run 3's artifacts to `scratchpad/run3-artifacts`, removed run 3's task worktrees (branches kept), and committed the fixed files to the clone's `main`.
- [x] Fixed F7 (stale README line) and added a reviewer note on testing a worktree. Re-ran the sanity checks on this repo: JSON valid, script syntax ok, frontmatter parses, guard exit 0 for the test command and 2 for `rm file`, `verify.sh` exit 0.
- Run 3 timeline:
  - The architect wrote `spec.md` with `Status: READY` before any implementer started, so contract first held. The task split was T1 slugify and T2 truncate, sharing no files and with no dependencies.
  - Two implementers started in parallel, each with `isolation: worktree` and no name, as designed. The worktrees are under `.claude/worktrees/agent-*`.
  - task-graph.json was updated: both tasks `in_progress`, attempt 1.
  - T1's handoff was copied into the main checkout, then a reviewer subagent was started.

## Findings from run 3

- **F1: worktrees don't contain `spec.md`** (defect). The spec isn't committed, and worktrees branch from the committed default branch. T1 read the main checkout's copy by absolute path. T2's first attempt found no spec and returned `blocked`, which cost one retry. Fix: the orchestrator gives each implementer the spec's absolute path in the main checkout, and the implementer reads it there.
- **F2: `.claude/worktrees/` shows as untracked** in the main checkout's `git status` (defect). Fix: add it to `.gitignore`.
- **F3: `node --test` in the main checkout skips `.claude/worktrees/`** because it ignores dot-folders. That's good: the TaskCompleted hook doesn't run worktree tests. Other test runners may not skip dot-folders, so the README should say to exclude `.claude/worktrees/`.
- **F4: implementers handed back "placeholder"** (defect). Both successful implementers sent their final report in the same step as `git commit`, before the commit hash existed. The orchestrator recovered the facts from git and the handoff files, but the report is how review gets routed. Fix in `implementer.md`: send the report as a separate last step, with every field taken from real output, and never a placeholder.
- **F5: in headless runs the TaskCompleted hook never fires** (limitation, documented). Headless runs have no task tools, so nothing is ever "completed" in the built-in list. The reviewer's `verify.sh <worktree>` run is the only check. Added to the README.
- **F6: the architect's report was about 547 tokens** by a characters ÷ 4 estimate, just over the limit. Fix: `architect.md` now says to stay under about 300 words and list the top 3 risks. Reviewer reports were about 250 to 300 tokens.
- **Worked as designed:**
  - The reviewer guard blocked `git -C <path> diff …`, and the reviewer switched to the allowed `git diff main...<branch>`.
  - Review files have exactly the required shape.
  - The reviewer noted that lint and typecheck aren't configured.
  - Each branch changed only its owned_files.
  - Handoffs were copied into the main checkout.
  - task-graph.json ended with T1 completed on attempt 1 and T2 completed on attempt 2.

## Run 3 results

- **Outcome:** success, about $1.15. Both tasks passed review. T1: branch `worktree-agent-ae34db8476de7b073`, commit `72c17d7`. T2: branch `worktree-agent-ad72bea387d1d71d5`, commit `11f76aa`.
- **Tests per worktree:** `node --test` gives 6/6 for T1 and 5/5 for T2.
- **Integration:** I merged both branches into an `integration` worktree in the clone. They merged cleanly, `node --test` gives 11/11, and `verify.sh` exits 0.
- **Independent check:** 24 checks I wrote from the goal text, not the agents' tests (`scratchpad/acceptance/check.js`), all pass on the merged code. They cover case and trim handling, collapsing runs of separators, stripping edge hyphens, a TypeError for 5 kinds of non-string input, unchanged output at or under max, the max-1 plus '…' rule, and a RangeError for 0, -1, 1.5, NaN, Infinity, '3' and null.

## Run 4 results (confirmation run)

- **Outcome:** success, about $0.84. Both tasks passed review on attempt 1, with no retries; run 3 needed one for T2.
- **F1 confirmed fixed:** both implementer prompts carried the spec's absolute path in the main checkout.
- **F4 confirmed fixed:** both implementers sent real reports (about 150 tokens each), with commit hashes that match their worktree heads.
- **F2 confirmed fixed:** the main checkout's `git status` no longer shows `.claude/worktrees/`.
- **F6 confirmed fixed:** the architect's report was about 478 tokens, and every report was under 500.
- **Scope:** each branch changed only its owned_files. T1 is `7661c6f`, T2 is `bf166c2`.
- **Integration:** both branches merged cleanly into `integration4`. `node --test` gives 7/7, `verify.sh` exits 0, and my 24 independent checks pass.
- **F7, a stale README line:** the README said the check commands were "all empty for now", which contradicted the clone's settings and confused the orchestrator. It now says empty ones are skipped.
- **A reviewer note, not a defect:** one reviewer said its guard wouldn't let it `cd` into the worktree. That's intended: `verify.sh <worktree>` runs the tests there, and it did. `reviewer.md` now says so.
- **Run noise I caused:** the spec mentioned an "integration branch" because the architect saw my run 3 `integration` worktree in `git worktree list`. Real runs won't have it.

## More decisions

7. **Rerun once to confirm the fixes.** The fixes change agent behaviour, so confirming them needed a real run, at about $0.84. That's normal session usage, not a new paid service.
8. **Reuse the trusted clone instead of making a new one**, so no new trust grant was needed. Run 3's artifacts are archived, not deleted, and run 3's task worktrees were removed with `git worktree remove`. All of that was created this session, and the branches are kept.
9. **Integration and acceptance checks live in scratch space**: the `integration` and `integration4` worktrees, and `scratchpad/acceptance/check.js`. They check the result without adding test code to this repo.

## TODO: needs you

- **Push `claude/workflow-test-run`.** It's committed here and not pushed, because the project's `Bash(git push *)` deny rule blocks it and you've approved each push yourself. The container is temporary, so a patch with every commit on the branch was also sent to you in chat.
- **Set real check commands once the repo has code:** `LINT_CMD`, `TYPECHECK_CMD` and `TEST_CMD` in `.claude/hooks/verify-commands.sh`, plus matching `Bash(<cmd> *)` allow rules.
- **Teams mode isn't tested.** Named teammates, messaging and the TeammateIdle and TaskCompleted hooks need an interactive `claude --agent orchestrator` session. Only headless mode could be tested here.

## Run 5: check-workflow in a real run (Dec 12 2026)

- **Setup:** a cloud session where `claude -p` isn't signed in, subagents can't spawn subagents, `isolation: "worktree"` is refused and the `reviewer` agent type doesn't load. So the main session acted as the orchestrator and followed `orchestrator.md` step by step: the architect and implementers ran as their own agent types, the lead made the worktrees with `git worktree add`, and reviewers were general-purpose agents told to follow `reviewer.md` (no guard hook).
- **Sample goal:** `pluralize` and `truncate` helpers in `src/text/`, two parallel tasks. Both passed review on attempt 1, and `verify.sh` passed in both worktrees.
- **Checker:** ran after planning and before the final report, plus after each mirror update. Every run printed `ok`.
- **Deliberate violations:** 12 broken copies of the run's artifacts (contract first, attempts over 3, blocked too early, overlapping owned_files, completed with a fail review, fail review with no log, started before a dependency, bad review shape, owned_files or dependencies that differ from the spec, a task not in the spec, review without a branch, duplicate task id). The checker flagged every one and exited 1.
- **Gap fixed:** nothing checked the 2-implementer limit. check-workflow now flags more than 2 tasks `in_progress`.
- **Noise fixed:** the architect warned "no git repository" because Glob doesn't show `.git`. `architect.md` now tells it to leave git state to the lead.
