`formatMoney` is built and reviewed. It's on a branch you still need to merge; I haven't merged or removed anything. The work was one task (T1), and it passed review on the first attempt.

**What it does:** `formatMoney(cents: number): string`, in `src/format/money.ts`, takes a whole number of cents and returns US dollars, like `123456` → `"$1,234.56"`. Negatives look like `-$25.50`, and `-0` gives `"$0.00"`. It throws a `RangeError` for fractions, NaN, Infinity or numbers too large to hold exactly. It throws a `TypeError` for a missing argument or anything that isn't a number, such as `null` or the string `"12.34"`. That way a bad value never shows up on the dashboard as `$0.00`. Error messages never include the amount. The tests are in `test/money.test.ts`.

**T1: Add formatMoney and its node:test tests**
- **Status:** completed (attempt 1 of 3)
- **Branch:** `worktree-agent-aec8db0e911f45f42`, at commit `224ad87`
- **Worktree:** `<repo>/.claude/worktrees/agent-aec8db0e911f45f42`
- **Review:** `orchestration/reviews/T1.json`, a pass with no findings. Its `verify_output` is: `verify passed in <repo>/.claude/worktrees/agent-aec8db0e911f45f42: 3 of 3 steps ran`
- **Handoff:** `orchestration/handoffs/T1.md`

The final check printed: `check-workflow --final: ok (spec READY, 1 task(s), 1 review(s))`

**Decisions to confirm:** the architect chose these defaults because your request didn't specify them. They're listed under Risks in `orchestration/spec.md`.
- **Input is cents:** if a caller passes whole dollars, `12` will show as `$0.12` with no error.
- **US dollars only:** the layout is always `$1,234.56`, whatever the user's locale.
- **Not added to `src/index.ts`:** the dashboard imports it straight from `src/format/money.ts`.

This was a headless run, so the hook that re-runs the checks on the main checkout after a task completes never ran. The reviewer's check in the worktree is the only test run so far.

**Next steps:**
1. Merge `worktree-agent-aec8db0e911f45f42` into `main`.
2. After merging, remove the worktree with `git worktree remove "<repo>/.claude/worktrees/agent-aec8db0e911f45f42"`.