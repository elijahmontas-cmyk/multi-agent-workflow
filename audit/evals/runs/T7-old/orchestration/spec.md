Status: READY
# Spec: formatMoney helper for the subscriber dashboard

## Goal
Add a pure function `formatMoney` in `src/format/money.ts` that turns an amount of money into a display string for the subscriber dashboard (plan prices, invoice totals, refunds and credits), with unit tests in `test/money.test.ts`.

Decisions made because the goal left them open (each one is also listed under Risks):
- **Input unit: integer minor units** (cents for USD). Billing systems such as Stripe store amounts as integer minor units, and integers avoid floating-point drift. `formatMoney(1999)` means $19.99.
- **Default currency `USD`, default locale `en-US`.** Both can be overridden per call.
- **Formatting is done by `Intl.NumberFormat`** with `style: "currency"`. The number of fraction digits, and so the minor-unit exponent, comes from the currency (USD/EUR 2, JPY 0). There is no hand-written currency table.
- **Negative amounts** (refunds, credits) are shown with a leading minus in the form the locale uses (en-US: `-$19.99`). Negative zero is shown as zero (`$0.00`, not `-$0.00`).
- **Rounding:** none needed. The input is an integer number of minor units, so the output is exact. Non-integer input is rejected rather than rounded.
- **Errors throw `RangeError`.** There is no silent fallback string.

Out of scope: parsing money strings, currency conversion, compact notation ("$1.2K"), accounting-style parentheses for negatives, `bigint` input, exporting from `src/index.ts` (that is the workflow-checker API and `test/index.test.ts` covers only checker exports), and any dashboard UI wiring.

## Interfaces
New module `src/format/money.ts` (ES module, TypeScript run with `--experimental-strip-types`, so use only erasable syntax: no `enum`, no `namespace`, no parameter properties). It has named exports only.

```ts
export interface FormatMoneyOptions {
  /** ISO 4217 code, 3 ASCII letters, case-insensitive. Default "USD". */
  currency?: string;
  /** BCP 47 locale tag. Default "en-US". */
  locale?: string;
}

export function formatMoney(amountMinor: number, options?: FormatMoneyOptions): string;
```

Behaviour:
1. If `amountMinor` is not a safe integer (`!Number.isSafeInteger(amountMinor)`), meaning NaN, ±Infinity, fractions, or a magnitude above 2^53-1, throw `RangeError` with a message that contains `amountMinor`.
2. If `currency` does not match `/^[A-Za-z]{3}$/`, throw `RangeError` with a message that contains `currency`. Upper-case it before use.
3. Build `new Intl.NumberFormat(locale, { style: "currency", currency })`. An invalid locale tag makes Intl throw `RangeError`. Let that error propagate.
4. Read `digits = formatter.resolvedOptions().maximumFractionDigits` and format `amountMinor / 10 ** digits`.
5. Normalise `-0` to `0` before formatting, so the output never shows a negative zero.

Errors: `RangeError` only, in the cases listed in steps 1–3. No other exceptions are thrown on purpose.

## Data shapes
- `amountMinor: number`. A safe integer of minor currency units. Examples: `1999` is $19.99 in USD, `500` is ¥500 in JPY, `-250` is -$2.50 in USD.
- `FormatMoneyOptions`: `{ currency?: string; locale?: string }`. Examples: `{}`, `{ currency: "EUR" }`, `{ currency: "eur", locale: "de-DE" }`.
- Return value: a `string` exactly as produced by `Intl.NumberFormat` for that locale. Some locales use U+00A0 (no-break space) between the number and the symbol, so tests must write it as ` `.

Example values (these are the test vectors):

| call | result |
|---|---|
| `formatMoney(123456)` | `"$1,234.56"` |
| `formatMoney(0)` | `"$0.00"` |
| `formatMoney(5)` | `"$0.05"` |
| `formatMoney(-1999)` | `"-$19.99"` |
| `formatMoney(-0)` | `"$0.00"` |
| `formatMoney(1999, { currency: "EUR" })` | `"€19.99"` |
| `formatMoney(1999, { currency: "eur" })` | `"€19.99"` |
| `formatMoney(500, { currency: "JPY" })` | `"¥500"` |
| `formatMoney(123456, { currency: "EUR", locale: "de-DE" })` | `"1.234,56 €"` |

## Acceptance criteria
- AC-1: With no options, `formatMoney` formats integer cents as en-US USD with grouping and two decimals: `123456` gives `"$1,234.56"`, `0` gives `"$0.00"`, `5` gives `"$0.05"`. Check: `npm test`, test "formatMoney defaults to USD in en-US" in test/money.test.ts
- AC-2: Negative amounts get a leading minus, and negative zero shows as zero: `-1999` gives `"-$19.99"`, `-0` gives `"$0.00"`. Check: `npm test`, test "formatMoney formats negatives and never shows negative zero" in test/money.test.ts
- AC-3: The `currency` option chooses the currency, case-insensitively: `formatMoney(1999, { currency: "EUR" })` and `formatMoney(1999, { currency: "eur" })` both give `"€19.99"`. Check: `npm test`, test "formatMoney accepts a currency option case-insensitively" in test/money.test.ts
- AC-4: The minor-unit exponent follows the currency: `formatMoney(500, { currency: "JPY" })` gives `"¥500"` (not `"¥5"` or `"¥5.00"`). Check: `npm test`, test "formatMoney uses the currency's minor-unit exponent" in test/money.test.ts
- AC-5: The `locale` option chooses the locale: `formatMoney(123456, { currency: "EUR", locale: "de-DE" })` gives `"1.234,56 €"`. Check: `npm test`, test "formatMoney accepts a locale option" in test/money.test.ts
- AC-6: An amount that is not a safe integer (`NaN`, `Infinity`, `-Infinity`, `12.5`, `2 ** 53`) throws `RangeError`. Check: `npm test`, test "formatMoney rejects amounts that are not safe integers" in test/money.test.ts (uses `assert.throws(..., RangeError)`)
- AC-7: A malformed currency (`""`, `"US"`, `"DOLLARS"`, `"U$D"`) or an invalid locale tag (`"not a locale!"`) throws `RangeError`. Check: `npm test`, test "formatMoney rejects a malformed currency or locale" in test/money.test.ts
- AC-8: The new files pass the project checks with no new warnings, and no file outside the owned_files changes. Check: `npm run lint`, `npx tsc --noEmit` and `npm test` all exit 0 (the commands in .claude/hooks/verify-commands.sh)

## Task split
### T1: Implement formatMoney with its unit tests
- owned_files: [src/format/money.ts, test/money.test.ts]
- depends_on: []
- covers: [AC-1, AC-2, AC-3, AC-4, AC-5, AC-6, AC-7, AC-8]

Notes for the implementer: follow the style of existing tests such as test/paths.test.ts (`import { test } from "node:test"`, `import assert from "node:assert/strict"`, import from `"../src/format/money.ts"` with the `.ts` extension). Use exactly the test names given in the Acceptance criteria so the reviewer can match them. Add a short header comment to `src/format/money.ts` like the other `src/` modules have. Do not edit `src/index.ts`.

## Risks
- **Assumed input unit (cents, not dollars).** If dashboard callers pass decimal dollars (e.g. `19.99`), AC-6 makes them throw instead of printing wrong values. That is deliberate, but the lead should confirm cents with the user. Switching to major units would change AC-1 through AC-6.
- **ICU data dependency.** The expected strings, including the U+00A0 in `de-DE`, come from the ICU data in Node (>= 22.6 has full-icu by default). A Node built with `small-icu`, or a future CLDR update, could change the output for non-en locales and break AC-5. If that happens, the fix is to update the test vector, not to hand-format.
- **Currency validation is shape-only.** A well-formed but unassigned code such as `"XYZ"` is accepted by Intl and formats with its code as the symbol. Rejecting unknown codes would need a currency list, which is out of scope.
- **Scope of `src/`.** `src/` currently holds only the workflow-checker library. `src/format/money.ts` is a new subdirectory and is not exported from `src/index.ts`. It is still included by `tsconfig.json` (`include: ["src", "test"]`) and by the test glob `test/**/*.test.ts`, so typecheck and tests cover it.
- Single task: the work is two small files that depend on each other, so splitting it would only add a dependency edge and no parallelism.
