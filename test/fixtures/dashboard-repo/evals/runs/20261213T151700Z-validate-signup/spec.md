Status: READY
# Spec: pure validateSignup(input) for the subscriber signup form

## Goal
Add a pure function `validateSignup(input)` in `src/subscriber/validateSignup.ts` that checks the subscriber signup form's `email`, `phone` and `zip` fields. It returns `{ ok: true, value }` with the trimmed values, or `{ ok: false, errors }` where `errors` maps each bad field to a short, fixed message. Add `node:test` tests in `test/validateSignup.test.ts`. Subscriber contact details are personal data (QUALITY_BAR.md QB-C7), so the function must never log, and no error message may contain any part of the input.

"Pure" means: no side effects, no I/O, no logging, no module state, the input is not changed, and the same input always gives the same result.

Out of scope:
- Wiring the function into a form, page, HTTP handler or storage. No caller is added.
- Re-exporting from `src/index.ts`. That barrel is the workflow checker's API, and editing it would put a file outside T1's owned_files.
- Normalizing values beyond trimming (no lowercasing of email, no stripping of phone punctuation in `value`). See the `value.phone` decision below.
- North American Numbering Plan rules (area codes starting with 0 or 1, 555 numbers), country codes, extensions, and non-US phone or postal formats.
- Full RFC 5322 email validation, DNS or MX lookups, and checking that a ZIP code exists.
- Localized or configurable messages, and options of any kind.
- Changes to package.json, tsconfig.json, eslint.config.js, `.claude/`, `orchestration/` (other than this spec), or any other existing file.

## Interfaces
`src/subscriber/validateSignup.ts` (new module and new directory, ESM, named exports only, no default export, no imports):

```ts
export type SignupField = "email" | "phone" | "zip";

export interface SignupValue {
  email: string;
  phone: string;
  zip: string;
}

export type SignupErrors = Partial<Record<SignupField, string>>;

export type SignupResult =
  | { ok: true; value: SignupValue }
  | { ok: false; errors: SignupErrors };

export function validateSignup(input: unknown): SignupResult
```

The parameter is `unknown`, not a typed object, because this is the boundary where untrusted form data enters (QB-C7). A caller holding a typed `{ email: string; phone: string; zip: string }` can still pass it with no cast.

Behaviour:
1. If `input` is not an object (`typeof input !== "object"`) or is `null`, treat it as `{}`, so all three fields get the "required" message. It does not throw. Arrays are objects with no `email`, `phone` or `zip` properties, so they give the same result.
2. Each field is read by plain property access (`input.email` and so on) and checked on its own, in the order email, phone, zip. Every bad field is reported; checking does not stop at the first bad field.
3. For each field, the first rule that applies decides it:
   - The value is `undefined` (missing) or `null`: the field's "required" message. Reason: forms and JSON bodies often send `null` for an empty field, and the user's fix is the same as for a missing one.
   - The value is any other non-string (number, boolean, object, array): the field's "must be a string" message. Reason: this is a tampered or buggy request, not a user typo, so it gets its own message for whoever debugs it; it is still a returned error, not a throw.
   - The value, after `String.prototype.trim()`, is `""`: the field's "required" message.
   - The trimmed value fails the field's format rule (below): the field's "invalid" message.
   - Otherwise the field is valid, and its trimmed value goes into `value`.
4. If no field is bad, return `{ ok: true, value: { email, phone, zip } }` with the trimmed strings. Otherwise return `{ ok: false, errors }`, where `errors` has a key for each bad field and no other key.
5. Fields on `input` other than `email`, `phone` and `zip` are ignored: they do not cause an error and are not copied into `value`. Reason: the form may post extra fields (such as a submit button name), and `value` must hold only checked data.
6. Nothing is logged (no `console` call of any kind), and the input object is not changed.

Format rules, checked on the trimmed string:
- email: all of these must hold.
  - It contains no whitespace character (anything `/\s/` matches). Reason: an address with an inner space can't be delivered, and the goal's "trimmed values" implies the stored value has no stray spaces.
  - It contains exactly one `@`.
  - The part before the `@` (local part) is not empty.
  - The part after the `@` (domain) contains at least one `.`, and does not start or end with `.`. This is how "a dot after it" is read: there must be a dot after the `@` with at least one character between the `@` and the dot, and at least one character after the last dot. A dot only in the local part (`a.b@com`) does not count.
  - Not checked (accepted if the rules above hold): consecutive dots (`a@b..com`), leading or trailing dots in the local part, characters such as `+`, and letter case. Reason: the goal names only the `@` and dot rules, and stricter rules risk rejecting real addresses.
  - One regex that implements exactly these rules, if the implementer wants it: `/^[^\s@]+@[^\s@.][^\s@]*\.[^\s@]*[^\s@.]$/`.
- phone: remove every `" "` (U+0020 space), `"-"`, `"."`, `"("` and `")"` character from the trimmed string. The result must match `/^[0-9]{10}$/`.
  - Leading country code: not allowed. `"+1 555 123 4567"` fails (the `+` is not removed), and `"1-555-123-4567"` fails (11 digits). Reason: the goal says 10 digits.
  - Other characters (tabs, `+`, `/`, letters, `x` extensions, non-ASCII digits such as fullwidth digits) are not removed, so they make the phone invalid.
  - Parentheses don't need to be balanced or placed around the area code (`"555)123(4567"` is valid). Reason: the goal says to remove them, not to check their placement.
- zip: the trimmed string matches `/^[0-9]{5}(-[0-9]{4})?$/`. `"123456789"` (9 digits with no dash) and `"12345 6789"` fail.

`[0-9]` is used rather than `\d` to make it plain that only ASCII digits count. (In JavaScript, `\d` without the `u` flag also matches only ASCII digits, so either is correct.)

Decided: `value.phone` and `value.zip` are the trimmed strings as typed, not normalized. For example, `"(555) 123-4567"` stays `"(555) 123-4567"`, not `"5551234567"`. Reason: the goal says it returns "trimmed values", and normalizing would be an unasked feature (QB-C1). See Risks.

Error messages are these exact strings. None of them contains any part of the input.

| field | required (missing, `null` or empty after trim) | must be a string (other non-string) | invalid (fails the format rule) |
|---|---|---|---|
| email | `"Email is required."` | `"Email must be a string."` | `"Enter a valid email address."` |
| phone | `"Phone is required."` | `"Phone must be a string."` | `"Enter a 10-digit US phone number."` |
| zip | `"ZIP code is required."` | `"ZIP code must be a string."` | `"Enter a 5-digit ZIP code or ZIP+4."` |

Module conventions (from existing `src/` and `test/` files):
- Two-space indent, double quotes, semicolons.
- A one-line `//` header comment at the top of the module saying what it does (as in `src/paths.ts` and `src/spec.ts`).
- Tests import with an explicit `.ts` extension: `import { validateSignup } from "../src/subscriber/validateSignup.ts";`. This works because tsconfig.json sets `allowImportingTsExtensions` and `verbatimModuleSyntax`, and `npm test` runs with `--experimental-strip-types`. Because of `verbatimModuleSyntax`, a type-only import must be written `import type { ... }`.
- Tests use `import { test } from "node:test";` and `import assert from "node:assert/strict";`. In `node:assert/strict`, `assert.deepEqual` is the strict deep equal, so it fails on extra or missing keys. Use it to check whole result objects.

## Data shapes
Input: any value. The expected shape is `{ email: string, phone: string, zip: string }`, possibly with extra fields.

Output: `SignupResult` as in Interfaces. An `ok: true` result has exactly the keys `ok` and `value`, and `value` has exactly the keys `email`, `phone` and `zip`. An `ok: false` result has exactly the keys `ok` and `errors`, and `errors` has one or more of the keys `email`, `phone` and `zip`.

Example values (each row changes one field of the valid base `{ email: "a@b.co", phone: "5551234567", zip: "12345" }` unless the row says otherwise):

| input | result |
|---|---|
| `{ email: " A.User+tag@Example.com ", phone: " (555) 123-4567 ", zip: " 12345-6789 " }` | `{ ok: true, value: { email: "A.User+tag@Example.com", phone: "(555) 123-4567", zip: "12345-6789" } }` |
| base plus `extra: "x"` | `{ ok: true, value: { email: "a@b.co", phone: "5551234567", zip: "12345" } }` |
| email `"a@b..com"` | ok (consecutive dots are not checked) |
| email `"a@b@c.com"`, `"@b.com"`, `"a@"`, `"a@bcom"`, `"a@.com"`, `"a@b."`, `"a.b@com"`, `"a b@c.com"` | `errors: { email: "Enter a valid email address." }` |
| phone `"555.123.4567"`, `"555-123-4567"`, `"555 123 4567"`, `"(555)123-4567"` | ok, `value.phone` is the trimmed input |
| phone `"+1 555 123 4567"`, `"1-555-123-4567"`, `"555-1234"`, `"555-123-456a"`, `"555\t123\t4567"` | `errors: { phone: "Enter a 10-digit US phone number." }` |
| zip `"1234"`, `"123456"`, `"12345-678"`, `"12345 6789"`, `"123456789"`, `"ABCDE"` | `errors: { zip: "Enter a 5-digit ZIP code or ZIP+4." }` |
| email `"   "` | `errors: { email: "Email is required." }` |
| `{ phone: "5551234567", zip: "12345" }` (email missing) | `errors: { email: "Email is required." }` |
| email `null` | `errors: { email: "Email is required." }` |
| email `42` | `errors: { email: "Email must be a string." }` |
| `{ email: "bad", phone: "123", zip: "x" }` | `errors` has all three invalid messages |
| `null`, `undefined`, `"x"`, `42`, `[]`, `{}` | `errors: { email: "Email is required.", phone: "Phone is required.", zip: "ZIP code is required." }` |

## Acceptance criteria
- AC-1: `src/subscriber/validateSignup.ts` exports `validateSignup(input: unknown): SignupResult` and the types `SignupField`, `SignupValue`, `SignupErrors` and `SignupResult` as written in Interfaces. It has no default export and no imports. Check: `npx tsc --noEmit` passes, and `test/validateSignup.test.ts` imports `{ validateSignup }` from `"../src/subscriber/validateSignup.ts"`. The reviewer reads the file to confirm there is no default export and no import.
- AC-2: Valid input gives `{ ok: true, value }`, where `value` holds exactly the three trimmed strings, with case and punctuation kept, and extra input fields are dropped. Check: `npm test`, tests "returns ok with trimmed values for valid input" and "ignores extra fields and leaves them out of value" in `test/validateSignup.test.ts`, using `assert.deepEqual` on the whole result (the first two rows of the Data shapes table).
- AC-3: The email rules work as decided: rejected for whitespace, zero or more than one `@`, an empty local part, a domain with no dot, or a domain starting or ending with `.`; accepted for `a@b.co` and `a@b..com`. Check: `npm test`, tests "accepts valid emails" and "rejects invalid emails with the email message" in `test/validateSignup.test.ts`, covering every email in the Data shapes table. Each rejected case asserts `deepEqual(result, { ok: false, errors: { email: "Enter a valid email address." } })`.
- AC-4: The phone rules work as decided: spaces, dashes, dots and parentheses are removed before checking for exactly 10 ASCII digits; a leading `+1` or `1` country code, other characters and wrong digit counts are rejected; and `value.phone` is the trimmed string, not the digits. Check: `npm test`, tests "accepts 10-digit phones with separators", "rejects phones with a country code" and "rejects phones with wrong digits or other characters" in `test/validateSignup.test.ts`, covering every phone in the Data shapes table.
- AC-5: The zip rules work as decided: `12345` and `12345-6789` are accepted, and every zip row in the Data shapes table is rejected. Check: `npm test`, tests "accepts 5-digit and ZIP+4 zips" and "rejects malformed zips" in `test/validateSignup.test.ts`.
- AC-6: A missing field, a `null` field, or a field that is empty after trimming gets that field's "required" message. Any other non-string gets that field's "must be a string" message. A non-object or `null` input returns all three "required" messages and does not throw. Check: `npm test`, tests "reports missing, null and blank fields as required", "reports non-string fields as must be a string" and "treats non-object input as all fields missing" in `test/validateSignup.test.ts`. The first two cover each of the three fields; the third covers `null`, `undefined`, `"x"`, `42`, `[]` and `{}`.
- AC-7: All bad fields are reported together, and `errors` has keys only for bad fields. Check: `npm test`, tests "reports every bad field at once" and "errors only lists bad fields" in `test/validateSignup.test.ts`, using `assert.deepEqual` on the whole result.
- AC-8: Every error message is one of the nine exact strings in the Interfaces table, and no message contains the input. Check: `npm test`, test "error messages never contain input values" in `test/validateSignup.test.ts`. It calls `validateSignup` with bad values that carry a recognizable marker (for example email `"zz-secret@nodot"`, phone `"zz-secret-555"`, zip `"zz-secret"`, and the non-string `{ email: 12345678 }`), and for each message asserts that it is in the list of nine strings and that `!message.includes("zz-secret")` (and `!message.includes("12345678")`). The exact-string asserts in AC-3 to AC-7 also check this.
- AC-9: The function never logs and does not change its input. Check: `npm test`, test "does not log or mutate input" in `test/validateSignup.test.ts`. Inside `test("...", (t) => { ... })` it calls `t.mock.method(console, name)` for each of `"log"`, `"info"`, `"warn"`, `"error"` and `"debug"`, then calls `validateSignup` with one valid and one invalid input, and asserts that each mock's `mock.callCount()` is `0`. It also asserts with `assert.deepEqual` that a copy taken with `structuredClone` before the call still equals the input after the call (inputs with leading and trailing spaces, so trimming in place would be caught). The reviewer also reads the module to confirm there is no `console`, `process` or other I/O reference.
- AC-10: Lint, typecheck and the full test suite pass. Check: `npm run lint`, `npx tsc --noEmit` and `npm test`, the commands in `.claude/hooks/verify-commands.sh`, run by `.claude/hooks/verify.sh`.

## Task split
### T1: Add validateSignup and its node:test tests
- owned_files: [src/subscriber/validateSignup.ts, test/validateSignup.test.ts]
- depends_on: []
- covers: [AC-1, AC-2, AC-3, AC-4, AC-5, AC-6, AC-7, AC-8, AC-9, AC-10]

Notes for the implementer:
- Use the exact test names from the acceptance criteria, so the reviewer can match each criterion to a test.
- Error messages are the exact strings in the Interfaces table. Tests compare whole result objects with `assert.deepEqual`, not just `ok`.
- Don't put error messages in template literals with input values, and don't add `console` calls, even while debugging, in committed code.
- `t.mock.method` mocks are restored automatically when the test ends, so no manual restore is needed.

## Risks
- `value.phone` is the trimmed string, not the 10 normalized digits. This follows the goal's "trimmed values" literally. Code that later stores or dials the number will probably want `"5551234567"`. If the lead wants normalized digits in `value` (or a separate field), AC-2 and AC-4 change.
- The email rules are decided beyond the goal's two rules in two ways: whitespace is rejected, and the domain must not start or end with `.`. Consecutive dots are accepted. Either choice could be changed. The decision is in Interfaces with its reason.
- A leading `1` or `+1` country code is rejected, so a subscriber who types `+1 555 123 4567` gets an error. This follows "10 US digits". Accepting and stripping a leading `1` would be a change to AC-4.
- Error message wording is fixed by this spec, not by the goal. Tests assert the exact strings, so a wording change means editing both files.
- Assumption: `validateSignup` is not re-exported from `src/index.ts` and has no caller yet.
- Not covered: inputs whose property getters throw, or Proxy objects. `validateSignup` reads each property once with plain access, and if a getter throws, the error propagates. A plain form or JSON body can't produce this.
- Tooling, checked: `npm test` runs `node --experimental-strip-types --test "test/**/*.test.ts"`, which picks up `test/validateSignup.test.ts`. tsconfig.json includes `src` and `test`, so `src/subscriber/` is typechecked. `eslint.config.js` lints the whole repo except `node_modules/` and `.claude/worktrees/`. No config change is needed. package.json requires Node `>=22.6`, and `t.mock.method` and `mock.callCount()` exist there.
