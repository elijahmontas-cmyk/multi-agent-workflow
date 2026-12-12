Status: READY
# Spec: pure validateSignup(input) for the subscriber signup form

## Goal
Add a pure function `validateSignup(input)` in `src/subscriber/validateSignup.ts` that checks the subscriber signup form's `email`, `phone` and `zip` fields. It returns `{ ok: true, value }` with the trimmed values when all three are valid, or `{ ok: false, errors }` where `errors` maps each invalid field to a short fixed message. Add `node:test` tests in `test/validateSignup.test.ts`.

Why: the signup form takes subscriber contact details (personal data, QB-C7). The check must run at the boundary, must never log the values, and must never echo them back in an error.

"Pure" means: no side effects, no I/O, no console output, no module state, the input object is not changed, and the same input always gives the same result. The function never throws for string inputs.

Decided edge cases (each with its reason):
- D1, trim first: each field is trimmed with `String.prototype.trim()` (which removes leading and trailing Unicode whitespace and line terminators). The trimmed string is then validated. Reason: the goal returns trimmed values, so validating the untrimmed string would reject `" 12345 "`, a value the form should accept.
- D2, `value` holds the trimmed originals, not normalized forms: `value.phone` for `"(555) 123-4567"` is `"(555) 123-4567"`, not `"5551234567"`. Email case is kept as typed. Reason: the goal says "trimmed values". Normalizing would be a feature the goal didn't ask for (QB-C1).
- D3, empty and whitespace-only fields: `""` or `"   "` trims to `""`, which fails that field's rule and gets the same message as any other invalid value. There is no separate "required" message. Reason: the goal asks for one short message per bad field and doesn't mention required-field wording.
- D4, email: the trimmed email is valid only if all of these hold:
  1. It contains exactly one `@`.
  2. The local part (before `@`) is not empty.
  3. The domain (after `@`) contains at least one `.`.
  4. The domain does not start with `.` and does not end with `.`.
  Nothing else is checked. Interior spaces, consecutive dots (`a@b..c`), and the characters allowed in either part are not checked. Reason: rules 3 and 4 are how this spec reads "a dot after it", so `jane@example.` and `jane@.com` are rejected. Rule 2 is there because `@example.com` has no mailbox. Anything stricter goes beyond the goal.
- D5, phone: from the trimmed phone, remove every space (U+0020 only), `-`, `.`, `(` and `)`. The rest must be exactly 10 ASCII digits `0-9`. Tabs or other whitespace inside the value are not removed, so they make it invalid. Where the parentheses sit is not checked (`5)55(1234567` passes).
- D6, no country code: a leading `1` or `+1` is rejected. `15551234567` has 11 digits, and `+` is not a removed character. Reason: the goal says "10 US digits". Accepting a country code would be an unasked feature. North American numbering rules (for example, an area code can't start with 0 or 1) are not checked.
- D7, zip: the trimmed zip must match `/^[0-9]{5}(-[0-9]{4})?$/`, meaning 5 digits, or 5 digits, a `-` and 4 digits. `123456789` (ZIP+4 with no dash) and `12345 6789` are rejected.
- D8, all fields are checked every time. `errors` has a key for every invalid field and no key for a valid one. Reason: the form can show every problem at once.
- D9, messages are fixed constant strings (see Data shapes). They never contain any part of the input. A failure result has no `value` key, so no input value appears anywhere in it.

Out of scope:
- Re-exporting from `src/index.ts`. That barrel is the workflow checker's API, and editing it would put a file outside T1's owned_files.
- Runtime checks for non-string fields, or a `null` or missing `input`. The TypeScript type `SignupInput` is the contract, the goal says all three fields are strings, and that behaviour is undefined and untested.
- Normalizing values (phone digits, lower-casing email), DNS or MX checks, international phone numbers or postcodes, and localized messages.
- Changes to any other file: package.json, package-lock.json, tsconfig.json, eslint.config.js, `.claude/`, `orchestration/`, and every existing file in `src/` and `test/`.

## Interfaces
`src/subscriber/validateSignup.ts` is a new module and a new directory. It is ESM, uses named exports only, has no default export, and has no `import` statements.

```ts
export interface SignupInput {
  email: string;
  phone: string;
  zip: string;
}

export type SignupField = "email" | "phone" | "zip";

export type SignupResult =
  | { ok: true; value: SignupInput }
  | { ok: false; errors: Partial<Record<SignupField, string>> };

export function validateSignup(input: SignupInput): SignupResult
```

Behaviour:
1. Trim each of `input.email`, `input.phone` and `input.zip` (D1).
2. Check each trimmed value against its rule (D4, D5 with D6, D7). Every field is checked (D8).
3. If none failed, return `{ ok: true, value: { email, phone, zip } }` with the trimmed strings (D2). This is a new object, not `input`.
4. Otherwise return `{ ok: false, errors }`, where `errors` has one key per failed field, set to that field's message from Data shapes.

Errors: the function never throws for `SignupInput` values. It never calls `console.*`, never writes to `process.stdout` or `process.stderr`, and never changes `input`.

Module conventions (from existing `src/` and `test/` files):
- Two-space indent, double quotes, semicolons.
- A one-line `//` header comment at the top of the module saying what it does.
- Tests import with an explicit `.ts` extension: `import { validateSignup } from "../src/subscriber/validateSignup.ts";`. Type-only imports use `import type { SignupInput } from "../src/subscriber/validateSignup.ts";`, which `verbatimModuleSyntax` in tsconfig.json requires.
- Tests use `import { test } from "node:test";` and `import assert from "node:assert/strict";`.

## Data shapes
Error messages. These are the exact strings, exported nowhere, and the tests compare them exactly:

| field | message |
|---|---|
| `email` | `"Enter a valid email address."` |
| `phone` | `"Enter a 10-digit US phone number."` |
| `zip` | `"Enter a 5-digit ZIP code or ZIP+4."` |

Example results:

```ts
validateSignup({ email: "  jane@example.com ", phone: "(555) 123-4567", zip: " 12345-6789 " })
// => { ok: true, value: { email: "jane@example.com", phone: "(555) 123-4567", zip: "12345-6789" } }

validateSignup({ email: "jane@example", phone: "15551234567", zip: "12345" })
// => { ok: false, errors: { email: "Enter a valid email address.", phone: "Enter a 10-digit US phone number." } }

validateSignup({ email: "   ", phone: "", zip: "\t" })
// => { ok: false, errors: { email: "Enter a valid email address.", phone: "Enter a 10-digit US phone number.", zip: "Enter a 5-digit ZIP code or ZIP+4." } }
```

Email (after trimming):

| accepted | rejected (reason) |
|---|---|
| `jane@example.com` | `""` (empty) |
| `jane.doe@mail.example.co` | `jane.example.com` (no `@`) |
| `a@b.c` | `a@b@c.com` (two `@`) |
| `a@b..c` (consecutive dots not checked) | `@example.com` (empty local part) |
| `  jane@example.com  ` (trimmed) | `jane@example` (no dot in domain) |
| | `a.b@com` (dot only before `@`) |
| | `jane@.com` (domain starts with `.`) |
| | `jane@example.com.` (domain ends with `.`) |

Phone (after trimming):

| accepted | rejected (reason) |
|---|---|
| `5551234567` | `555-1234` (7 digits) |
| `555-123-4567` | `15551234567` (11 digits, leading 1) |
| `(555) 123-4567` | `1-555-123-4567` (11 digits) |
| `(555)123-4567` | `+1 555 123 4567` (`+` not removed) |
| `555.123.4567` | `555_123_4567` (`_` not removed) |
| ` 555 123 4567 ` | `555-123-456a` (letter) |
| | `555\t123\t4567` (interior tab not removed) |

Zip (after trimming):

| accepted | rejected (reason) |
|---|---|
| `12345` | `1234`, `123456` (wrong length) |
| `12345-6789` | `123456789` (ZIP+4 without dash) |
| ` 12345 ` | `12345 6789`, `12345-678`, `12345-`, `12345-67890` |
| | `abcde` |

Implementation hints that work as written: phone separators can be removed with `trimmed.replace(/[ ().-]/g, "")` followed by `/^[0-9]{10}$/.test(...)`. The `-` is last in the class, so it is a literal. The email rules can be checked with `split("@")` (length must be 2), then `startsWith(".")` and `endsWith(".")` on the domain.

## Acceptance criteria
- AC-1: `src/subscriber/validateSignup.ts` exports `validateSignup`, `SignupInput`, `SignupField` and `SignupResult` with the signatures in Interfaces. It has no default export and no `import` statement. Check: `npx tsc --noEmit` passes with the test file importing them. The reviewer reads the module to confirm there is no default export and no import.
- AC-2: Valid input returns `{ ok: true, value }`, where `value` holds the trimmed original strings and `value.phone` is not normalized (D1, D2). Check: `npm test`, test "returns ok with trimmed values for valid input" in `test/validateSignup.test.ts`, which uses `assert.deepEqual` on the first example in Data shapes.
- AC-3: Email follows D4: every accepted email in the Data shapes table passes and every rejected one fails with `errors.email === "Enter a valid email address."`. Check: `npm test`, tests "accepts valid emails" and "rejects invalid emails" in `test/validateSignup.test.ts`. Each case pairs that email with a valid phone and zip.
- AC-4: Phone follows D5 and D6: every accepted phone in the table passes and every rejected one fails with `errors.phone === "Enter a 10-digit US phone number."`. Check: `npm test`, tests "accepts phones with spaces, dashes, dots and parentheses" and "rejects phones that are not exactly 10 digits" in `test/validateSignup.test.ts`. The rejected cases include `15551234567` and `+1 555 123 4567`.
- AC-5: Zip follows D7: every accepted zip in the table passes and every rejected one fails with `errors.zip === "Enter a 5-digit ZIP code or ZIP+4."`. Check: `npm test`, tests "accepts 5-digit and ZIP+4 zips" and "rejects malformed zips" in `test/validateSignup.test.ts`.
- AC-6: A failure result is exactly `{ ok: false, errors }`, with a key for every invalid field, no key for a valid field, and no `value` key (D8, D9). Check: `npm test`, test "reports every invalid field and only those" in `test/validateSignup.test.ts`, which uses `assert.deepEqual` on the second example in Data shapes and on a case where only `zip` is bad.
- AC-7: Empty and whitespace-only fields are invalid, with the normal field message (D3). Check: `npm test`, test "treats empty and whitespace-only fields as invalid" in `test/validateSignup.test.ts`, which uses `assert.deepEqual` on the third example in Data shapes.
- AC-8: No input value appears in a failure result, and the function writes nothing to the console. Check: `npm test`, test "never includes input values in errors" in `test/validateSignup.test.ts`. It calls `validateSignup({ email: "SENTINEL-email-7731", phone: "SENTINEL-phone-7731", zip: "SENTINEL-zip-7731" })` and asserts `!JSON.stringify(result).includes("SENTINEL")`. Also test "never writes to the console", which takes `t` (`test("...", (t) => { ... })`), calls `t.mock.method(console, name)` for each of `"log"`, `"info"`, `"warn"`, `"error"` and `"debug"`, runs one valid and one invalid input, and asserts every mock's `.mock.callCount()` is `0`. The reviewer also reads the module to confirm it contains no `console` or `process` references.
- AC-9: The input object is not changed, and a frozen input works. Check: `npm test`, test "does not mutate the input" in `test/validateSignup.test.ts`. It passes `Object.freeze({ email: " jane@example.com ", phone: "555-123-4567", zip: "12345" })`, asserts the result is ok, and asserts with `assert.deepEqual` that the input still equals its original untrimmed fields.
- AC-10: Lint, typecheck and the full test suite pass. Check: `npm run lint`, `npx tsc --noEmit` and `npm test`, the commands in `.claude/hooks/verify-commands.sh`, all run by `.claude/hooks/verify.sh`.

## Task split
### T1: Add validateSignup and its node:test tests
- owned_files: [src/subscriber/validateSignup.ts, test/validateSignup.test.ts]
- depends_on: []
- covers: [AC-1, AC-2, AC-3, AC-4, AC-5, AC-6, AC-7, AC-8, AC-9, AC-10]

Notes for the implementer:
- Use the test names in Acceptance criteria exactly, so the reviewer can map each criterion to a test.
- Compare the messages with the exact strings in Data shapes. Use `assert.deepEqual` for whole results, and `assert.equal` for a single message.
- In the accept and reject tests, loop over the tables' values inside one `test(...)` per name. Put the failing value in the assertion's message argument so a failure shows which case broke. That is test output, not module output, so it doesn't break D9.

## Risks
- Interpretation of "a dot after it" (D4). This spec reads it as: the domain has a `.` that is not its first or last character. Consecutive dots and interior spaces in the email are accepted (`jane doe@example.com` passes), because the goal gives no rule for them. If the lead wants stricter emails, D4, AC-3 and the email table change.
- `value.phone` holds the trimmed original, not the 10 digits (D2). If downstream code needs digits only, that is a follow-up with a new field or a new function, not a change to this one.
- No runtime type guard. A non-string field (for example `undefined` from an untyped caller) makes `.trim()` throw a `TypeError`. That error's message names no input value, but the behaviour is untested and out of scope. If the form handler can pass untyped data, the lead should add a guard requirement before T1 starts.
- Leading `1` or `+1` is rejected (D6). Users who type a country code get the phone error. This is the literal reading of "10 US digits".
- `src/subscriber/` is a new directory. `tsconfig.json` includes `src` recursively, `eslint.config.js` lints the whole repo (`eslint .`, ignoring only `node_modules/` and `.claude/worktrees/`), and `npm test` picks up `test/**/*.test.ts`, so no config change is needed.
