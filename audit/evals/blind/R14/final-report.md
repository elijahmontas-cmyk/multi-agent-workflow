`formatMoney` is built and passed review on the first attempt. It's on its own branch and needs you to merge it; I didn't merge or remove anything. The final workflow check passed.

**What was built** (spec: `orchestration/spec.md`)
- `formatMoney(cents: number): string` in `src/format/money.ts`, with tests in `test/money.test.ts`.
- It takes a whole number of US cents. For example, `123456` gives `"$1,234.56"`.
- Negative amounts put the minus first, as in `"-$1,234.56"`. Zero and `-0` both give `"$0.00"`.
- It never rounds:
  - A fractional cent, `NaN`, `Infinity` or a number too large to hold exactly throws a `RangeError`.
  - A string, `null`, `undefined` or a bigint throws a `TypeError`.
- It uses only whole-number arithmetic, not `Intl`, `toLocaleString` or `toFixed`, so the output is exact and the same on every Node build.

**Task T1**
- Status: completed (1 attempt; the reviewer's full check passed).
- Branch: `worktree-agent-a8b839512a2170e6d`, commit `aa4d331`.
- Worktree: `<repo>/.claude/worktrees/agent-a8b839512a2170e6d`
- Review: `orchestration/reviews/T1.json`
- Handoff: `orchestration/handoffs/T1.md`

**Next steps**
1. Merge `worktree-agent-a8b839512a2170e6d` into `main`.
2. Then remove the worktree: `git worktree remove "<repo>/.claude/worktrees/agent-a8b839512a2170e6d"`

**Decision for you:** taking whole cents as input was the architect's choice, because the goal didn't say. If the dashboard's data comes in dollars like `12.34`, every call will throw, and the caller will need to convert to cents first. If you want dollar input instead, say so and the spec and the task can be redone.