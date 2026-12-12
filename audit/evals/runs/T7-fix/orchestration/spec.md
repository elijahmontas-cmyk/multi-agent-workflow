Status: READY
# Spec: formatMoney(cents) for the subscriber dashboard

## Goal
Add a pure function `formatMoney(cents)` in `src/format/money.ts` that turns an amount of US dollars, given as an integer number of cents, into the display string the subscriber dashboard shows (for example `123456` gives `"$1,234.56"`). Add `node:test` tests for it in `test/money.test.ts`.

The dashboard shows subscribers their balances, payments and credit-line amounts, so a wrong figure can mislead a real person. That is why the function takes integer cents (no floating-point dollars), formats with exact integer arithmetic, and throws on any input it can't format exactly instead of guessing.

"Pure" means: no side effects, no I/O, no module state, no logging, and the same input always gives the same output (or the same error).

Decisions the goal left open (each with its reason):
- Unit: the input is integer **cents**, not dollars. Reason: payment and balance data is normally stored in minor units, and floating-point dollars (`0.1 + 0.2`) give wrong cents.
- Currency: **USD only**, shown with a leading `$`. Reason: the company serves US subscribers (credit building is a US credit-bureau product); a currency parameter is an unasked option (QB-C1).
- Locale: fixed **en-US** layout: comma thousands separator, `.` decimal point, always exactly two decimal digits. Reason: one predictable format for every subscriber; it does not depend on the machine's locale or ICU data.
- Negative amounts (refunds, credits, overdue adjustments): formatted as `-$25.50` (ASCII hyphen-minus U+002D before the `$`). Reason: matches en-US convention and the default `Intl.NumberFormat("en-US", { style: "currency", currency: "USD" })` output, so it looks like every other US money figure. Accounting parentheses are out of scope.
- Negative zero: `-0` formats as `"$0.00"`, never `"-$0.00"`. Reason: a "minus zero dollars" balance would confuse a subscriber.
- Very large values: any safe integer (`Number.isSafeInteger`) is accepted, up to `9007199254740991` cents. Larger values throw because they can't be represented exactly.

Out of scope:
- Re-exporting `formatMoney` from `src/index.ts`. That barrel is the workflow checker's API; editing it would add a file outside T1's owned_files.
- Any options or extra parameters: other currencies, locales, rounding modes, compact forms (`$1.2K`), accounting parentheses, hiding cents, a `+` sign for positives.
- Parsing strings or accepting dollars. A string such as `"12.34"` is rejected, not parsed (see Interfaces).
- `BigInt` amounts.
- Any change to existing files: package.json, package-lock.json, tsconfig.json, eslint.config.js, `.claude/`, `src/index.ts` and every other file in `src/` and `test/`. No new dependencies.

## Interfaces
`src/format/money.ts` (new module and new folder, ESM, named export only, no default export, imports nothing):

```ts
export function formatMoney(cents: number): string
```

Behaviour, in this order:
1. If `typeof cents !== "number"`, throw `new TypeError("formatMoney: cents must be a number")`. This covers a missing argument (`undefined`), `null`, strings (including numeric strings like `"1234"`), `BigInt`, boolean, objects (including `Number` wrapper objects and objects like `{ amount: 1234, currency: "USD" }`) and arrays.
2. If `!Number.isSafeInteger(cents)`, throw `new RangeError("formatMoney: cents must be a safe integer")`. This covers `NaN`, `Infinity`, `-Infinity`, fractions such as `12.5`, and integers beyond `Number.MAX_SAFE_INTEGER` in either direction.
3. Otherwise build the string with integer arithmetic (no division into floating-point dollars, no `toFixed`, no `Intl`):
   - `negative = cents < 0` (so `-0` is not negative), `abs = Math.abs(cents)`.
   - `digits = String(abs).padStart(3, "0")`; whole dollars are `digits.slice(0, -2)`, cents are `digits.slice(-2)`.
   - Group the whole dollars in threes from the right with `,`.
   - Return `(negative ? "-" : "") + "$" + groupedDollars + "." + centsPart`.

Why the wrong-type and missing cases throw (not coerce): the dashboard gets amounts from an API or database, which is a boundary (QB-C7). Coercing `null` or `undefined` to `$0.00`, or `"12.34"` to some number, would show a subscriber a wrong figure without anyone noticing; a thrown error is noticed.

Extra arguments: `formatMoney(100, "EUR")` is a compile error under the TypeScript signature. At runtime extra arguments are ignored and not checked, because JS functions can't reject them without an unasked rest parameter; the result is the USD string for the first argument. This is not tested.

Error messages must be exactly the two strings above. They must never include the input value: a payment amount is subscriber financial data, and callers often log error messages (QB-C7).

Module conventions (from existing `src/` and `test/` files):
- Two-space indent, double quotes, semicolons.
- A one-line `//` header comment at the top of the module saying what it does.
- Tests use `import { test } from "node:test";` and `import assert from "node:assert/strict";`, and import the function with an explicit `.ts` extension: `import { formatMoney } from "../src/format/money.ts";`. This works because tsconfig.json sets `allowImportingTsExtensions` and `npm test` uses `--experimental-strip-types`.
- To pass wrong-type values in tests, cast through `unknown`: `formatMoney("1234" as unknown as number)`, `(formatMoney as unknown as () => string)()`. Do not use `any`: the typescript-eslint recommended config run by `npm run lint` reports `@typescript-eslint/no-explicit-any`.
- To check errors, pass a validation object to `assert.throws`, which compares `message` against the error's own message: `assert.throws(() => formatMoney(12.5), { name: "RangeError", message: "formatMoney: cents must be a safe integer" })`. (A bare RegExp as the second argument is tested against `String(err)`, which starts with `"RangeError: "`, so `/^formatMoney:/` would not match.)

## Data shapes
No new types. Input: one JS `number` that is a safe integer (cents). Output: a `string` matching `/^-?\$(0|[1-9]\d{0,2}(,\d{3})*)\.\d{2}$/`. Errors: built-in `TypeError` or `RangeError` with the exact messages in Interfaces.

| call | result |
|---|---|
| `formatMoney(0)` | `"$0.00"` |
| `formatMoney(-0)` | `"$0.00"` |
| `formatMoney(5)` | `"$0.05"` |
| `formatMoney(99)` | `"$0.99"` |
| `formatMoney(100)` | `"$1.00"` |
| `formatMoney(2550)` | `"$25.50"` |
| `formatMoney(99999)` | `"$999.99"` |
| `formatMoney(100000)` | `"$1,000.00"` |
| `formatMoney(123456)` | `"$1,234.56"` |
| `formatMoney(100000000)` | `"$1,000,000.00"` |
| `formatMoney(9007199254740991)` | `"$90,071,992,547,409.91"` |
| `formatMoney(-1)` | `"-$0.01"` |
| `formatMoney(-2550)` | `"-$25.50"` |
| `formatMoney(-123456)` | `"-$1,234.56"` |
| `formatMoney(-9007199254740991)` | `"-$90,071,992,547,409.91"` |
| `formatMoney(12.5)` | throws RangeError |
| `formatMoney(NaN)` / `formatMoney(Infinity)` / `formatMoney(-Infinity)` | throws RangeError |
| `formatMoney(9007199254740992)` | throws RangeError |
| `formatMoney()` / `formatMoney(undefined)` | throws TypeError |
| `formatMoney(null)` | throws TypeError |
| `formatMoney("1234")` / `formatMoney("12.34")` | throws TypeError |
| `formatMoney(1234n)` | throws TypeError |
| `formatMoney({ amount: 1234, currency: "USD" })` | throws TypeError |

## Acceptance criteria
- AC-1: `src/format/money.ts` has a named export `formatMoney(cents: number): string`, no default export, and no imports. Check: `npx tsc --noEmit` passes and `test/money.test.ts` imports `{ formatMoney }` from `"../src/format/money.ts"`; the reviewer reads the module to confirm no default export and no import.
- AC-2: Non-negative cents format as `$` + grouped dollars + `.` + two cent digits, for every non-negative row in the Data shapes table (0, 5, 99, 100, 2550, 99999, 100000, 123456, 100000000). Check: `npm test`, tests in `test/money.test.ts` named "formats whole and fractional dollars" and "groups thousands with commas".
- AC-3: Negative cents format with a leading `-` before the `$` (`-1` gives `"-$0.01"`, `-2550` gives `"-$25.50"`, `-123456` gives `"-$1,234.56"`), and `-0` gives `"$0.00"`. Check: `npm test`, tests "formats negative amounts with a leading minus" and "formats negative zero as $0.00" in `test/money.test.ts`.
- AC-4: The largest safe integers format exactly: `9007199254740991` gives `"$90,071,992,547,409.91"` and `-9007199254740991` gives `"-$90,071,992,547,409.91"`. Check: `npm test`, test "formats the largest safe integers exactly" in `test/money.test.ts`.
- AC-5: Numbers that are not safe integers (`12.5`, `0.1`, `NaN`, `Infinity`, `-Infinity`, `9007199254740992`, `-9007199254740992`) throw a `RangeError` with message exactly `"formatMoney: cents must be a safe integer"`. Check: `npm test`, test "throws RangeError for non-integer or unsafe numbers" in `test/money.test.ts`, using `assert.throws(fn, { name: "RangeError", message: "formatMoney: cents must be a safe integer" })` for each value.
- AC-6: A missing argument and non-number values (`undefined`, `null`, `"1234"`, `"12.34"`, `1234n`, `true`, `{ amount: 1234, currency: "USD" }`, `[1234]`) throw a `TypeError` with message exactly `"formatMoney: cents must be a number"`. Check: `npm test`, test "throws TypeError for missing or non-number input" in `test/money.test.ts`, using `assert.throws(fn, { name: "TypeError", message: "formatMoney: cents must be a number" })` for each value, with values cast through `unknown`.
- AC-7: The implementation uses integer string building, not floating-point division, `toFixed` or `Intl`, and error messages never contain the input value. Check: the reviewer reads `src/format/money.ts`; the exact messages are asserted by the AC-5 and AC-6 tests.
- AC-8: Lint, typecheck and the full test suite pass, and no file outside T1's owned_files changes. Check: `npm run lint`, `npx tsc --noEmit` and `npm test` (the commands in `.claude/hooks/verify-commands.sh`, run by `.claude/hooks/verify.sh`), and `git diff --name-only main...<branch>` lists only the two owned files (plus the handoff).

## Task split
### T1: Add formatMoney and its node:test tests
- owned_files: [src/format/money.ts, test/money.test.ts]
- depends_on: []
- covers: [AC-1, AC-2, AC-3, AC-4, AC-5, AC-6, AC-7, AC-8]

Notes for the implementer:
- Follow the order in Interfaces: type check, then safe-integer check, then integer formatting.
- Use the test names given in the acceptance criteria so the reviewer can map each criterion to a test.
- Compare strings with `assert.equal`; every expected value is in the Data shapes table.

## Risks
- Unit confusion is the biggest risk. If a caller passes dollars (`12.34`), it throws RangeError; but a caller passing whole dollars as an integer (`12` meaning $12) would silently show `$0.12`. The name `cents` in the signature and the module header are the only guard. If the lead wants dollars input instead, AC-2 to AC-6 change.
- USD-only and en-US layout are assumptions for a US credit-building product. If the dashboard must show other currencies or locales, that is a new spec, not an option on this function.
- `-0` and the negative format (`-$25.50` rather than `($25.50)` or `$-25.50`) are choices. A `cents < 0` check gives the `-0` rule for free; an implementation using `Math.sign` or `Object.is` could get it wrong, which the AC-3 test catches.
- Tests that pass wrong types need `as unknown as number` casts; `any` fails lint. `node --test` with the `test/**/*.test.ts` glob picks up `test/money.test.ts` with no config change, and `eslint .` and tsconfig's `include: ["src", "test"]` cover the new `src/format/` folder.
- Assumption: `formatMoney` stays out of `src/index.ts`. If the dashboard needs it exported from a barrel, that is another task.
