`pluralize` and its tests are built and passed review on the first attempt. The work is on a branch that you need to merge into `main`.

**T1: Implement pluralize and its node:test suite** (completed)
- Branch: `worktree-agent-a31ed04483e017943`, commit `cf7c585`
- Worktree: `<repo>/.claude/worktrees/agent-a31ed04483e017943`
- Files changed: only `src/text/pluralize.ts` and `test/pluralize.test.ts`.
- Review: `orchestration/reviews/T1.json`. Lint, typecheck and tests passed in the worktree, and the reviewer found no problems.
- Handoff: `orchestration/handoffs/T1.md`

This was a headless run, so the step that normally re-runs the checks on the main checkout after completion didn't happen. The reviewer's run in the worktree is the only check so far. The workflow checker (`npm run check-workflow`) reports ok.

Your request didn't cover a few cases, so the spec (`orchestration/spec.md`) settled them:
- **Capitals:** all-caps words get a capital suffix (`CITY` → `CITIES`); all other words get a lowercase one (`City` → `Cities`).
- **Empty word:** returns `""` rather than `"s"`.
- **Bad counts:** anything other than a finite integer throws a `RangeError`, even if it isn't a number at all.

If you want different behaviour for any of these, the spec notes which test changes.

**To do:**
1. Merge `worktree-agent-a31ed04483e017943` into `main`.
2. After merging, remove the worktree with `git worktree remove "<repo>/.claude/worktrees/agent-a31ed04483e017943"`.