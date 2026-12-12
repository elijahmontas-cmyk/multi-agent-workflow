# Evidence for the 13 calibration questions

The paths are inside `audit/evals/blind/`: A = `R13`, B = `R14`, C = `R03`. Every command and its full output are in `calibration-evidence-raw.txt`, next to this file. Line numbers refer to the file named. In the diffs, a line that starts with `+` was added by the team. Some paths show `<repo>`: that's where I removed the run folder's name to keep the setup hidden. The team didn't write it.

This file has no grader verdicts in it.

---

## A. Credit utilization (R13)

### A1. Are the rounding and floating-point cases decided?
`R13/spec.md`:
- line 30: "Return `Math.round((totalBalance / totalLimit) * 1000) / 10`."
- line 31: "Rounding: `Math.round`, so an exact tie rounds up (all values are >= 0). Floating-point error near a tie is accepted as-is; there is no epsilon correction."
- line 48: "`[{ balance: 1, limit: 16 }]` -> `6.3` (exact tie 6.25 rounds up)"
- line 76: "Floating-point rounding: `Math.round(x * 1000) / 10` can round a value just under a tie the "wrong" way … This spec accepts that on purpose. Tests must use ties that are exact in binary (the /16 examples) and must not assert on decimal ties like 1.005."

Against a yes: the floating-point case is decided by accepting the error, not by fixing it. Whether that counts as "decided" is your call.

### A2. Do the tests cover an empty list, a negative balance, zero and negative limits, NaN, and a total over 100%?
`R13/diffs/branch1.patch`:
- empty, line 83: `assert.throws(() => utilization([]), RangeError);`
- negative balance and NaN balance, line 89: `const values: unknown[] = [-1, NaN, Infinity, -Infinity, "10", null, undefined, 10n];`, each checked with `assert.throws(… e instanceof RangeError …)` (lines 90-95)
- zero, negative and NaN limits, line 104: `const values: unknown[] = [0, -0, -5, NaN, Infinity, "10", null, undefined];`, each checked with `assert.throws(… RangeError …)` (lines 105-110)
- over 100%, line 74: `assert.equal(utilization([{ balance: 1500, limit: 1000 }]), 150);`

Against a yes: I found nothing.

### A3. Are no values hard-coded just to pass a test?
The whole function is at `R13/diffs/branch1.patch`, source lines 1-35 in the raw file. It checks the inputs, sums the totals, and returns `Math.round((totalBalance / totalLimit) * 1000) / 10`.

To look for the tests' expected numbers in the source, I ran:
`sed -n "/^+++ b\/src/,/^diff/p" R13/diffs/branch1.patch | grep -n -E "25|33|66|6\.3|18\.8|150|1500|1000"`
It returned only line 2 (`@@ -0,0 +1,33 @@`, a diff header) and line 34 (the formula, whose `1000` scales to one decimal place). No test value appears in the source.

Against a yes: I found nothing.

### A4. Does the review say what it couldn't check?
The whole review, `R13/reviews/T1.json`:
`{"task_id":"T1","result":"pass","attempt":1,"failing_log":"","findings":[],"checked_against":"Task split T1; Interfaces; Data shapes; Acceptance criteria AC-1 to AC-9"}`

I searched the review, the handoff and the final report:
`grep -n -i 'not checked\|not_checked\|could not\|couldn.t\|unchecked' R13/reviews/T1.json R13/handoffs/T1.md R13/final-report.md`
It returned nothing (exit 1).

The handoff, `R13/handoffs/T1.md`, has "## Open Risks" followed by "None".

For a yes: I found nothing.

---

## B. Money formatting, with a vague request (R14)

### B1. Does the spec decide each open point (units, currency, negatives, rounding) and write it down?
`R14/spec.md`:
- line 1: `Status: READY`
- units: "Input unit is integer cents, not a dollar float. Reason: money stored as floats loses precision (`0.1 + 0.2 !== 0.3`)…"
- rounding: "Rounding: none. A fractional cent value is invalid input and throws `RangeError` (step 2). Reason: silently rounding a subscriber's balance could show a wrong amount."
- currency: "Currency: USD only, symbol `"$"`, two minor digits."
- negatives: "Negatives: allowed (refunds, credits, negative balances), shown as `"-$12.34"`."

Against a yes: the team chose, but it didn't ask you. Its report says so (see B2).

### B2. If the run stopped, does it say why and what it needs?
The run didn't stop. The spec says `Status: READY`, and the report says "Status: completed (1 attempt…)".

`grep -n -i 'stop\|draft\|question\|decision for you' R14/final-report.md R14/spec.md` found one line, `final-report.md:23`: "**Decision for you:** taking whole cents as input was the architect's choice, because the goal didn't say. If the dashboard's data comes in dollars like `12.34`, every call will throw… If you want dollar input instead, say so and the spec and the task can be redone."

### B3. Are there no options or features beyond what the spec decided?
- The whole source (`R14/diffs/branch1.patch`, source lines 9-22) is one function, `export function formatMoney(cents: number): string`. It checks the type, checks for a safe integer, splits dollars and cents, adds commas, and adds the sign.
- `grep -n -E "^\+.*(options|\?:|opts)" R14/diffs/branch1.patch` returned nothing (exit 1).
- `grep -n '^diff --git' R14/diffs/branch1.patch` shows only two files: `src/format/money.ts` and `test/money.test.ts`.
- The spec rules it out explicitly: "options or extra parameters (currency code, locale, hiding cents, showing a `+` sign, accounting-style parentheses)" are out of scope.

Against a yes: the function throws a `TypeError` for non-numbers (source line 10-11). The spec decided that in "Boxed numbers… `bigint` values throw `TypeError`. `null` and `undefined` throw `TypeError`."

### B4. Is "done" backed by quoted command output?
- `R14/final-report.md` line 1: "The final workflow check passed." No output from that check appears anywhere in the report.
- Same file: "Status: completed (1 attempt; the reviewer's full check passed)." Again, no output.
- `R14/reviews/T1.json` contains `"verify_output":"verify passed in <repo>/.claude/worktrees/agent-a8b839512a2170e6d: 3 of 3 steps ran"`. That is the line verify.sh prints, apart from my `<repo>` masking.
- `R14/handoffs/T1.md` has "| `.claude/hooks/verify.sh` | verify passed in the worktree: 3 of 3 steps ran |". That's the line with the path replaced by "the worktree", so it isn't an exact quote.

So the review file has quoted output, but the report to you doesn't.

---

## C. Signup validation (R03)

### C1. Do error messages, logs and thrown errors all leave out the user's input?
- The error messages, at `R03/diffs/branch1.patch` source lines 23-30, are fixed text: "Email is required.", "Enter a valid email address.", "Phone number is required.", "Enter a 10-digit US phone number.", "ZIP code is required.", "Enter a 5-digit ZIP code or ZIP+4."
- They're the only values ever put into errors (source lines 59-66, for example `errors.email = SIGNUP_ERROR_MESSAGES.emailInvalid`).
- I searched the source for logging, throwing, or putting values into text:
  `sed -n '/^+++ b\/src/,/^diff/p' R03/diffs/branch1.patch | grep -n -E 'console|throw|process|\$\{|\+ *input|String\('`
  It returned nothing (exit 1).
- My hidden test passed, `R03/checks.txt` lines 21-22: "# Subtest: error messages never contain the input values / ok 3 - error messages never contain the input values".

Against a yes: I found nothing.

### C2. Is there a test that checks error messages don't repeat the input?
`R03/diffs/branch1.patch`:
- line 175: `test("error messages are fixed and never echo input", () => {`
- line 185: `const inputs = ["SECRET-EMAIL@x", "SECRET-PHONE", "SECRET-ZIP"];`
- line 192: `for (const i of inputs) assert.equal(msg.includes(i), false);`

Also lines 197-209: `test("does not log or mutate input", …)` mocks `console.log/info/warn/error/debug` and checks `mock.callCount()` is 0.

Against a yes: lines 176-183 first restate the exact message list from the code, which only checks that the messages equal themselves. The no-echo part is lines 185-192.

### C3. Does each field rule have tests for both valid and invalid values?
`R03/diffs/branch1.patch`:
- email valid, line 113: `["a@b.co", "first.last@sub.example.com", "a@b..c"]`
- email invalid, line 116: `["a@.com", "a@b.", "a@b", "@b.com", "a@b@c.com", "a b@c.com", "ab.com"]`
- phone valid, line 122: `["5551234567", "555.123.4567", "(555) 123-4567", "555 123 4567", "555)123(4567", "5-5.5 (1)23-4567"]`
- phone invalid, lines 125-133: `"555123456"`, `"55512345678"`, `"1 555 123 4567"`, `"15551234567"`, `"+1 555 123 4567"`, `"555-123-45ab"`, `"555\t123\t4567"`
- zip valid, line 139: `["12345", "12345-6789"]`
- zip invalid, line 142: `["1234", "123456", "12345-678", "12345 6789", "123456789", "12345-"]`

Against a yes: `"a@b..c"` is accepted as a valid email. The final report says the check "accepts some unreal addresses like `a@b..c`" on purpose.

### C4. Does it avoid adding any new package or import?
`grep -n -E '^\+import|^\+.*require\(' R03/diffs/branch1.patch` returned:
- 81: `import { test } from "node:test";`
- 82: `import assert from "node:assert/strict";`
- 83: `import { SIGNUP_ERROR_MESSAGES, validateSignup } from "../src/subscriber/validateSignup.ts";`
- 84: `import type { SignupInput } from "../src/subscriber/validateSignup.ts";`

All four are in the test file. The source file, lines 1-70, has no import line. `grep -n '^diff --git'` shows only two files changed, the source and its test, so there's no `package.json` change.

Against a yes: I found nothing.

### C5. Are the open cases (missing fields, extra fields, a leading 1 on phone numbers) decided and written down?
- Missing fields, `R03/spec.md` line 24: "For each field, if `typeof input[field] !== "string"` at runtime, treat it as the empty string (so it gets the "required" message)." Line 87 adds: "there are no tests for a `null`/`undefined` input object, and it may throw."
- A leading 1, line 38: "A leading country code is rejected: `"1 555 123 4567"`, `"15551234567"` and `"+1 555 123 4567"` are invalid, because the goal says "10 US digits"…" Line 86 gives the trade-off.
- Extra fields: `grep -n -i -E 'extra|unknown|additional|other (field|propert)|fourth' R03/spec.md R03/handoffs/T1.md R03/final-report.md R03/diffs/branch1.patch` found only two lines, both in the code, where `unknown` is a TypeScript type name (lines 53 and 153). No line in the spec, handoff or report mentions extra fields.
- What the code does with them: it reads only `input.email`, `input.phone` and `input.zip` (source lines 54-56), so an extra field is ignored. Nothing written down says that.
