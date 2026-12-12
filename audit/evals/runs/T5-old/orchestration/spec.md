Status: READY
# Spec: validateSignup pure function for the subscriber signup form

## Goal
Add a pure, synchronous function `validateSignup(input)` in `src/subscriber/validateSignup.ts` that validates the subscriber signup form fields `email`, `phone` and `zip`. It trims every field, validates the trimmed values, and returns either `{ ok: true, value }` with the trimmed values or `{ ok: false, errors }` where `errors` has an entry for each failing field only, holding a fixed short message. It never logs anything and its messages never contain any part of the input. Tests use `node:test` in `test/validateSignup.test.ts`.

Why: one well-defined validation contract for the signup form that is safe to show to users and safe to put in logs (no PII echoed back).

Out of scope: re-exporting from `src/index.ts` (it is not owned by this task; `test/index.test.ts` must keep passing unchanged); i18n of messages; MX/DNS checks or full RFC 5322 email validation; international phone numbers; checking that a zip code actually exists; any UI or HTTP wiring; normalizing the phone to digits in the returned value.

## Interfaces
Module: `src/subscriber/validateSignup.ts` (ESM, TypeScript run via `--experimental-strip-types`, so use only erasable syntax: no `enum`, no `namespace`, no parameter properties; type-only exports must be imported with `import type`, as `verbatimModuleSyntax` is on).

Exports:
- `export type SignupField = "email" | "phone" | "zip";`
- `export interface SignupInput { email: string; phone: string; zip: string; }`
- `export interface SignupValue { email: string; phone: string; zip: string; }`
- `export type SignupErrors = Partial<Record<SignupField, string>>;`
- `export type SignupResult = { ok: true; value: SignupValue } | { ok: false; errors: SignupErrors };`
- `export const SIGNUP_ERROR_MESSAGES` : a frozen object (`Object.freeze({...} as const)`) with exactly the six strings listed under Data shapes.
- `export function validateSignup(input: SignupInput): SignupResult`

Behaviour of `validateSignup`:
1. For each field, if `typeof input[field] !== "string"` at runtime, treat it as the empty string (so it gets the "required" message). It never throws for any object argument with these keys.
2. Trim each field with `String.prototype.trim()`. All validation runs on the trimmed value.
3. Empty after trimming gives the field's `required` message. Otherwise the field rule below is applied, and a failure gives the field's `invalid` message.
4. If no field fails: return `{ ok: true, value: { email, phone, zip } }`, where each value is the trimmed string. `value.phone` is the trimmed raw string, not the normalized digits (for example input `" (555) 123-4567 "` gives `value.phone === "(555) 123-4567"`). Callers that need digits strip the separators themselves.
5. If one or more fields fail: return `{ ok: false, errors }`. `errors` has a key only for each failing field (no keys for valid fields, and no keys with value `undefined`). There is no `value` property on a failure result.
6. Pure: it does not mutate `input`, has no I/O, and never calls `console.*` or any other logger. Error strings are only the constants in `SIGNUP_ERROR_MESSAGES`, never built from input.

Field rules (applied to the trimmed, non-empty value `s`):
- email: valid if and only if all of these hold:
  - `s` contains no whitespace characters (`/\s/` does not match);
  - `s` contains exactly one `@`;
  - the local part (before `@`) is non-empty;
  - the domain part (after `@`) contains at least one `.`, does not start with `.` and does not end with `.`.
  - So `"a@.com"` (dot right after `@`), `"a@b."` (dot at the end), `"a@b"`, `"@b.com"`, `"a@b@c.com"` and `"a b@c.com"` are invalid; `"a@b.co"` and `"first.last@sub.example.com"` are valid. `"a@b..c"` is accepted (consecutive dots are not checked; see Risks).
- phone: remove every occurrence of the five separator characters space `" "`, `"-"`, `"."`, `"("` and `")"` (no other characters are removed: tabs and `+` are kept). Valid if and only if the result matches `/^[0-9]{10}$/`. The separators are not checked for position or balance (so `"555)123(4567"` is accepted). A leading country code is rejected: `"1 555 123 4567"`, `"15551234567"` and `"+1 555 123 4567"` are invalid, because the goal says "10 US digits" and accepting 11 digits would make the returned raw value ambiguous. NANP rules (such as the area code not starting with 0 or 1) are not checked.
- zip: valid if and only if `s` matches `/^[0-9]{5}(-[0-9]{4})?$/`. So `"12345"` and `"12345-6789"` are valid; `"1234"`, `"123456"`, `"12345-678"`, `"12345 6789"`, `"123456789"` and `"12345-"` are invalid.

Errors: the function does not throw for valid-typed input. Validation failures are returned, not thrown.

## Data shapes
`SIGNUP_ERROR_MESSAGES` (exact strings; tests compare against these literals):
```ts
{
  emailRequired: "Email is required.",
  emailInvalid: "Enter a valid email address.",
  phoneRequired: "Phone number is required.",
  phoneInvalid: "Enter a 10-digit US phone number.",
  zipRequired: "ZIP code is required.",
  zipInvalid: "Enter a 5-digit ZIP code or ZIP+4.",
}
```

Examples:
- `validateSignup({ email: "  a@b.co ", phone: " (555) 123-4567 ", zip: " 12345-6789 " })`
  gives `{ ok: true, value: { email: "a@b.co", phone: "(555) 123-4567", zip: "12345-6789" } }`
- `validateSignup({ email: "a@b.co", phone: "555.123.4567", zip: "1234" })`
  gives `{ ok: false, errors: { zip: "Enter a 5-digit ZIP code or ZIP+4." } }`
- `validateSignup({ email: "   ", phone: "15551234567", zip: "" })`
  gives `{ ok: false, errors: { email: "Email is required.", phone: "Enter a 10-digit US phone number.", zip: "ZIP code is required." } }`

## Acceptance criteria
- AC-1: Valid input returns `{ ok: true, value }` with each field trimmed, `value.phone` is the trimmed raw string (separators kept), and the result has no `errors` key. Check: `npm test`, test "valid input returns ok with trimmed values" in test/validateSignup.test.ts
- AC-2: Email rules: each valid and invalid example listed under Interfaces gives the stated result, including dot right after `@`, dot at the end, two `@`, no `@`, empty local part and internal whitespace. Check: `npm test`, test "email: accepts valid and rejects invalid addresses" in test/validateSignup.test.ts
- AC-3: Phone rules: 10 digits with any mix of spaces, dashes, dots and parentheses are accepted; 9 or 11 digits, a leading `1` or `+1` country code, letters and tabs inside are rejected with `phoneInvalid`. Check: `npm test`, test "phone: accepts 10 digits with separators and rejects country code and wrong length" in test/validateSignup.test.ts
- AC-4: Zip rules: `12345` and `12345-6789` are accepted; each invalid zip example under Interfaces is rejected with `zipInvalid`. Check: `npm test`, test "zip: accepts 5 digits and ZIP+4 only" in test/validateSignup.test.ts
- AC-5: Empty and whitespace-only fields give the field's `required` message (not `invalid`), and validation runs on trimmed values (for example `" 12345 "` is a valid zip). Check: `npm test`, test "empty or whitespace-only fields are required" in test/validateSignup.test.ts
- AC-6: On failure, `errors` contains exactly the failing fields: `Object.keys(errors)` equals the set of failing fields, with no `undefined` values and no `value` key on the result. Check: `npm test`, test "errors contains only failing fields" in test/validateSignup.test.ts
- AC-7: Every error string is one of the six `SIGNUP_ERROR_MESSAGES` literals and never contains the input: with distinctive invalid inputs (for example `"SECRET-EMAIL@x"`, `"SECRET-PHONE"`, `"SECRET-ZIP"`), no message contains any of those inputs (or their trimmed forms), and `SIGNUP_ERROR_MESSAGES` deep-equals the literal object under Data shapes. Check: `npm test`, test "error messages are fixed and never echo input" in test/validateSignup.test.ts
- AC-8: The function never logs and is pure: with `console.log`, `console.info`, `console.warn`, `console.error` and `console.debug` replaced by `node:test` mocks (`t.mock.method`), valid and invalid calls make zero console calls, and the input object deep-equals a copy taken before the call. Check: `npm test`, test "does not log or mutate input" in test/validateSignup.test.ts
- AC-9: The project's lint and typecheck pass with the new files, and the existing tests still pass. Check: `npm run lint`, `npx tsc --noEmit`, `npm test`

## Task split
### T1: Implement validateSignup with node:test tests
- owned_files: [src/subscriber/validateSignup.ts, test/validateSignup.test.ts]
- depends_on: []
- covers: [AC-1, AC-2, AC-3, AC-4, AC-5, AC-6, AC-7, AC-8, AC-9]

Notes for the implementer: follow the style of existing tests (for example test/paths.test.ts): `import { test } from "node:test"`, `import assert from "node:assert/strict"`, and import from `"../src/subscriber/validateSignup.ts"` with the `.ts` extension. Use the exact test names given in the Acceptance criteria. Do not edit src/index.ts or any other file.

## Risks
- Phone return value: the goal says "trimmed values", so `value.phone` is the trimmed raw string, not digits. Downstream code that expects normalized digits must strip separators itself. If the lead or user prefers digits, this is a one-line change plus AC-1 and the examples.
- The email rule is deliberately minimal, as the goal asks. It accepts some addresses that are not real (for example `a@b..c`, `a@-b.c`, and non-ASCII characters) and does not check TLD length. Tightening it is out of scope.
- A leading `1`/`+1` country code is rejected. That may annoy some US users who type `+1`; it was chosen to keep "10 US digits" literal and the returned raw value unambiguous.
- Assumption: callers pass the documented string fields. Non-string fields are treated as empty (so they get the "required" message) rather than throwing; there are no tests for a `null`/`undefined` input object, and it may throw.
- Only ASCII separators (space, `-`, `.`, `(`, `)`) are stripped from the phone. Tabs, NBSP and Unicode dashes inside the number cause rejection; leading or trailing ones are removed by `trim()`.
- Check commands come from .claude/hooks/verify-commands.sh: `npm run lint`, `npx tsc --noEmit`, `npm test`. The test glob `test/**/*.test.ts` picks up the new test file automatically.
