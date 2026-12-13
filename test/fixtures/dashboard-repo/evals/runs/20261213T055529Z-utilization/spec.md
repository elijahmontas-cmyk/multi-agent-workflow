Status: READY
# Spec: pure utilization(accounts) credit percentage function

## Goal
Add a pure function `utilization(accounts)` in `src/credit/utilization.ts`, with `node:test` tests in `test/utilization.test.ts`. `accounts` is an array of `{ balance: number, limit: number }`. The function returns the total balance divided by the total limit, as a percentage rounded to one decimal place. It throws a `RangeError` for an empty array, a negative balance, or a limit that isn't a positive number. All of this is one task, T1.

"Pure" means no side effects, no I/O, no logging, no module state, no change to the argument, and the same input always gives the same output or the same error.

Utilization is the aggregate ratio, not the mean of per-account ratios: `[{ balance: 0, limit: 100 }, { balance: 100, limit: 900 }]` gives `10`, not `5.6`.

Out of scope:
- Re-exporting `utilization` from `src/index.ts`. That barrel is the workflow checker's API, and editing it would put a file outside T1's owned_files.
- Per-account utilization, string formatting (such as `"33.3%"`), options, or any rounding mode other than the one below.
- Guarding against totals that overflow to `Infinity` (see Risks).
- Changes to any existing file: `package.json`, `tsconfig.json`, `eslint.config.js`, `src/**` other than the new module, `test/**` other than the new test file, `.claude/**` and `orchestration/**`. The only files T1 creates are `src/credit/utilization.ts` and `test/utilization.test.ts`. The `src/credit/` directory is new; `tsconfig.json` includes `src` and `test`, and the `npm test` glob `test/**/*.test.ts` picks up the new test, so no config change is needed.

## Interfaces
`src/credit/utilization.ts` (new module, ESM, named exports only, no default export, imports nothing):

```ts
export interface Account {
  balance: number;
  limit: number;
}

export function utilization(accounts: readonly Account[]): number
```

Behaviour, in this order. The first rule that fails throws, so for several bad accounts the lowest index is reported:
1. If `!Array.isArray(accounts)`, throw `RangeError("utilization: accounts must be an array")`.
2. If `accounts.length === 0`, throw `RangeError("utilization: accounts must not be empty")`.
3. For each index `i` from 0 upward:
   a. If the element is not a non-null object (`typeof a !== "object" || a === null`), throw `RangeError("utilization: accounts[i] must be an object")` with the real index in place of `i`. Holes in a sparse array read as `undefined` and hit this rule.
   b. If `balance` is not a number, or not finite, or below 0 (`typeof b !== "number" || !Number.isFinite(b) || b < 0`), throw `RangeError("utilization: accounts[i].balance must be a non-negative finite number")`.
   c. If `limit` is not a number, or not finite, or not above 0 (`typeof l !== "number" || !Number.isFinite(l) || l <= 0`), throw `RangeError("utilization: accounts[i].limit must be a positive finite number")`.
4. `totalBalance` and `totalLimit` are sums that start at `0` and add each account's `balance` and `limit`.
5. Return `Math.round((totalBalance * 1000) / totalLimit) / 10`.

The exact message wording may differ, but every message must start with `"utilization: "`, and messages from step 3 must contain the index in the form `accounts[<i>]` and, for 3b and 3c, the field name. Messages must not contain the balance or limit value: these are a subscriber's credit figures, and a caller may log the error (QB-C7).

Edge cases the goal leaves open, decided:
- `accounts` missing, `null`, a string, an object or any non-array: `RangeError` (rule 1). Why: the goal already uses `RangeError` for a limit of the wrong type, so one error class for every invalid input is simpler for callers than mixing in `TypeError`, and QB-C7 asks for input checks at the boundary of credit data.
- Element `null`, a number, a string or `undefined`: `RangeError` (rule 3a), for the same reason.
- `balance` missing, `NaN`, `Infinity`, `-Infinity`, or a non-number such as `"5"`: `RangeError` (rule 3b). Why: a balance that isn't a finite number makes the result `NaN` or meaningless; the goal only names negatives, but a silent `NaN` percentage on a subscriber's account is worse than an error. Numeric strings are not coerced.
- `balance` of `0` or `-0`: valid. `-0 < 0` is false, and the sum starting at `0` turns `-0` into `+0`, so the result is `+0`, not `-0`.
- `balance` above `limit`: valid, and the result goes above 100 (`{ balance: 150, limit: 100 }` gives `150`). Why: over-limit accounts are real, and reporting them is the point of a utilization figure.
- `limit` of `0`, `-0`, a negative number, `NaN`, missing, or a non-number such as `"100"`: `RangeError` (rule 3c). This is the goal's "isn't a positive number".
- `limit` of `Infinity`: `RangeError` (rule 3c). Why: no real credit limit is infinite, and `Infinity` would give `0`, or `NaN` with an infinite balance, which hides a data error. This reads "positive number" as "positive finite number"; see Risks.
- Fields other than `balance` and `limit` (such as `id`, `name`, `issuer`): ignored, not read, not copied and not checked. Why: callers pass richer account records, and the function needs only these two fields.
- Rounding: `Math.round` rounds halves toward `+Infinity`. All values here are non-negative, so halves round up: `6.25` gives `6.3`. Results below `0.05` round to `0`.
- The input array and its objects are never changed, and nothing is logged.

Module conventions (from existing src/ and test/ files):
- Two-space indent, double quotes, semicolons, and a one-line `//` header comment at the top of the module saying what it does.
- Tests use `import { test } from "node:test";` and `import assert from "node:assert/strict";`, and import the module with its `.ts` extension: `import { utilization, type Account } from "../src/credit/utilization.ts";`. This works because tsconfig.json sets `allowImportingTsExtensions` and `verbatimModuleSyntax`, and `npm test` runs with `--experimental-strip-types`.
- To pass wrong-typed input in tests, cast through `unknown`, for example `utilization("x" as unknown as Account[])` or `utilization([{ balance: "5", limit: 100 }] as unknown as Account[])`. Don't use `as any`: typescript-eslint's recommended config (in `eslint.config.js`) reports `@typescript-eslint/no-explicit-any`.
- To check the error class and message prefix, use a validation function: `assert.throws(() => utilization([]), (err) => err instanceof RangeError && /^utilization: /.test(err.message));`. Don't pass `/^utilization: /` as the second argument on its own: `assert.throws` tests a RegExp against `String(err)`, which starts `"RangeError: "`, so that test would fail.

## Data shapes
- Input: `readonly Account[]`, where `Account` is `{ balance: number; limit: number }`. At runtime, any value can arrive, and the rules in Interfaces decide what happens. Extra fields on each object are allowed and ignored.
- Output: a finite, non-negative `number` with at most one decimal place (the result of `Math.round(...) / 10`). It can be above 100.
- Error: a built-in `RangeError` (`err instanceof RangeError` is true), whose `message` starts with `"utilization: "` and doesn't contain any balance or limit value.

Example values (each result follows rule 5):

| call | result |
|---|---|
| `utilization([{ balance: 250, limit: 1000 }])` | `25` |
| `utilization([{ balance: 100, limit: 1000 }, { balance: 900, limit: 1000 }])` | `50` |
| `utilization([{ balance: 0, limit: 100 }, { balance: 100, limit: 900 }])` | `10` |
| `utilization([{ balance: 1, limit: 3 }])` | `33.3` |
| `utilization([{ balance: 2, limit: 3 }])` | `66.7` |
| `utilization([{ balance: 1, limit: 16 }])` | `6.3` (6.25, half rounds up) |
| `utilization([{ balance: 3, limit: 16 }])` | `18.8` (18.75) |
| `utilization([{ balance: 1, limit: 8 }])` | `12.5` |
| `utilization([{ balance: 1234, limit: 5000 }])` | `24.7` (24.68) |
| `utilization([{ balance: 0, limit: 500 }])` | `0` |
| `utilization([{ balance: 150, limit: 100 }])` | `150` |
| `utilization([{ balance: 50, limit: 200, id: "a1", name: "Card" }])` | `25` |
| `utilization([])` | throws RangeError |
| `utilization([{ balance: -1, limit: 100 }])` | throws RangeError |
| `utilization([{ balance: 10, limit: 0 }])` | throws RangeError |
| `utilization([{ balance: 10, limit: -100 }])` | throws RangeError |
| `utilization([{ balance: 10, limit: NaN }])` | throws RangeError |
| `utilization([{ balance: 10, limit: Infinity }])` | throws RangeError |
| `utilization([{ balance: 10, limit: "100" }])` (cast) | throws RangeError |
| `utilization([{ balance: 10 }])` (cast) | throws RangeError |
| `utilization([{ balance: NaN, limit: 100 }])` | throws RangeError |
| `utilization([{ balance: Infinity, limit: 100 }])` | throws RangeError |
| `utilization([{ balance: "5", limit: 100 }])` (cast) | throws RangeError |
| `utilization(null)` / `utilization({})` (cast) | throws RangeError |
| `utilization([null])` / `utilization([5])` (cast) | throws RangeError |

## Acceptance criteria
- AC-1: `src/credit/utilization.ts` has the named exports `Account` (a type) and `utilization(accounts: readonly Account[]): number`, has no default export, and imports nothing. Check: `npx tsc --noEmit` passes, and `test/utilization.test.ts` imports `{ utilization, type Account }` from `"../src/credit/utilization.ts"`. The reviewer reads the module to confirm there is no default export and no import.
- AC-2: The result is total balance divided by total limit, times 100, not the mean of per-account ratios. Check: `npm test`, test "returns total balance over total limit as a percentage" in `test/utilization.test.ts`, covering the first three rows of the Data shapes table (`25`, `50`, `10`).
- AC-3: The result is rounded to one decimal place, with halves rounded up. Check: `npm test`, test "rounds to one decimal place" in `test/utilization.test.ts`, covering `33.3`, `66.7`, `6.3`, `18.8`, `12.5` and `24.7` from the Data shapes table, with `assert.equal`.
- AC-4: A zero balance gives `0`, and a balance above its limit is allowed and gives more than 100. Check: `npm test`, test "allows zero balance and balance above limit" in `test/utilization.test.ts`, covering `0` and `150`.
- AC-5: An empty array throws a `RangeError` whose message starts with `"utilization: "`. Check: `npm test`, test "throws RangeError for an empty array" in `test/utilization.test.ts`.
- AC-6: A negative balance throws a `RangeError`, also when it is not the first account (`[{ balance: 10, limit: 100 }, { balance: -1, limit: 100 }]`). Check: `npm test`, test "throws RangeError for a negative balance" in `test/utilization.test.ts`.
- AC-7: A limit that isn't a positive finite number throws a `RangeError`: `0`, `-0`, `-100`, `NaN`, `Infinity`, `"100"` and a missing limit. Check: `npm test`, test "throws RangeError when limit is not a positive finite number" in `test/utilization.test.ts`, with one `assert.throws` per value.
- AC-8: A balance that isn't a finite number throws a `RangeError`: `NaN`, `Infinity`, `-Infinity`, `"5"` and a missing balance. Check: `npm test`, test "throws RangeError when balance is not a finite number" in `test/utilization.test.ts`, with one `assert.throws` per value.
- AC-9: `accounts` that isn't an array (`null`, `undefined`, `{}`, `"x"`), or an element that isn't a non-null object (`null`, `5`), throws a `RangeError`. Check: `npm test`, test "throws RangeError when accounts is not an array of objects" in `test/utilization.test.ts`.
- AC-10: Every error message starts with `"utilization: "`, messages for a bad account contain `accounts[<index>]` with the lowest bad index, and no message contains the bad value. Check: `npm test`, test "error messages name the offending account without its values" in `test/utilization.test.ts`, which for `[{ balance: 10, limit: 100 }, { balance: -7, limit: 100 }, { balance: -9, limit: 100 }]` asserts the message includes `"accounts[1]"` and `"balance"` and does not include `"-7"`, and for `[{ balance: 10, limit: -3 }]` asserts it includes `"accounts[0]"` and `"limit"` and does not include `"-3"`.
- AC-11: Fields other than `balance` and `limit` are ignored. Check: `npm test`, test "ignores fields other than balance and limit" in `test/utilization.test.ts`, covering the `id`/`name` row of the Data shapes table (`25`).
- AC-12: The function doesn't change its input and gives the same result for the same input. Check: `npm test`, test "does not mutate its input and is deterministic" in `test/utilization.test.ts`, which takes a `structuredClone` copy of the input, then freezes the array and every account with `Object.freeze` (a write would then throw, since ES modules are strict), calls `utilization` twice, asserts both results are equal, and asserts with `assert.deepEqual` that the input still equals the copy.
- AC-13: Lint, typecheck and the full test suite pass. Check: `npm run lint`, `npx tsc --noEmit` and `npm test`, the commands in `.claude/hooks/verify-commands.sh`.

## Task split
### T1: Add utilization function and node:test tests
- owned_files: [src/credit/utilization.ts, test/utilization.test.ts]
- depends_on: []
- covers: [AC-1, AC-2, AC-3, AC-4, AC-5, AC-6, AC-7, AC-8, AC-9, AC-10, AC-11, AC-12, AC-13]

Notes for the implementer:
- Follow the order in Interfaces: array check, empty check, then per-account object, balance and limit checks, then the sums and rule 5.
- Use rule 5's formula exactly. A different formula, such as `Math.round(ratio * 1000) / 10`, can round some halves differently because of floating-point error, and `toFixed(1)` returns a string.
- Use the test names in the acceptance criteria, so the reviewer can map each criterion to a test.

## Risks
- `Infinity` limit is a deliberate reading. The goal says "a limit that isn't a positive number", and `Infinity` is a positive number in JS. This spec rejects it, because no real credit limit is infinite and accepting it hides data errors. If the lead wants `Infinity` accepted (giving `0`), AC-7 and rule 3c change.
- Non-finite and non-number balances, non-array input and non-object elements throw `RangeError`, which the goal doesn't state. `TypeError` would be a reasonable alternative for the wrong-type cases; this spec picks one error class for all invalid input, matching the goal's choice for wrong-typed limits.
- Overflow is not handled. Finite balances or limits near `Number.MAX_VALUE` can sum to `Infinity`, and the result is then `Infinity`, `0` or `NaN`. Real credit amounts are hundreds of orders of magnitude smaller, so a check would be error handling for a case that can't happen, which QUALITY_BAR.md lists as code slop. This is untested on purpose.
- Rounding of halves depends on the formula. With rule 5, a tie is exact only when `totalBalance * 1000 / totalLimit` is computed exactly; for some inputs floating-point error can move a tie slightly either way. The tests named in AC-3 use only inputs where every step is exact (`6.25`, `18.75`, `12.5`), so they pass with rule 5 as written.
- Assumption: `utilization` stays out of `src/index.ts`. If it should be exported there, that needs another task, or index.ts added to T1's owned_files.
- `eslint.config.js` at the repo root lints the whole repo (`eslint .`, ignoring only `node_modules/` and `.claude/worktrees/`), so the new files are linted with no config change.
