`utilization(accounts)` is built and tested, and the review passed on the first attempt. It's on a branch waiting for you to merge; I didn't merge or remove anything. The end-of-run check (`npm run check-workflow -- --final --base main`) passes.

**T1: Add utilization function and node:test tests: completed**
- **Branch:** `worktree-agent-af60d533b31e84f1e`, commit `f53fd1f`
- **Worktree:** `<repo>/.claude/worktrees/agent-af60d533b31e84f1e`
- **Files:** `src/credit/utilization.ts` and `test/utilization.test.ts`. Nothing else in the repo changed.
- **Review:** `orchestration/reviews/T1.json`. Lint, typecheck and tests all pass in the worktree, and there were no findings.
- **Handoff:** `orchestration/handoffs/T1.md`
- **Spec:** `orchestration/spec.md`

The goal left a few behaviours open, so the architect decided them in the spec:
- **`Infinity` as a limit throws a `RangeError`.** "Positive number" was read as "positive finite number". This is the least certain call. If you want `Infinity` accepted, the spec and the code need to change.
- **Halves round up.** For example, a balance of 1 against a limit of 16 gives `6.3`.
- **Over 100 is allowed.** A balance above the limit gives a result above 100, with no cap.
- **Other non-finite values throw.** That covers a NaN or infinite balance and a NaN limit.
- **Error messages** start with `utilization: ` and name the failing account, such as `accounts[1].balance`.
- **Not added to `src/index.ts`.** The function isn't exported from there.

To finish:
1. Merge `worktree-agent-af60d533b31e84f1e` into `main`.
2. After merging, remove the worktree with `git worktree remove "<repo>/.claude/worktrees/agent-af60d533b31e84f1e"`.