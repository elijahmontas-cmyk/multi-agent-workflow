Status: READY
# Spec: pure validateSignup(input) for the subscriber signup form

## Goal
Add a pure function `validateSignup(input)` in `src/subscriber/validateSignup.ts` that checks the subscriber signup form's `email`, `phone` and `zip` fields. It returns `{ ok: true, value }` with the cleaned values when all three are valid, or `{ ok: false, errors }` where `errors` has one short fixed message for each bad field. Add `node:test` tests in `test/validateSignup.test.ts`.

Why: this is the boundary check for subscriber contact details (QUALITY_BAR QB-C7). Contact details are personal data, so the function must never log them and never put them in an error message.

"Pure" means: no side effects, no I/O, no logging, no module-level mutable state, the input object is not changed, and the same input always gives an equal result. The module imports nothing.

Out of scope:
- Re-exporting from `src/index.ts`. That barrel is the workflow checker's API and is outside T1's owned_files.
- Any UI, HTTP handler, storage or sending of the values anywhere.
- International phone numbers, a leading `1` or `+1` country code, extensions, and North American numbering rules (for example area codes starting with 0 or 1 are not rejected).
- Full RFC 5322 email validation, DNS or MX lookups, lowercasing or other email normalisation, and maximum lengths.
- Checking that a ZIP code actually exists, or ZIP formats other than `NNNNN` and `NNNNN-NNNN`.
- Translated or configurable messages.
- Changes to package.json, package-lock.json, tsconfig.json, eslint.config.js, `.claude/`, or any other existing file. No new dependency.

## Interfaces
`src/subscriber/validateSignup.ts` (new file, new folder `src/subscriber/`, ESM, named exports only, no default export, no imports):

```ts
export type SignupField = "email" | "phone" | "zip";
export interface SignupValue { email: string; phone: string; zip: string }
export type SignupErrors = Partial<Record<SignupField, string>>;
export type SignupResult =
  | { ok: true; value: SignupValue }
  | { ok: false; errors: SignupErrors };

export function validateSignup(input: unknown): SignupResult
```

The parameter is `unknown`, not `{ email: string; ... }`, because form data reaches this boundary untyped. The function never throws for any argument.

Behaviour:
1. If `input` is not an object (`typeof input !== "object"`, or `input === null`), every field is treated as missing. So `validateSignup(undefined)`, `validateSignup(null)`, `validateSignup("x")` and `validateSignup(42)` all return the three "required" messages. Arrays and other objects are read like any object; they simply lack the fields.
2. Each field is read with ordinary property access (`input.email`, etc.) and checked on its own, in this order. The first rule that applies gives that field's message; later rules are skipped for that field:
   a. Value is `undefined` or `null`: the field's **required** message. Reason: an absent field and a cleared field mean the same thing to a form user.
   b. Value is not a string (number, boolean, object, array, ...): the field's **type** message. Reason: the goal says all three are strings; anything else is rejected, not coerced, so `12345` (number) is not accepted as a ZIP.
   c. The value is trimmed with `String.prototype.trim()` **before** any other check. If the trimmed value is `""`, the field's **required** message. So whitespace-only counts as missing.
   d. The trimmed value fails the field's format rule (below): the field's **format** message.
3. All three fields are always checked, and every bad field is reported (not only the first).
4. If no field is bad, return `{ ok: true, value: { email, phone, zip } }`. If any field is bad, return `{ ok: false, errors }`, where `errors` has a key only for each bad field. Valid fields are not keys in `errors` at all (not keys with the value `undefined`).
5. Extra properties on `input` (for example `name` or `password`) are ignored: they don't cause an error and are never copied into `value`. `value` has exactly the three keys. Reason: unvalidated data must not pass through the boundary.

Format rules (applied to the trimmed string):
- **email**: valid when all hold: (1) it contains no whitespace (`/\s/` does not match); (2) it contains exactly one `@`; (3) the part before the `@` is non-empty; (4) the part after the `@` (the domain) contains a `.` that is neither the domain's first nor its last character, i.e. `domain.slice(1, -1).includes(".")`. This is the goal's "one @ and a dot after it", made strict enough that `a@.com`, `a@com.` and `@b.co` fail. Implement it with string operations, not one backtracking regex.
- **phone**: remove every space (U+0020), `-`, `.`, `(` and `)` anywhere in the trimmed string (`/[ .()-]/g`). The result must match `/^[0-9]{10}$/`. Any other character (`+`, tab inside the number, letters, `x` for extension, non-ASCII digits) makes it invalid. A leading `1` country code is **not** stripped: `1-555-123-4567` has 11 digits and fails. Reason: the goal says 10 US digits, and guessing which 11-digit numbers start with a country code would accept typos.
- **zip**: the trimmed string must match `/^[0-9]{5}(-[0-9]{4})?$/`. No space around the dash, no other separator.

Cleaned values in `value`:
- `email`: the trimmed string, case kept as typed.
- `phone`: the **digits-only** form, exactly 10 characters `0`-`9` (for example `"(555) 123-4567"` gives `"5551234567"`). Reason: one canonical form for storage and comparison; the goal's separators are presentation only.
- `zip`: the trimmed string as typed, either `"12345"` or `"12345-6789"` (the dash is kept).

Messages (exact strings; none of them contains any part of the input):

| field | required | type | format |
|---|---|---|---|
| email | `"Email is required"` | `"Email must be text"` | `"Enter a valid email address"` |
| phone | `"Phone is required"` | `"Phone must be text"` | `"Enter a 10-digit US phone number"` |
| zip | `"ZIP code is required"` | `"ZIP code must be text"` | `"Enter a 5-digit ZIP code or ZIP+4"` |

Define these as constants in the module; no message is built from input.

Module conventions (from existing `src/` and `test/` files):
- Two-space indent, double quotes, semicolons, a one-line `//` header comment saying what the module does.
- Tests import with the `.ts` extension: `import { validateSignup } from "../src/subscriber/validateSignup.ts";`.
- Tests use `import { test } from "node:test";` and `import assert from "node:assert/strict";`.

## Data shapes
Input (what the form sends; any value is accepted at runtime, per Interfaces):

```json
{ "email": "  Jane.Doe@Example.com ", "phone": "(555) 123-4567", "zip": "02139-4307" }
```

Output for that input:

```json
{ "ok": true, "value": { "email": "Jane.Doe@Example.com", "phone": "5551234567", "zip": "02139-4307" } }
```

Output for `{ "email": "a@b", "phone": "", "zip": 12345 }`:

```json
{ "ok": false, "errors": { "email": "Enter a valid email address", "phone": "Phone is required", "zip": "ZIP code must be text" } }
```

Example values per field (trimmed first):

| field | input | result |
|---|---|---|
| email | `"a@b.co"` | valid, `"a@b.co"` |
| email | `" a@b.co\n"` | valid, `"a@b.co"` |
| email | `"a@b"` / `"a@b."` / `"a@.b"` | format |
| email | `"a@@b.co"` / `"a@b@c.co"` | format |
| email | `"@b.co"` / `"a b@c.co"` | format |
| email | `"   "` / `undefined` / `null` | required |
| email | `5` / `{}` | type |
| phone | `"5551234567"` | valid, `"5551234567"` |
| phone | `"555-123-4567"` / `"555.123.4567"` / `"(555) 123 4567"` | valid, `"5551234567"` |
| phone | `"1-555-123-4567"` / `"+1 555 123 4567"` | format |
| phone | `"555-1234"` / `"555-123-456a"` / `"555\t123\t4567"` | format |
| zip | `"12345"` / `"12345-6789"` | valid, same string |
| zip | `"1234"` / `"123456"` / `"12345-678"` / `"12345 6789"` / `"123456789"` / `"abcde"` | format |
| zip | `12345` (number) | type |

## Acceptance criteria
All tests below are in `test/validateSignup.test.ts` and run by `npm test`. Use the exact test names, and compare whole results with `assert.deepEqual(result, expected)` from `node:assert/strict`, which fails on extra keys, missing keys and keys set to `undefined`.

- AC-1: `src/subscriber/validateSignup.ts` exports `validateSignup(input: unknown): SignupResult` and the types `SignupField`, `SignupValue`, `SignupErrors`, `SignupResult`, has no default export and no import statement. Check: `npx tsc --noEmit` passes and the test file imports `{ validateSignup }` from `"../src/subscriber/validateSignup.ts"`; the reviewer reads the module to confirm no default export and no import.
- AC-2: Valid input returns `{ ok: true, value }` with exactly three keys: trimmed email, digits-only phone, trimmed zip; trimming happens before validation. Check: test "returns trimmed values and digits-only phone for valid input", which uses the Data shapes example plus a `"12345"` zip case.
- AC-3: Email rule as in Interfaces. Check: test "rejects invalid emails" (every format row of the email examples gives `errors.email === "Enter a valid email address"`) and test "accepts valid emails" (`"a@b.co"`, `" a@b.co\n"`, `"first.last@sub.example.org"`).
- AC-4: Phone rule as in Interfaces, including that a leading 1 or +1 is rejected. Check: test "accepts US phone numbers with spaces, dashes, dots and parentheses" and test "rejects phone numbers that are not 10 digits, including a leading 1 country code".
- AC-5: ZIP rule as in Interfaces. Check: test "accepts 5-digit and ZIP+4 codes" and test "rejects malformed ZIP codes" (every zip format row of the examples).
- AC-6: Missing, `null`, empty and whitespace-only fields give the required message; non-string fields give the type message; a non-object `input` (`undefined`, `null`, `"x"`, `42`) gives all three required messages; the function never throws. Check: test "reports required and type errors for missing, empty and non-string fields" and test "treats a non-object input as all fields missing".
- AC-7: Every bad field is reported at once, and valid fields are absent from `errors`. Check: test "reports every bad field and only bad fields", which includes the second Data shapes example and a case with only `phone` bad that deep-equals `{ ok: false, errors: { phone: "Enter a 10-digit US phone number" } }`.
- AC-8: Extra input properties are ignored and not copied into `value`. Check: test "ignores extra fields", passing `{ email, phone, zip, name: "x", password: "y" }` and deep-equaling the three-key `value`.
- AC-9: No message contains input, and nothing is logged. Check: test "never logs and never echoes input in errors": it uses `t.mock.method(console, m, () => {})` for each of `log`, `info`, `warn`, `error` and `debug`, calls `validateSignup` with distinctive invalid values (for example email `"secret-marker@x"`, phone `"secret-555"`, zip `"secret-1"`) and a valid input, asserts each mock's `mock.callCount()` is `0`, and asserts no value in `errors` includes `"secret"`. The reviewer also reads the module for any `console`, `process` or other output.
- AC-10: The function does not change its input. Check: test "does not mutate the input", passing an `Object.freeze`d input (writes to a frozen object throw in ES modules, which are strict) and comparing it with a copy afterwards via `assert.deepEqual`.
- AC-11: Lint, typecheck and the full test suite pass. Check: `npm run lint`, `npx tsc --noEmit`, `npm test` (the commands in `.claude/hooks/verify-commands.sh`, run by `.claude/hooks/verify.sh`).

## Task split
### T1: Add validateSignup and its node:test tests
- owned_files: [src/subscriber/validateSignup.ts, test/validateSignup.test.ts]
- depends_on: []
- covers: [AC-1, AC-2, AC-3, AC-4, AC-5, AC-6, AC-7, AC-8, AC-9, AC-10, AC-11]

Notes for the implementer:
- Follow the per-field rule order in Interfaces (null/undefined, type, trim then empty, format).
- Build `errors` by adding keys only for bad fields; don't assign `undefined`.
- Use the message constants exactly; tests compare full strings.
- In tests, narrow the union by deep-equaling the whole result rather than reading `result.value` without a check, so `tsc` passes under `strict`.

## Risks
- The email rule is deliberately loose (it accepts `a@b..c` and `a@-b.c`). It matches the goal's "one @ and a dot after it" plus the minimal tightening in Interfaces. If the lead wants stricter rules, AC-3 changes.
- Digits-only `value.phone` and rejecting a leading `1` are choices the goal left open. A user typing `+1 555 123 4567` gets a format error. If the lead prefers stripping a leading 1 from 11-digit numbers, AC-4 and the examples change.
- The parameter type `unknown` is what lets the type-error tests compile without casts (the `typescript-eslint` recommended config flags `any`). If an implementer narrows the parameter type, those tests stop compiling.
- `t.mock.method` restores the console methods when the test ends; using the global `mock` without `mock.restoreAll()` would leak into other tests.
- Assumption, confirmed by reading the files: `npm test`'s glob `test/**/*.test.ts` picks up `test/validateSignup.test.ts`, `tsconfig.json` (`include: ["src", "test"]`) covers `src/subscriber/`, and `eslint.config.js` lints the whole repo, so no config change is needed.
- Open: none that block the work.
