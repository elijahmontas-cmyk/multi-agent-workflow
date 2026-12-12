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
- [ ] Run 3 (auto mode) in progress.
