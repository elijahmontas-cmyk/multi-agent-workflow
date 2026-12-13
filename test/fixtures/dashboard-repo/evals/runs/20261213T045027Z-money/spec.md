Status: DRAFT
# Spec: formatMoney for the subscriber dashboard

## Goal
Add a pure function `formatMoney` in `src/format/money.ts` that turns an amount of money into the display string the subscriber dashboard shows, with `node:test` tests in `test/money.test.ts`.

The goal names only the function, the files and the use. It does not say what the input is (cents or dollars), which currency or locale to use, how negatives look, or what happens with bad input. Each of these is decided below as a PROPOSAL, with the reason, and listed under Risks as an open question. This spec stays `Status: DRAFT` until the lead confirms or changes them, because a wrong guess on the input unit shows a subscriber an amount 100 times too big or too small (QUALITY_BAR.md: a wrong result can harm a real person).

"Pure" means: no side effects, no I/O, no module state, no logging, and the result does not depend on the machine's locale or time zone.

Out of scope:
- Re-exporting `formatMoney` from `src/index.ts`. That barrel is the workflow checker's API.
- Any currency other than USD, any locale other than US English, and options (currency symbol, no-cents mode, accounting parentheses).
- Parsing money strings back into numbers.
- Dashboard UI code: the goal asks for the function only.
- Changes to package.json, tsconfig.json, eslint.config.js, or any existing file in `src/`, `test/`, `.claude/` or `orchestration/` (other than this spec). No new dependency.

## Interfaces
`src/format/money.ts` (new module and new directory, ESM, named export only, no default export, imports nothing):

```ts
export function formatMoney(cents: number): string
```

Proposed behaviour, in this order:
1. If `typeof cents !== "number"`, throw `new TypeError("formatMoney: cents must be a number")`. Reason: amounts come from API or JSON data at runtime, where a string such as `"1999"` or `null` can arrive despite the TypeScript type; QB-C7 asks for input checks at the boundary, and silently printing `"$NaN"` or `"$19.99"` from a string would hide a data bug.
2. If `!Number.isSafeInteger(cents)`, throw `new RangeError(...)` whose message starts with `"formatMoney: "` and includes the value, for example `"formatMoney: cents must be a safe integer, got 12.5"`. This rejects `NaN`, `Infinity`, `-Infinity`, fractions such as `12.5`, and integers beyond `Number.MAX_SAFE_INTEGER` in absolute value. Reason: a fractional cent amount means the caller did dollar arithmetic upstream, and rounding it here would hide that; unsafe integers can't be represented exactly.
3. Otherwise build the string with exact integer arithmetic: `abs = Math.abs(cents)`, `rem = abs % 100`, `dollars = (abs - rem) / 100`. Output is `sign + "$" + groupedDollars + "." + twoDigitRem`, where:
   - `sign` is `"-"` when `cents < 0`, else `""`. `-0` is not `< 0`, so it formats as `"$0.00"`.
   - `groupedDollars` is `dollars` in base 10 with a `,` every three digits from the right, and no leading zeros (zero dollars is `"0"`).
   - `twoDigitRem` is `String(rem).padStart(2, "0")`.

Implementation notes (binding):
- Do not use `Intl.NumberFormat` or `toLocaleString`. Reason: their output depends on the ICU data Node was built with, and `Intl` keeps the sign of `-0`. A fixed string build keeps the output identical on every machine.
- Do not compute `cents / 100` and format the resulting float: at large values it loses the last cent (`9007199254740991 / 100` is not exactly `90071992547409.91`). `(abs - rem) / 100` is exact because `abs - rem` is a multiple of 100 and a safe integer.

Module conventions (from existing `src/` and `test/` files such as `src/paths.ts` and `test/paths.test.ts`):
- Two-space indent, double quotes, semicolons.
- A one-line `//` header comment at the top of the module saying what it does.
- Tests import with an explicit `.ts` extension: `import { formatMoney } from "../src/format/money.ts";` (`allowImportingTsExtensions` and `verbatimModuleSyntax` are set in tsconfig.json; `npm test` runs `node --experimental-strip-types --test "test/**/*.test.ts"`).
- Tests use `import { test } from "node:test";` and `import assert from "node:assert/strict";`.
- tsconfig.json `include` is `["src", "test"]`, so `src/format/` is typechecked with no config change. `eslint .` lints it too.

## Data shapes
- Input: one JS `number`, an integer count of US cents, `-Number.MAX_SAFE_INTEGER` to `Number.MAX_SAFE_INTEGER`.
- Output: a `string` matching `/^-?\$(0|[1-9]\d{0,2}(,\d{3})*)\.\d{2}$/`.
- Errors: built-in `TypeError` (wrong type) or `RangeError` (number that isn't a safe integer). Both messages start with `"formatMoney: "`.
- Extra arguments: TypeScript rejects them at compile time; at runtime they are ignored. Reason: the function takes one value, and there are no named fields to accept or reject.

Example values:

| call | result |
|---|---|
| `formatMoney(0)` | `"$0.00"` |
| `formatMoney(-0)` | `"$0.00"` |
| `formatMoney(5)` | `"$0.05"` |
| `formatMoney(99)` | `"$0.99"` |
| `formatMoney(100)` | `"$1.00"` |
| `formatMoney(1999)` | `"$19.99"` |
| `formatMoney(100000)` | `"$1,000.00"` |
| `formatMoney(123456789)` | `"$1,234,567.89"` |
| `formatMoney(-1999)` | `"-$19.99"` |
| `formatMoney(-5)` | `"-$0.05"` |
| `formatMoney(9007199254740991)` | `"$90,071,992,547,409.91"` |
| `formatMoney(-9007199254740991)` | `"-$90,071,992,547,409.91"` |
| `formatMoney(12.5)` | throws RangeError |
| `formatMoney(NaN)` | throws RangeError |
| `formatMoney(Infinity)` | throws RangeError |
| `formatMoney(9007199254740992)` | throws RangeError |
| `formatMoney("1999" as unknown as number)` | throws TypeError |
| `formatMoney(null as unknown as number)` | throws TypeError |

## Acceptance criteria
- AC-1: `src/format/money.ts` has a named export `formatMoney(cents: number): string`, no default export, and no imports. Check: `npx tsc --noEmit` passes and `test/money.test.ts` imports `{ formatMoney }` from `"../src/format/money.ts"`; the reviewer reads the module to confirm no default export, no import, no `Intl`/`toLocaleString`, and no logging.
- AC-2: Amounts format as `$D.CC` with two cent digits. Check: `npm test`, test "formats cents as dollars with two decimals" in `test/money.test.ts`, covering `0`, `5`, `99`, `100`, `1999`.
- AC-3: Dollars are grouped with commas every three digits, exactly up to `Number.MAX_SAFE_INTEGER`. Check: `npm test`, test "groups thousands with commas" in `test/money.test.ts`, covering `100000`, `123456789` and `9007199254740991` (`"$90,071,992,547,409.91"`).
- AC-4: Negative amounts get a leading `-` before the `$`, and `-0` formats as `"$0.00"`. Check: `npm test`, test "formats negatives with a leading minus" in `test/money.test.ts`, covering `-1999`, `-5`, `-9007199254740991` and `-0`.
- AC-5: A number that isn't a safe integer throws `RangeError` with a message starting `"formatMoney: "`. Check: `npm test`, test "throws RangeError for non-integer or unsafe cents" in `test/money.test.ts`, covering `12.5`, `NaN`, `Infinity`, `-Infinity` and `9007199254740992`, written as `assert.throws(() => formatMoney(x), (err: unknown) => err instanceof RangeError && err.message.startsWith("formatMoney: "))`. (A RegExp second argument is tested against `String(err)`, which starts `"RangeError: "`; if a RegExp is used it must be `/^RangeError: formatMoney: /`.)
- AC-6: A non-number throws `TypeError` with a message starting `"formatMoney: "`. Check: `npm test`, test "throws TypeError for non-number input" in `test/money.test.ts`, covering `"1999"`, `null` and `undefined` (cast with `as unknown as number`), using the same validation-function form as AC-5 with `TypeError`.
- AC-7: Lint, typecheck and the full test suite pass. Check: `npm run lint`, `npx tsc --noEmit` and `npm test`, the commands in `.claude/hooks/verify-commands.sh`.

## Task split
### T1: Add formatMoney and its node:test tests
- owned_files: [src/format/money.ts, test/money.test.ts]
- depends_on: []
- covers: [AC-1, AC-2, AC-3, AC-4, AC-5, AC-6, AC-7]

Notes for the implementer:
- Follow the order in Interfaces: type check, then safe-integer check, then the integer string build.
- Use the test names given in the acceptance criteria so the reviewer can map each criterion to a test.

## Risks
Open questions for the lead (the spec stays DRAFT until these are answered):
- Q1, input unit: the proposal takes integer cents. If the dashboard's data holds dollars as a float (`19.99`), every amount would be off by 100x. Which does the data source use?
- Q2, currency and locale: the proposal is USD and US English only (`$1,234.56`), with no currency parameter. Is that right for every subscriber?
- Q3, negatives: the proposal is `-$19.99`. Accounting style `($19.99)` or `$-19.99` are alternatives. Which does the dashboard want?
- Q4, bad input: the proposal throws (`TypeError` / `RangeError`). The alternative is to return a placeholder such as `"—"` so one bad row can't break the dashboard page. Should the function throw, or should the dashboard never see an error from it?
- Q5, fractional cents: the proposal rejects them. Should they instead be rounded (and if so, half-up or banker's rounding)?

Other risks and assumptions:
- `Intl.NumberFormat` is the natural implementation and is forbidden here (see Interfaces). The reviewer should check for it.
- Float division (`cents / 100`) passes small-value tests but fails AC-3's `9007199254740991` case; that case is there on purpose.
- Assumption: `src/format/` is a new directory with only this file; nothing else in the repo imports it yet.
- `eslint.config.js` lints the whole repo (`eslint .`, ignores only `node_modules/` and `.claude/worktrees/`), so the new files are picked up with no config change.
