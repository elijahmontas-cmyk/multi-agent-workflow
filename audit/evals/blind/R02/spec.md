Status: READY
# Spec: pure credit utilization(accounts) function

## Goal
Add a pure function `utilization(accounts)` in `src/credit/utilization.ts`. It returns the total balance of all accounts divided by their total limit, as a percentage rounded to one decimal place (for example `25` or `33.3`). It throws a `RangeError` for an empty array, for any account with a negative balance, and for any account whose limit is not a positive number. Add `node:test` tests for it in `test/utilization.test.ts`.

This is the aggregate (overall) utilization: sum of balances over sum of limits. It is not the average of each account's own utilization.

"Pure" means: no side effects, no I/O, no logging, no module state, no change to the input, and the same input always gives the same output (or the same error).

Out of scope:
- Re-exporting `utilization` from `src/index.ts`. That barrel holds the workflow checker's API, and editing it would add a file outside T1's owned_files.
- Runtime type checks for non-array input, `null`/`undefined` entries, or missing properties. The TypeScript types are the contract, and such input has undefined behaviour and is not tested. (A non-number `balance` or `limit` such as a string happens to fail the `Number.isFinite` checks below and throw `RangeError`, but that is not a tested promise.)
- Overflow: totals that exceed `Number.MAX_VALUE` (inputs near `1e308`) have undefined behaviour and are not tested.
- Per-account utilization, formatting as a string (`"33.3%"`), score bands, or any other option.
- Changes to package.json, tsconfig.json, eslint.config.js, src/index.ts, or any other existing file. No new dependencies.

## Interfaces
`src/credit/utilization.ts` (new module in a new `src/credit/` directory, ESM, named exports only, no default export, no imports):

```ts
export interface CreditAccount {
  balance: number;
  limit: number;
}

export function utilization(accounts: readonly CreditAccount[]): number
```

Behaviour, in this order:
1. If `accounts.length === 0`, throw `new RangeError("utilization: accounts must not be empty")` (wording may differ, but the message must start with `"utilization: "`).
2. For each account, in array order, index `i`:
   a. If `!Number.isFinite(balance) || balance < 0`, throw a `RangeError` whose message starts with `"utilization: "` and contains `accounts[i].balance`, for example `"utilization: accounts[1].balance must be a finite number >= 0 (got -5)"`.
   b. If `!Number.isFinite(limit) || limit <= 0`, throw a `RangeError` whose message starts with `"utilization: "` and contains `accounts[i].limit`, for example `"utilization: accounts[0].limit must be a finite number > 0 (got 0)"`.
   The first invalid field found throws; later accounts are not looked at.
3. Sum balances and limits, each sum starting at `0` (so a total of `-0` balances is `+0`).
4. Return `Math.round((totalBalance * 1000) / totalLimit) / 10`.

Edge cases, decided (with reasons):
- NaN balance or limit: `RangeError`. A NaN result is meaningless for a subscriber's credit figure, and NaN fails `Number.isFinite`.
- `Infinity` / `-Infinity` balance: `RangeError`. `-Infinity` is negative; `+Infinity` would give an `Infinity` percentage, which is not a real utilization.
- `Infinity` limit: `RangeError`. The goal says "positive number", and `Infinity` is positive, but it would give `0` for any finite balance. The spec reads "positive number" as "positive finite number". See Risks.
- Limit `0` or `-0`: `RangeError` (not positive; `-0 <= 0` is true). This also rules out division by zero.
- Balance `0` and `-0`: valid. `-0 < 0` is false, so `-0` is accepted, and the result is `+0`.
- Balance above limit: valid. The result is above 100, for example `[{ balance: 150, limit: 100 }]` gives `150`. Over-limit accounts are real, and capping would hide them.
- Rounding: round half up (towards +Infinity) to one decimal, via `Math.round` on the per-mille value. Results are never negative, so half up equals half away from zero here. The formula multiplies the total balance by 1000 before dividing, rather than computing `ratio * 100` then rounding, so that with integer inputs one correctly rounded division gives the per-mille value and an exact half (such as `1000 / 16 = 62.5`) rounds up as expected. Results are plain numbers: `50`, not `"50.0"`.
- Non-integer limits and balances (for example `0.5`) are valid.
- The input array and its objects are only read, never written.

Module conventions (from existing `src/` and `test/` files):
- Two-space indent, double quotes, semicolons.
- A one-line `//` header comment at the top of the module saying what it does.
- Tests import with an explicit `.ts` extension: `import { utilization } from "../src/credit/utilization.ts";`. This works because `allowImportingTsExtensions` and `verbatimModuleSyntax` are set in tsconfig.json, and `npm test` uses `--experimental-strip-types`. If the test imports the `CreditAccount` type, it must use `import type` (required by `verbatimModuleSyntax`).
- Tests use `import { test } from "node:test";` and `import assert from "node:assert/strict";`.

## Data shapes
- Input: `readonly CreditAccount[]`, where `CreditAccount` is `{ balance: number; limit: number }`. Balances and limits are in the same currency unit (the function does not care which).
- Output: a `number` in `[0, Infinity)` with at most one decimal place, by the formula in Interfaces step 4.
- Error: a built-in `RangeError` (`err instanceof RangeError` is true) whose `message` starts with `"utilization: "`. For per-account errors the message also contains `accounts[<index>].balance` or `accounts[<index>].limit`.

Example values:

| call | result |
|---|---|
| `utilization([{ balance: 250, limit: 1000 }])` | `25` |
| `utilization([{ balance: 100, limit: 1000 }, { balance: 900, limit: 3000 }])` | `25` (not `20`, the average of 10 and 30) |
| `utilization([{ balance: 50, limit: 100 }])` | `50` |
| `utilization([{ balance: 1, limit: 3 }])` | `33.3` |
| `utilization([{ balance: 2, limit: 3 }])` | `66.7` |
| `utilization([{ balance: 1, limit: 8 }])` | `12.5` |
| `utilization([{ balance: 1, limit: 16 }])` | `6.3` (1000/16 = 62.5, rounds up) |
| `utilization([{ balance: 3, limit: 16 }])` | `18.8` (3000/16 = 187.5, rounds up) |
| `utilization([{ balance: 150, limit: 100 }])` | `150` |
| `utilization([{ balance: 0, limit: 500 }])` | `0` |
| `utilization([{ balance: -0, limit: 500 }])` | `0` (`+0`) |
| `utilization([])` | throws RangeError |
| `utilization([{ balance: -5, limit: 100 }, { balance: 50, limit: 100 }])` | throws RangeError (`accounts[0].balance`) |
| `utilization([{ balance: 10, limit: 100 }, { balance: NaN, limit: 100 }])` | throws RangeError (`accounts[1].balance`) |
| `utilization([{ balance: Infinity, limit: 100 }])` | throws RangeError |
| `utilization([{ balance: 10, limit: 0 }])` | throws RangeError (`accounts[0].limit`) |
| `utilization([{ balance: 10, limit: -100 }])` | throws RangeError |
| `utilization([{ balance: 10, limit: NaN }])` | throws RangeError |
| `utilization([{ balance: 10, limit: Infinity }])` | throws RangeError |

## Acceptance criteria
- AC-1: `src/credit/utilization.ts` has named exports `utilization(accounts: readonly CreditAccount[]): number` and `interface CreditAccount { balance: number; limit: number }`, no default export, and no `import` statements. Check: `npx tsc --noEmit` passes, and `test/utilization.test.ts` imports `{ utilization }` from `"../src/credit/utilization.ts"`. The reviewer reads the module to confirm there is no default export, no import, no `console` call and no module-level mutable state.
- AC-2: The result is total balance over total limit times 100, not the average of per-account ratios. Check: `npm test`, test "returns total balance over total limit as a percentage" in `test/utilization.test.ts`, asserting `25` for `[{250,1000}]`, `25` for `[{100,1000},{900,3000}]` and `50` for `[{50,100}]` (balance, limit pairs) with `assert.equal`.
- AC-3: The result is rounded to one decimal place, half up. Check: `npm test`, test "rounds to one decimal place, halves up" in `test/utilization.test.ts`, asserting `33.3` for `(1,3)`, `66.7` for `(2,3)`, `12.5` for `(1,8)`, `6.3` for `(1,16)` and `18.8` for `(3,16)` with `assert.equal`.
- AC-4: A total balance above the total limit gives a result above 100, with no cap. Check: `npm test`, test "allows utilization above 100" in `test/utilization.test.ts`, asserting `150` for `[{150,100}]`.
- AC-5: A zero balance gives `0`, and a `-0` balance is accepted and gives `+0`. Check: `npm test`, test "zero balance gives 0" in `test/utilization.test.ts`, asserting `assert.equal(utilization([{ balance: 0, limit: 500 }]), 0)` and `assert.ok(Object.is(utilization([{ balance: -0, limit: 500 }]), 0))`.
- AC-6: An empty array throws a `RangeError` whose message starts with `"utilization: "`. Check: `npm test`, test "throws RangeError for an empty array" in `test/utilization.test.ts`.
- AC-7: Any account with a negative balance throws a `RangeError`, even when the total balance would be non-negative. Check: `npm test`, test "throws RangeError for a negative balance" in `test/utilization.test.ts`, covering `[{-5,100},{50,100}]` and `[{10,100},{-0.01,100}]`.
- AC-8: A balance that is NaN, `Infinity` or `-Infinity` throws a `RangeError`. Check: `npm test`, test "throws RangeError for a NaN or infinite balance" in `test/utilization.test.ts`, covering all three values.
- AC-9: A limit that is `0`, `-0`, negative, NaN, `Infinity` or `-Infinity` throws a `RangeError`. Check: `npm test`, test "throws RangeError for a limit that is not a positive finite number" in `test/utilization.test.ts`, covering all six values with a valid balance of `10`.
- AC-10: Every `RangeError` message starts with `"utilization: "`, and per-account errors name the failing field by index. Check: `npm test`, test "error messages name the failing account" in `test/utilization.test.ts`, asserting that `[{10,100},{NaN,100}]` throws with a message containing `accounts[1].balance`, and `[{10,100},{10,0}]` throws with a message containing `accounts[1].limit`.
- AC-11: The input is not changed. Check: `npm test`, test "does not mutate its input" in `test/utilization.test.ts`, which passes an array built with `Object.freeze` (the array and each account object frozen), confirms the call returns the expected value without throwing, and confirms with `assert.deepEqual` that the input equals a separate copy made before the call.
- AC-12: Lint, typecheck and the full test suite all pass. Check: `npm run lint`, `npx tsc --noEmit` and `npm test`, the commands in `.claude/hooks/verify-commands.sh`.

How tests must check errors (works if followed literally): use a validation function, which must return `true`:

```ts
assert.throws(
  () => utilization([]),
  (err: unknown) => err instanceof RangeError && err.message.startsWith("utilization: "),
);
```

For AC-10, add `&& err.message.includes("accounts[1].balance")` (or `.limit`). Do not pass a RegExp like `/^utilization: /`: `assert.throws` tests a RegExp against `String(err)`, which starts with `"RangeError: "`, so that regex never matches. If a RegExp is wanted, it must be `/^RangeError: utilization: /`.

## Task split
### T1: Add utilization function and node:test tests
- owned_files: [src/credit/utilization.ts, test/utilization.test.ts]
- depends_on: []
- covers: [AC-1, AC-2, AC-3, AC-4, AC-5, AC-6, AC-7, AC-8, AC-9, AC-10, AC-11, AC-12]

Notes for the implementer:
- Follow the order in Interfaces: empty check, then per-account balance then limit checks in array order, then sums starting at `0`, then the exact rounding formula `Math.round((totalBalance * 1000) / totalLimit) / 10`.
- Use `Number.isFinite`, not the global `isFinite` (which coerces strings).
- Use the test names given in the acceptance criteria, so the reviewer can map each criterion to a test.
- Do not log anything: these figures are a subscriber's credit data (QB-C7).

## Risks
- "Positive number" for the limit is read as "positive finite number", so `Infinity` throws. The goal does not say this outright. If the lead wants `Infinity` accepted, AC-9 and Interfaces step 2b change.
- Rounding method is a decision, not given by the goal: half up, applied to `totalBalance * 1000 / totalLimit`. With integer inputs (for example amounts in whole cents) the table's results are exact. With non-integer inputs (for example `0.1 + 0.2`), floating-point error can push a value that is exactly a half in decimal just under or over, so the result can differ from a decimal calculator at exact halves. A `Math.round(ratio * 100 * 10) / 10` or `toFixed(1)` implementation may differ at halves; the reviewer should check the exact formula is used.
- Error message wording is only partly fixed (prefix `"utilization: "` plus the `accounts[i].field` name). Tests must check those parts only, using the validation-function form shown under Acceptance criteria.
- Assumption: `utilization` stays out of `src/index.ts`. Exporting it there needs another task or index.ts added to T1's owned_files.
- `src/credit/` is a new directory. `tsconfig.json` includes `src` and `test` (subdirectories too), `eslint.config.js` lints the whole repo (`eslint .`, ignoring only `node_modules/` and `.claude/worktrees/`), and `npm test` runs `test/**/*.test.ts`, so the new files are picked up with no config change.
- Overflow of the totals (inputs near `Number.MAX_VALUE`) is out of scope and untested; with such input the result may be `Infinity` or `NaN` rather than an error.
