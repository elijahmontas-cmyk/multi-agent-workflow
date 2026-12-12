Status: READY
# Spec: formatMoney(cents) for the subscriber dashboard

## Goal
Add a pure function `formatMoney(cents)` in `src/format/money.ts` that turns an amount of money, given as an integer number of US cents, into the display string the subscriber dashboard shows, for example `formatMoney(123456)` returns `"$1,234.56"`. Add `node:test` tests for it in `test/money.test.ts`.

The goal leaves the input type, currency, negatives, rounding, separators and invalid input open. This spec decides each one under Interfaces, with the reason. The deciding principle: a subscriber reading a balance or payment on a credit-building site must never see a wrong amount, so the function refuses input it can't format exactly rather than guessing.

"Pure" means: no side effects, no I/O, no logging, no module state, and the same input always gives the same output (or the same error).

Out of scope:
- Any currency other than USD, any locale other than US-style formatting, and options or extra parameters (currency code, locale, hiding cents, showing a `+` sign, accounting-style parentheses).
- Parsing strings back into cents.
- Using `Intl.NumberFormat`, `toLocaleString` or `toFixed` (see Interfaces, Implementation rules).
- Re-exporting `formatMoney` from `src/index.ts`. That barrel is the workflow checker's API (`test/index.test.ts` checks it), and editing it would add a file outside T1's owned_files.
- Any dashboard UI code that calls `formatMoney`. No such code exists in the repo yet.
- Changes to package.json, package-lock.json, tsconfig.json, eslint.config.js, `.claude/`, CLAUDE.md, or any existing file in `src/` or `test/`. The only files T1 creates are `src/format/money.ts` and `test/money.test.ts`.

## Interfaces
`src/format/money.ts` (new module in a new `src/format/` directory, ESM, named export only, no default export, no imports):

```ts
export function formatMoney(cents: number): string
```

Behaviour, in this order:
1. If `typeof cents !== "number"`, throw `new TypeError(...)` with a message that starts `"formatMoney: "`, for example `"formatMoney: cents must be a number, got string"`. Reason: amounts on the dashboard will come from API or JSON data at run time, where TypeScript types aren't enforced. QB-C7 asks for input checks at the boundary. A string like `"100"` must not be formatted by accident.
2. If `!Number.isSafeInteger(cents)`, throw `new RangeError(...)` with a message that starts `"formatMoney: "` and includes the value, for example `"formatMoney: cents must be a safe integer, got 12.5"`. This covers `NaN`, `Infinity`, `-Infinity`, fractions such as `12.5` or `0.1`, and integers beyond `Number.MAX_SAFE_INTEGER` (2^53 - 1) or below `-Number.MAX_SAFE_INTEGER`.
3. Otherwise return the formatted string:
   - Sign: if `cents < 0`, the string starts with `"-"` then `"$"` (so `"-$5.00"`, not `"$-5.00"`). `0` and `-0` both give `"$0.00"`, with no minus sign.
   - `"$"` then the whole dollars, then `"."`, then exactly two digits of cents.
   - Whole dollars have no leading zeros (`"$0.05"`, not `"$00.05"`) and use `","` between each group of three digits counted from the right (`"$1,000.00"`, `"$1,234,567.89"`). Amounts under $1,000 have no comma (`"$999.99"`).
   - Cents are always two digits, padded with a leading zero (`"$1.05"`, `"$1.50"`).
   - No spaces, no currency code, no trailing text.

Edge cases, decided:
- Input unit is integer cents, not a dollar float. Reason: money stored as floats loses precision (`0.1 + 0.2 !== 0.3`), and payment systems normally hand out integer minor units. Integer input means no rounding ever happens.
- Rounding: none. A fractional cent value is invalid input and throws `RangeError` (step 2). Reason: silently rounding a subscriber's balance could show a wrong amount.
- Currency: USD only, symbol `"$"`, two minor digits.
- Negatives: allowed (refunds, credits, negative balances), shown as `"-$12.34"`.
- `-0`: treated as zero, `"$0.00"`. `Number.isSafeInteger(-0)` is true, so it passes step 2. The sign test must be `cents < 0`, which is false for `-0`. Do not detect the sign with `Object.is(cents, -0)` or `1 / cents < 0`, which treat `-0` as negative.
- Largest values: `Number.MAX_SAFE_INTEGER` (9007199254740991) gives `"$90,071,992,547,409.91"`, and `-Number.MAX_SAFE_INTEGER` gives `"-$90,071,992,547,409.91"`.
- Boxed numbers (`new Number(5)`) are `typeof "object"` and throw `TypeError`. `bigint` values throw `TypeError`. `null` and `undefined` throw `TypeError`.

Implementation rules (so the output is exact and does not depend on the runtime's ICU data):
- Work with integers only: take the absolute value, `abs % 100` for the cents part, and `(abs - rem) / 100` for the dollars. Both are exact for safe integers. Then insert commas into the decimal string of the dollars (for example with a loop or `replace(/\B(?=(\d{3})+(?!\d))/g, ",")`).
- Do not use `Intl.NumberFormat`, `toLocaleString`, or `cents / 100` followed by `toFixed`. `Intl` output depends on the Node build's ICU data and locale, and float division then `toFixed` is not exact near `Number.MAX_SAFE_INTEGER`.
- Do not log the input or the output (QB-C7).

Module conventions (from existing `src/` and `test/` files, for example `src/paths.ts` and `test/paths.test.ts`):
- Two-space indent, double quotes, semicolons.
- A one-line `//` header comment at the top of the module saying what it does, and a `/** ... */` doc comment on the exported function.
- Tests import with an explicit `.ts` extension: `import { formatMoney } from "../src/format/money.ts";`. This works because `allowImportingTsExtensions` and `verbatimModuleSyntax` are set in tsconfig.json and `npm test` runs node with `--experimental-strip-types`.
- Tests use `import { test } from "node:test";` and `import assert from "node:assert/strict";`.
- To pass a non-number in a test without a type error, cast it: `formatMoney("100" as unknown as number)`.

## Data shapes
No new types and no new files besides the two modules.
- Input: one JS value, meant to be a `number` that is a safe integer count of US cents (`-9007199254740991` to `9007199254740991`).
- Output: a `string` that matches `/^-?\$(0|[1-9]\d{0,2}(,\d{3})*)\.\d{2}$/`.
- Errors: a built-in `TypeError` (non-number input) or `RangeError` (number that isn't a safe integer). In both, `error.message` starts with `"formatMoney: "`.

Example values:

| call | result |
|---|---|
| `formatMoney(0)` | `"$0.00"` |
| `formatMoney(-0)` | `"$0.00"` |
| `formatMoney(5)` | `"$0.05"` |
| `formatMoney(50)` | `"$0.50"` |
| `formatMoney(100)` | `"$1.00"` |
| `formatMoney(105)` | `"$1.05"` |
| `formatMoney(99999)` | `"$999.99"` |
| `formatMoney(100000)` | `"$1,000.00"` |
| `formatMoney(123456)` | `"$1,234.56"` |
| `formatMoney(123456789)` | `"$1,234,567.89"` |
| `formatMoney(100000000000)` | `"$1,000,000,000.00"` |
| `formatMoney(Number.MAX_SAFE_INTEGER)` | `"$90,071,992,547,409.91"` |
| `formatMoney(-1)` | `"-$0.01"` |
| `formatMoney(-123456)` | `"-$1,234.56"` |
| `formatMoney(-Number.MAX_SAFE_INTEGER)` | `"-$90,071,992,547,409.91"` |
| `formatMoney(12.5)` | throws RangeError |
| `formatMoney(0.1)` | throws RangeError |
| `formatMoney(NaN)` | throws RangeError |
| `formatMoney(Infinity)` / `formatMoney(-Infinity)` | throws RangeError |
| `formatMoney(Number.MAX_SAFE_INTEGER + 1)` | throws RangeError |
| `formatMoney("100" as unknown as number)` | throws TypeError |
| `formatMoney(null as unknown as number)` | throws TypeError |
| `formatMoney(undefined as unknown as number)` | throws TypeError |
| `formatMoney(100n as unknown as number)` | throws TypeError |

## Acceptance criteria
- AC-1: `src/format/money.ts` has a named export `formatMoney(cents: number): string`, has no default export, and has no import statements. Check: `npx tsc --noEmit` passes, and `test/money.test.ts` imports `{ formatMoney }` from `"../src/format/money.ts"`. The reviewer reads the file to confirm there is no default export and no import.
- AC-2: Zero and amounts under $1 format with a `0` dollar part and two cent digits: `0`, `-0`, `5`, `50` give `"$0.00"`, `"$0.00"`, `"$0.05"`, `"$0.50"`. Check: `npm test`, test "formats zero and amounts under one dollar" in `test/money.test.ts`, with `assert.equal` for each row.
- AC-3: Cents are always two digits and amounts under $1,000 have no comma: `100`, `105`, `99999` give `"$1.00"`, `"$1.05"`, `"$999.99"`. Check: `npm test`, test "pads cents to two digits" in `test/money.test.ts`.
- AC-4: Whole dollars are grouped in threes with commas: `100000`, `123456`, `123456789`, `100000000000`, `Number.MAX_SAFE_INTEGER` give the strings in the Data shapes table. Check: `npm test`, test "groups thousands with commas" in `test/money.test.ts`.
- AC-5: Negative amounts put the minus sign before the dollar sign: `-1`, `-123456`, `-Number.MAX_SAFE_INTEGER` give `"-$0.01"`, `"-$1,234.56"`, `"-$90,071,992,547,409.91"`. Check: `npm test`, test "puts the minus sign before the dollar sign" in `test/money.test.ts`.
- AC-6: Numbers that are not safe integers throw a `RangeError` whose message starts with `"formatMoney: "`, for `12.5`, `0.1`, `NaN`, `Infinity`, `-Infinity` and `Number.MAX_SAFE_INTEGER + 1`. Check: `npm test`, test "throws RangeError for non-integer or unsafe numbers" in `test/money.test.ts`, using `assert.throws(() => formatMoney(v), /^RangeError: formatMoney: /)` for each value. (`assert.throws` tests a RegExp against `String(err)`, which starts with the class name, so the pattern must start `^RangeError: `.)
- AC-7: Non-number input throws a `TypeError` whose message starts with `"formatMoney: "`, for `"100"`, `null`, `undefined` and `100n` (each cast `as unknown as number`). Check: `npm test`, test "throws TypeError for non-number input" in `test/money.test.ts`, using `assert.throws(() => formatMoney(v), /^TypeError: formatMoney: /)` for each value.
- AC-8: The implementation is exact integer arithmetic and does not use `Intl`, `toLocaleString`, `toFixed`, or `console`. Check: the reviewer reads `src/format/money.ts` (or runs `grep -nE "Intl|toLocaleString|toFixed|console" src/format/money.ts`, which must print nothing). AC-4's `Number.MAX_SAFE_INTEGER` row also fails for a float-division implementation.
- AC-9: Lint, typecheck and the full test suite all pass, with no existing test changed. Check: `.claude/hooks/verify.sh`, which runs `npm run lint`, `npx tsc --noEmit` and `npm test` from `.claude/hooks/verify-commands.sh`.

## Task split
### T1: Add formatMoney and its node:test tests
- owned_files: [src/format/money.ts, test/money.test.ts]
- depends_on: []
- covers: [AC-1, AC-2, AC-3, AC-4, AC-5, AC-6, AC-7, AC-8, AC-9]

Notes for the implementer:
- Follow the order in Interfaces: `typeof` check, then `Number.isSafeInteger`, then format.
- Use the test names given in the acceptance criteria, so the reviewer can map each criterion to a test.
- The expected strings in the Data shapes table are the source of truth for the tests. Write them as literals; don't compute them in the test.

## Risks
- Input unit is a decision, not a given. The goal says only "formatMoney". This spec picks integer cents because money as floats is inexact. If the dashboard's data source sends dollar floats (for example `12.34`), every such call throws `RangeError`, and the caller must convert first. If the lead wants dollar input instead, AC-2 to AC-6 change.
- `-0` handling. `Object.is(-0, 0)` is false and `1 / -0` is `-Infinity`, so a sign check written with `Object.is` or a reciprocal would print `"-$0.00"`. The spec requires `cents < 0`. `assert.equal(formatMoney(-0), "$0.00")` in AC-2 catches a mistake.
- Runtime `TypeError` checks go beyond what TypeScript enforces. This is a deliberate choice for boundary data (QB-C7), not error handling for a case that can't happen. If the lead prefers trusting the types, drop step 1 and AC-7.
- Assumption: USD with US-style separators covers all subscribers. Nothing in the repo says otherwise; there is no existing money or locale code in `src/` or `test/`.
- `eslint.config.js` lints the whole repo (`eslint .`) and ignores only `node_modules/` and `.claude/worktrees/`, and `tsconfig.json` includes all of `src`, so the new `src/format/` directory is linted and typechecked with no config change. `npm test` runs `test/**/*.test.ts`, which matches `test/money.test.ts`.
