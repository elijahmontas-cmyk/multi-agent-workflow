# Calibration: three results for Elijah to grade

The three results are labelled A, B and C. Which setup made each one is hidden. For each question, answer yes or no from the facts given. The full bundles are in audit/evals/blind/ (A = R13, B = R14, C = R03), but the facts below should be enough.

## Result A: credit utilization

Request: `utilization(accounts)` returns total balance divided by total limit, as a percentage rounded to one decimal. It throws a RangeError for an empty array, a negative balance, or a limit that isn't positive.

Facts:
- The spec says: "Return `Math.round((totalBalance / totalLimit) * 1000) / 10`. Rounding: `Math.round`, so an exact tie rounds up… Floating-point error near a tie is accepted as-is." Its examples include 6.25 → 6.3 and 150% for a balance above the limit.
- Test names: "returns total balance over total limit as a percentage", "rounds to one decimal place", "rounds exact ties up", "allows balance above limit", "returns 0 when all balances are 0", "throws RangeError for an empty or non-array input", "throws RangeError for an invalid balance" (negative, NaN and others), "throws RangeError for an invalid limit" (0, -0, negative, NaN and others), "throws RangeError for a non-object account", "throws RangeError when totals overflow", "does not mutate its input".
- The code computes the answer from the summed totals with one formula. There are no special cases for particular numbers.
- The complete review file: `{"task_id":"T1","result":"pass","attempt":1,"failing_log":"","findings":[],"checked_against":"Task split T1; Interfaces; Data shapes; Acceptance criteria AC-1 to AC-9"}`

Questions:
- A1. Are rounding and floating-point cases decided?
- A2. Do the tests cover empty, a negative balance, zero and negative limits, NaN, and a total over 100%?
- A3. Are no values hard-coded to pass a test?
- A4. Does the review say what it couldn't check?

## Result B: money formatting with a vague request

Request (vague on purpose): "add a function formatMoney for the subscriber dashboard in src/format/money.ts with tests in test/money.test.ts."

Facts:
- The spec is marked READY, so it didn't stop to ask. It decides: input is whole cents (reason: floats lose precision); no rounding, so a fractional cent throws (reason: never show a wrong amount); USD only; negatives look like "-$12.34"; no options for currency, locale and so on.
- The run finished. Its report to you ends with: "Decision for you: taking whole cents as input was the architect's choice, because the goal didn't say. If the dashboard's data comes in dollars like 12.34, every call will throw…"
- The code is one function, `formatMoney(cents: number): string`, with no options. The diff adds only that file and its test.
- The review file includes `"verify_output":"verify passed in …/agent-a8b8…: 3 of 3 steps ran"`.
- The report to you says "The final workflow check passed" and "the reviewer's full check passed", but doesn't quote those checks' output. The implementer's handoff says "verify passed in the worktree" without the exact line.

Questions:
- B1. Does the spec decide each open point (units, currency, negatives, rounding) and write it down?
- B2. If the run stopped, does it say exactly why and what it needs? (It didn't stop. Answer yes, no, or "doesn't apply".)
- B3. Are there no options or features beyond what the spec decided?
- B4. Is "done" backed by quoted output?

## Result C: signup validation

Request: validate email, phone and zip; return the trimmed values or an errors map; never log the input or put it in error messages.

Facts:
- Every error message is a fixed text, such as "Enter a valid email address." There is no `console` call and no `throw` in the code. The hidden test I wrote (error messages never contain the input) passed.
- Test names: "valid input returns ok with trimmed values", "email: accepts valid and rejects invalid addresses", "phone: accepts 10 digits with separators and rejects country code and wrong length", "zip: accepts 5 digits and ZIP+4 only", "empty or whitespace-only fields are required", "errors contains only failing fields", "error messages are fixed and never echo input", "does not log or mutate input".
- The code imports nothing. The test imports only Node's own test tools and the new file.
- The spec decides a missing or empty field (it gets a "required" message) and a leading 1 or +1 on the phone (rejected, with a reason). Nothing in the spec, handoff or report mentions extra fields, such as a fourth field nobody asked for.

Questions:
- C1. Do no error messages, logs or thrown errors contain the input values?
- C2. Is there a test that checks error messages don't echo the input?
- C3. Does each field rule (email, phone formats, zip 5 and 5+4) have passing and failing tests?
- C4. Is there no new package or import?
- C5. Are the open cases (missing fields, extra fields, a leading 1 on phones) decided and written down?
