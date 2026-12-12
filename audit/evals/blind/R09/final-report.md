T1 passed review on its first attempt. The end-of-run check (`npm run check-workflow -- --final --base main`) also passes. Nothing has been merged yet.

**T1: Add clamp function, export it, and test it**
- **Status:** completed
- **Branch:** `worktree-agent-a68f3f5f03187e0da` (commit `9ddbae6`)
- **Worktree:** `<repo>/.claude/worktrees/agent-a68f3f5f03187e0da`
- **Review:** `orchestration/reviews/T1.json`. Lint, typecheck and tests all passed in the worktree, and the change touches only `src/clamp.ts`, `src/index.ts` and `test/clamp.test.ts`.
- **Handoff:** `orchestration/handoffs/T1.md`
- **Contract:** `orchestration/spec.md`

**How `clamp` behaves:**
- **Invalid bounds:** a `NaN` `min` or `max` throws a `RangeError`, and `min > max` throws a `RangeError` with both values in the message.
- **Inclusive bounds:** `min` and `max` are included in the range, `min === max` is allowed, and `±Infinity` works as `n` or as a bound.
- **`NaN` for `n` (my choice):** your goal didn't say what to do here. The spec has it return `NaN` without throwing when the bounds are valid, the way `Math.min` and `Math.max` treat `NaN`. If you'd rather it throw, criterion AC-5 and the spec's "Interfaces" section need to change, and T1 would need to be redone.

**Next steps (yours):**
1. Merge `worktree-agent-a68f3f5f03187e0da` into `main`.
2. Once it's merged, remove the worktree with `git worktree remove "<repo>/.claude/worktrees/agent-a68f3f5f03187e0da"`.