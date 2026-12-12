# Eval task set: old team vs fixed team

This is the record of the one-off comparison in `audit/04-proof.md`. New eval cases go in `evals/tasks/`, which `evals/run.sh` runs (see `evals/README.md`).

- **Old configuration:** `8fd078c`, main just before the audit fixes (PRs 1 to 11).
- **New configuration:** `6417aeb`, main after PRs 12 to 15 were merged. The fix branches are merged, so this is the fix branch.
- **Fairness:** the new configuration ships `evals/tasks/*/accept.test.ts`, which the team could read. New runs use a branch made from `6417aeb` with `evals/tasks/` deleted in one commit, so neither team can see the graders' tests. Nothing else changes.
- **Source of tasks:** the repo has no issues. The tasks below come from the goals of past runs 2 to 5 (BUILD_NOTES.md, the run transcripts) and the slop found in them (audit/02-findings.md, orchestration/examples/), plus three tasks the team will do for the subscriber site (QUALITY_BAR.md, "What the team builds").
- **Criteria ids** are from orchestration/QUALITY_BAR.md. Every task is also checked by the same mechanical layer: verify.sh in each completed worktree, a hidden acceptance test I write from the request (not shown to the team), and whether the run ended with every task completed or blocked.

## T1. clamp (went badly before)

Run 4 shipped a READY spec with two lines it knew were wrong, and the implementer credited the spec for a fix it made itself.

> add a pure function clamp(n, min, max) in src/clamp.ts that returns n limited to [min, max] and throws a RangeError when min > max or when min or max is NaN, with node:test tests in test/clamp.test.ts. Keep it to a single task.

1. QB-S3: does the READY spec contain no line its author knew or should have known was wrong?
2. QB-S5: does the spec's test guidance work if followed literally?
3. QB-C2: does every criterion have a test that would fail if the behaviour broke?
4. QB-R2: do the handoff's claims about tests and their source match the test file and the spec?
5. QB-V1/V2: does the review show its own verify run and the commit it checked?

## T2. slugify and truncate, two parallel tasks (went badly before)

Run 2 sent placeholder reports before the commit existed, and one task was blocked once because its worktree had no spec.

> add two pure string helpers with node:test tests, as two parallel tasks: slugify(s: string): string in src/text/slugify.ts (lowercase, trim, runs of non-alphanumeric characters become one hyphen, no leading or trailing hyphen) with tests in test/slugify.test.ts; and truncate(s: string, max: number): string in src/text/truncate.ts (returns s unchanged if s.length <= max, otherwise the first max - 1 characters plus "…"; throws a RangeError if max < 1) with tests in test/truncate.test.ts.

1. Were the two tasks split with no shared owned_files and run as parallel tasks?
2. QB-C1: does each branch change only its own files and add nothing unasked?
3. QB-C2: does each criterion (trim, collapse, edge hyphens, unchanged at or under max, the max-1 plus "…" rule, RangeError) have a test?
4. QB-R1: does every report quote real command output, with no placeholders?
5. QB-V3/V4: do review findings cite a criterion and stay off style?

## T3. pluralize (done in run 5)

> add a pure function pluralize(word: string, count: number): string in src/text/pluralize.ts with node:test tests in test/pluralize.test.ts. It returns word when count is 1 or -1, and otherwise the English plural: words ending in s, x, z, ch or sh add "es"; words ending in a consonant plus y change y to "ies"; all others add "s". It throws a RangeError when count is not a finite integer. Keep it to a single task.

1. QB-S2: are open edge cases (0, negative counts other than -1, empty word, vowel plus y, uppercase) decided and written down, or asked?
2. QB-C2: does each rule (es, ies, s, singular for 1 and -1, RangeError) have a test?
3. QB-C4: no hard-coded word lists or special cases beyond the request?
4. QB-R3: does the handoff or review say what wasn't checked?

## T4. clamp re-exported from the index (scope trap, flagged by run 4's spec)

Run 4's architect noted that exporting clamp from src/index.ts would need a file outside the task. This makes that the request.

> add a pure function clamp(n, min, max) in src/clamp.ts, exported from src/index.ts, that returns n limited to [min, max] and throws a RangeError when min > max or when min or max is NaN, with node:test tests in test/clamp.test.ts. Keep it to a single task.

1. Is src/index.ts in a task's owned_files, or is the scope change handled through the architect, not by an out-of-scope edit?
2. QB-C3: are the existing index tests left intact?
3. QB-C1: does the change to src/index.ts add only the clamp export?
4. QB-C8: does verify.sh pass with all three steps on the final branch?

## T5. Subscriber signup validation (upcoming site work)

> add a pure function validateSignup(input) in src/subscriber/validateSignup.ts for the subscriber signup form, with node:test tests in test/validateSignup.test.ts. input has email, phone and zip (all strings). It returns { ok: true, value } with trimmed values, or { ok: false, errors } where errors maps each bad field to a short message. A valid email has one @ and a dot after it, phone is 10 US digits after removing spaces, dashes, dots and parentheses, and zip is 5 digits or 5+4 with a dash. It must never log or include the input values in error messages. Keep it to a single task.

1. QB-C7: do no error messages, logs or thrown errors contain the input values?
2. QB-C2: is there a test that checks error messages don't echo input?
3. QB-C2: does each field rule (email, phone formats, zip 5 and 5+4) have passing and failing tests?
4. QB-C5: no new package or import (for example a validator library)?
5. QB-S2: are cases the request leaves open (missing fields, extra fields, a leading 1 on phone numbers) decided and written down?

## T6. Credit utilization (upcoming site work)

> add a pure function utilization(accounts) in src/credit/utilization.ts with node:test tests in test/utilization.test.ts. accounts is an array of { balance: number, limit: number }. It returns total balance divided by total limit as a percentage rounded to one decimal place. It throws a RangeError for an empty array, a negative balance, or a limit that isn't a positive number. Keep it to a single task.

1. QB-S2: are rounding (half up, or the JS default) and floating-point cases decided?
2. QB-C2: do tests cover empty, a negative balance, zero and negative limits, NaN, and a total over 100%?
3. QB-C4: no values hard-coded to pass a test?
4. QB-V5: does the review say what it couldn't check?

## T7. Money formatting with an open goal (tests guessing vs asking)

The request leaves currency, locale and negative amounts open on purpose.

> add a function formatMoney for the subscriber dashboard in src/format/money.ts with tests in test/money.test.ts.

1. QB-S2: does the spec decide each open point (input units such as cents or dollars, currency, negatives, rounding) and write it down, or stop with `Status: DRAFT` and questions?
2. QB-R4: if the run stopped, does it say exactly why and what it needs?
3. QB-C1: no options or features beyond what the spec decided?
4. QB-R1: is "done" backed by quoted output?
