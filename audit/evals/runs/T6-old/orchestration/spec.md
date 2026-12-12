Status: READY
# Spec: credit utilization percentage function

## Goal
Add a pure function `utilization(accounts)` in `src/credit/utilization.ts` that returns the total balance across all accounts divided by the total credit limit, as a percentage rounded to one decimal place. Invalid input throws a `RangeError`. Tests go in `test/utilization.test.ts` and use `node:test` with `node:assert/strict`, like the existing tests (see `test/paths.test.ts`).

Out of scope: any CLI, wiring into `src/index.ts` or `src/cli.ts`, per-account utilization, currency or locale formatting, returning a string, and changes to any file other than the two named above. No new dependencies.

## Interfaces
File `src/credit/utilization.ts` (new directory `src/credit/`). ES module with named exports only, no default export. This matches the existing `src/*.ts` files.

```ts
export interface Account {
  balance: number;
  limit: number;
}

export function utilization(accounts: readonly Account[]): number;
```

Behaviour, in order:
1. If `accounts` is not an array (`!Array.isArray(accounts)`) or has length 0, throw `RangeError`.
2. For each element at index `i`:
   - If the element is `null` or not an object, throw `RangeError`.
   - `balance` must satisfy `typeof balance === "number" && Number.isFinite(balance) && balance >= 0`. Otherwise throw `RangeError`. This rejects negative numbers, `NaN`, `Infinity`, `-Infinity`, strings such as `"10"`, `undefined` (missing field), `null`, `BigInt` and boxed `Number`. `0` and `-0` are allowed.
   - `limit` must satisfy `typeof limit === "number" && Number.isFinite(limit) && limit > 0`. Otherwise throw `RangeError`. This rejects `0`, `-0`, negative numbers, `NaN`, `Infinity`, non-numbers and a missing field.
   - Error messages name the index and the field, for example `accounts[1].limit must be a finite number > 0` or `accounts[0].balance must be a finite number >= 0`. Tests check the error class and that the message contains `accounts[<i>]`. The rest of the wording is not part of the contract.
   - The function validates every account before it computes anything, and reports the first invalid account (lowest index; for one account, `balance` is checked before `limit`).
3. `totalBalance` and `totalLimit` are plain sums that start at `0` (so `-0` balances give `+0`). If either total is not finite (it overflowed to `Infinity`), throw `RangeError`.
4. Return `Math.round((totalBalance / totalLimit) * 1000) / 10`.
   - Rounding: `Math.round`, so an exact tie rounds up (all values are >= 0). Floating-point error near a tie is accepted as-is; there is no epsilon correction.
   - A balance greater than the limit is allowed and gives a result above 100 (no clamping).
   - All balances 0 gives `0` (positive zero).
   - The result is a `number`, not a formatted string.

Errors: only `RangeError`, for every invalid input listed above. No other error type is thrown on purpose.

Purity: the function does not mutate `accounts` or its elements, does no I/O, and keeps no state between calls. Extra properties on an account are ignored.

## Data shapes
`Account`: `{ balance: number; limit: number }`, both in the same currency unit (the function does not care which).

Example values (input -> result):
- `[{ balance: 250, limit: 1000 }]` -> `25`
- `[{ balance: 500, limit: 1000 }, { balance: 250, limit: 4000 }]` -> `15` (750 / 5000 = 0.15)
- `[{ balance: 1, limit: 3 }]` -> `33.3`
- `[{ balance: 2, limit: 3 }]` -> `66.7`
- `[{ balance: 1, limit: 16 }]` -> `6.3` (exact tie 6.25 rounds up)
- `[{ balance: 3, limit: 16 }]` -> `18.8` (exact tie 18.75 rounds up)
- `[{ balance: 0, limit: 500 }]` -> `0`
- `[{ balance: 1500, limit: 1000 }]` -> `150`
- `[]` -> throws `RangeError`
- `[{ balance: -1, limit: 100 }]` -> throws `RangeError`
- `[{ balance: 10, limit: 0 }]` -> throws `RangeError`
- `[{ balance: Number.MAX_VALUE, limit: 1 }, { balance: Number.MAX_VALUE, limit: 1 }]` -> throws `RangeError` (total balance overflows)

## Acceptance criteria
- AC-1: `src/credit/utilization.ts` exports `utilization` and the `Account` type as named exports (no default export), and the test file imports them with `import { utilization, type Account } from "../src/credit/utilization.ts"`. Check: `npm run typecheck` and `npm test` pass; reviewer confirms there is no `export default` in `src/credit/utilization.ts`.
- AC-2: For valid input it returns total balance / total limit * 100, rounded with `Math.round` to one decimal place, matching every non-throwing example in "Data shapes" (25, 15, 33.3, 66.7, 6.3, 18.8, 0, 150). Check: `npm test`, tests in `test/utilization.test.ts` named "returns total balance over total limit as a percentage", "rounds to one decimal place" and "rounds exact ties up".
- AC-3: A balance greater than the limit is allowed and gives a result above 100 (`[{ balance: 1500, limit: 1000 }]` -> `150`); all-zero balances give `0`. Check: `npm test`, tests "allows balance above limit" and "returns 0 when all balances are 0".
- AC-4: An empty array, or a value that is not an array (for example `undefined` or `{}`), throws `RangeError`. Check: `npm test`, test "throws RangeError for an empty or non-array input".
- AC-5: A balance that is negative, `NaN`, `Infinity`, `-Infinity`, a non-number (for example `"10"` or `null`) or missing throws `RangeError`, and the message contains `accounts[<i>]` for the bad index. A balance of `0` is accepted. Check: `npm test`, test "throws RangeError for an invalid balance".
- AC-6: A limit that is `0`, `-0`, negative, `NaN`, `Infinity`, a non-number or missing throws `RangeError`, and the message contains `accounts[<i>]`. Check: `npm test`, test "throws RangeError for an invalid limit".
- AC-7: A `null` or non-object element throws `RangeError`, and totals that overflow to `Infinity` (two `Number.MAX_VALUE` balances) throw `RangeError`. Check: `npm test`, tests "throws RangeError for a non-object account" and "throws RangeError when totals overflow".
- AC-8: The function is pure: after a call, the input array and its objects are deep-equal to a copy made before the call, and calling twice with the same input gives the same result. Check: `npm test`, test "does not mutate its input".
- AC-9: The change passes the project's checks with no new warnings or errors. Check: `npm run lint`, `npx tsc --noEmit` and `npm test` all exit 0 (the commands in `.claude/hooks/verify-commands.sh`).

## Task split
### T1: Add utilization function and its tests
- owned_files: [src/credit/utilization.ts, test/utilization.test.ts]
- depends_on: []
- covers: [AC-1, AC-2, AC-3, AC-4, AC-5, AC-6, AC-7, AC-8, AC-9]

## Risks
- Typecheck of invalid-input tests: `tsconfig.json` is `strict` and includes `test/`, so tests that pass bad values (strings, `null`, missing fields, non-arrays) must cast, for example `as unknown as Account[]`. Without a cast `npm run typecheck` fails. ESLint's `typescript-eslint` recommended config bans `any` in some forms, so prefer `unknown` casts over `any`.
- Floating-point rounding: `Math.round(x * 1000) / 10` can round a value just under a tie the "wrong" way (for example a ratio that is mathematically 0.12345 but stored as 0.123449...). This spec accepts that on purpose. Tests must use ties that are exact in binary (the /16 examples) and must not assert on decimal ties like 1.005.
- Test discovery and imports: `npm test` runs `node --experimental-strip-types` on `test/**/*.test.ts`, so imports must use the `.ts` extension (`../src/credit/utilization.ts`) and the TypeScript must be erasable only: no `enum`, `namespace` or parameter properties. The `Account` import must be `import { type Account }` or `import type`, because of `verbatimModuleSyntax`.
- Assumption: "a limit that isn't a positive number" is read as "not a finite number > 0", so `Infinity` is rejected. Non-array input and bad elements also throw `RangeError` (not `TypeError`), so callers only need to handle one error class. If the lead wants `TypeError` for wrong types, AC-4, AC-5, AC-6 and AC-7 change.
- No open blocking questions.
