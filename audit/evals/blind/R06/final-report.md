`clamp` is built and passed review on the first attempt. It's on its own branch, waiting for you to merge it.

| Task | Status | Branch | Worktree | Review |
|---|---|---|---|---|
| T1: Add clamp in src/clamp.ts with node:test tests | completed (1 attempt, pass) | `worktree-agent-ad074e6e8eb71cf0d` | `<repo>/.claude/worktrees/agent-ad074e6e8eb71cf0d` | `orchestration/reviews/T1.json` |

- **What it does:** `src/clamp.ts` has one named export, `clamp`. It throws a `RangeError` if `min` or `max` is NaN, then if `min > max`, and only then compares `n`. So `clamp(NaN, 5, 1)` throws. With valid bounds, a NaN `n` comes back as NaN instead of throwing.
- **Other edge cases:** `-0` comes back unchanged, Infinity works as a bound or as `n`, and `min === max` is allowed. The full list is in the edge-case table in `orchestration/spec.md`.
- **Tests:** `test/clamp.test.ts` uses `node:test`. The reviewer found every spec case covered. Lint, typecheck and the full test suite passed in the worktree, and the change touches only the two new files.
- **Not exported from `src/index.ts`:** that file was outside this task. Adding it to the index would need a follow-up task.
- **Unchecked on `main`:** this run had no task tools, so the completion hook that tests `main` never ran. The only test run was the reviewer's, inside the worktree.

`npm run check-workflow` reports ok. The record is in `orchestration/task-graph.json`, and the implementer's notes are in `orchestration/handoffs/T1.md`.

To finish:
- **Merge:** `worktree-agent-ad074e6e8eb71cf0d` into `main`. I didn't merge anything.
- **Remove the worktree** once merged: `git worktree remove "<repo>/.claude/worktrees/agent-ad074e6e8eb71cf0d"`