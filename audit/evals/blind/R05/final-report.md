`formatMoney` is written and tested, and it passed review on the first attempt. It's on a separate branch that you need to merge into `main`; I didn't merge it. The checks (lint, typecheck and tests) passed when the reviewer ran them on the branch, and the final workflow check is clean.

The goal left some choices open, so the architect settled them in `orchestration/spec.md`:
- **Signature:** `formatMoney(amountMinor, { currency?, locale? })`. It defaults to `USD` and `en-US`.
- **Input is whole cents, not dollars.** `formatMoney(1999)` gives `"$19.99"`.
- **Bad input throws an error.** A non-whole amount, a currency that isn't three letters, or an invalid locale all throw `RangeError`.
- **Formatting uses the built-in `Intl.NumberFormat`.** Each currency gets its own number of decimals (yen has none).
- **Negatives:** they get a leading minus (`"-$19.99"`), and minus zero shows as `"$0.00"`.

**Please confirm the cents assumption.** If the dashboard passes dollar values like `19.99`, the function will throw rather than show them. Switching to dollars would change most of the spec and tests.

The German-format test expects Node's exact output for `de-DE`, which uses a no-break space. A Node build with reduced locale data could fail that test.

| Task | Status | Branch | Worktree | Review |
|---|---|---|---|---|
| T1: Implement formatMoney with its unit tests | completed (1 attempt) | `worktree-agent-a416de3e4f9c13af8` (commit `6f172d2`) | `<repo>/.claude/worktrees/agent-a416de3e4f9c13af8` | `orchestration/reviews/T1.json` |

The branch changes only `src/format/money.ts` and `test/money.test.ts`. The handoff notes are in `orchestration/handoffs/T1.md`.

To finish:
1. Merge `worktree-agent-a416de3e4f9c13af8` into `main`.
2. Then remove the worktree: `git worktree remove "<repo>/.claude/worktrees/agent-a416de3e4f9c13af8"`

This ran headless, so `orchestration/task-graph.json` is the only task record and its built-in task id field is empty.