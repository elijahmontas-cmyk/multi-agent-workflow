Status: READY
# Spec: pure clamp(n, min, max) with RangeError on bad bounds

## Goal
Add a pure, dependency-free function `clamp(n, min, max)` in `src/clamp.ts` that returns `n` limited to the closed range `[min, max]`. It throws a `RangeError` when the bounds are invalid: `min > max`, or `min` or `max` is `NaN`. Tests use `node:test` and live in `test/clamp.test.ts`, so the existing `npm test` glob (`test/**/*.test.ts`) picks them up.

Out of scope:
- Re-exporting `clamp` from `src/index.ts` or wiring it into `src/cli.ts`. Only the two owned files change.
- Runtime type checks for non-number arguments (`"5"`, `null`, `undefined`, bigint). TypeScript's `number` parameter types are the only guard.
- Integer rounding, generic/bigint overloads, or a curried variant.

## Interfaces
Module `src/clamp.ts` (ES module; repo is `"type": "module"`, imports use the `.ts` extension):

```ts
export function clamp(n: number, min: number, max: number): number;
```

- A named export only. No default export.
- Pure: no I/O, no globals read or written, no mutation; same inputs give the same output.
- Algorithm (normative, in this order):
  1. If `Number.isNaN(min)` or `Number.isNaN(max)`, throw `RangeError`.
  2. If `min > max`, throw `RangeError`.
  3. If `n < min`, return `min`.
  4. If `n > max`, return `max`.
  5. Otherwise return `n` unchanged (this covers `n` being `NaN`, because both comparisons are false).
- Errors: `RangeError` only (checked with `instanceof RangeError`). The message must be non-empty and should name the bad values, e.g. `clamp: min (5) must not be greater than max (1)` or `clamp: min and max must not be NaN (got min=NaN, max=1)`. Tests must not assert the exact message text, only that it is a non-empty string.
- Bounds are validated even when `n` is `NaN` or already in range (validation happens before any comparison with `n`).

## Data shapes
All values are JS `number`. Example input -> output table (the source of truth for the tests):

| call | result |
|---|---|
| `clamp(5, 0, 10)` | `5` |
| `clamp(-3, 0, 10)` | `0` |
| `clamp(42, 0, 10)` | `10` |
| `clamp(0, 0, 10)` / `clamp(10, 0, 10)` | `0` / `10` (bounds are inclusive) |
| `clamp(1.5, 1.25, 1.75)` | `1.5` |
| `clamp(7, 3, 3)` / `clamp(-7, 3, 3)` / `clamp(3, 3, 3)` | `3` (min === max is valid) |
| `clamp(NaN, 0, 10)` | `NaN` (n NaN propagates, no throw) |
| `clamp(Infinity, 0, 10)` / `clamp(-Infinity, 0, 10)` | `10` / `0` |
| `clamp(5, -Infinity, Infinity)` | `5` |
| `clamp(Infinity, 0, Infinity)` | `Infinity` |
| `clamp(-1e308, -Infinity, 0)` | `-1e308` |
| `clamp(-0, 0, 1)` | `-0` (in range since `-0 < 0` is false; `n` returned as is, `Object.is(result, -0)` is true) |
| `clamp(0, -0, 1)` | `0` (`+0`) |
| `clamp(-5, -0, 1)` | `-0` (returns the `min` argument itself) |
| `clamp(1, -0, 0)` | `0` (min `-0` and max `+0` are equal, so valid) |
| `clamp(1, 5, 1)` | throws `RangeError` |
| `clamp(1, NaN, 10)` / `clamp(1, 0, NaN)` / `clamp(1, NaN, NaN)` | throws `RangeError` |
| `clamp(NaN, 5, 1)` / `clamp(NaN, NaN, 1)` | throws `RangeError` (bounds checked first) |
| `clamp(0, Infinity, -Infinity)` | throws `RangeError` |
| `clamp(0, Infinity, Infinity)` | `Infinity` (min === max) |

## Acceptance criteria
- AC-1: `src/clamp.ts` has a named export `clamp(n: number, min: number, max: number): number`, has no default export and no imports, and the project lint and typecheck pass. Check: `npm run lint` and `npx tsc --noEmit` exit 0; test `clamp is a named function export` in `test/clamp.test.ts` (asserts `typeof clamp === "function"` and `clamp.length === 3`).
- AC-2: For finite `min <= max`, a value inside the range (including either bound) is returned unchanged, a value below returns `min`, a value above returns `max`. Check: test `clamp returns n within, min below, max above the range` in `test/clamp.test.ts` (rows 1-5 of the Data shapes table).
- AC-3: `min === max` is valid and always returns that value for any non-NaN `n`. Check: test `clamp with min === max returns that value` in `test/clamp.test.ts`.
- AC-4: `n` NaN with valid bounds returns `NaN` and does not throw. Check: test `clamp returns NaN when n is NaN and bounds are valid` in `test/clamp.test.ts` (uses `Number.isNaN`).
- AC-5: Infinities are accepted for `n`, `min` and `max`: `n = +/-Infinity` clamps to the finite bound, `[-Infinity, Infinity]` returns `n`, and `clamp(0, Infinity, Infinity)` returns `Infinity`. Check: test `clamp handles infinite n and infinite bounds` in `test/clamp.test.ts`.
- AC-6: Signed zero: `-0` and `+0` compare as equal (so `clamp(1, -0, 0)` does not throw), and when `n` is in range the exact `n` is returned, so `Object.is(clamp(-0, 0, 1), -0)` and `Object.is(clamp(0, -0, 1), 0)` are true; `Object.is(clamp(-5, -0, 1), -0)` is true. Check: test `clamp preserves signed zero` in `test/clamp.test.ts` (uses `Object.is`, not `assert.equal`, for these rows).
- AC-7: `min > max` throws `RangeError` with a non-empty message, including `clamp(0, Infinity, -Infinity)`. Check: test `clamp throws RangeError when min > max` in `test/clamp.test.ts` (uses `assert.throws` with a validator checking `err instanceof RangeError && err.message.length > 0`).
- AC-8: `min` NaN, `max` NaN, or both throw `RangeError`, and bounds are validated before `n` is looked at, so `clamp(NaN, 5, 1)` and `clamp(NaN, NaN, 1)` also throw. Check: test `clamp throws RangeError when min or max is NaN` in `test/clamp.test.ts`.
- AC-9: The new tests run in the normal suite and the whole suite passes. Check: `npm test` exits 0 and its output lists the `test/clamp.test.ts` tests.

## Task split
### T1: Add clamp function and its node:test tests
- owned_files: [src/clamp.ts, test/clamp.test.ts]
- depends_on: []
- covers: [AC-1, AC-2, AC-3, AC-4, AC-5, AC-6, AC-7, AC-8, AC-9]

Notes for the implementer: follow the style of existing tests (e.g. `test/paths.test.ts`): `import { test } from "node:test"`, `import assert from "node:assert/strict"`, `import { clamp } from "../src/clamp.ts"`. Use the exact test names from the Acceptance criteria. Note that `assert.strict.equal` uses `Object.is`, so `assert.equal(clamp(-0, 0, 1), 0)` would fail; assert zero rows with `Object.is` as AC-6 says.

## Risks
- Signed-zero assertions: `node:assert/strict` `equal` uses `Object.is` semantics, so a careless implementation (e.g. `Math.min(Math.max(n, min), max)`) changes which zero is returned and fails AC-6. For example, `Math.max(-0, 0)` is `+0`, so `clamp(-0, 0, 1)` would give `+0`. The normative algorithm in Interfaces avoids this; the reviewer should check that it is followed.
- Decision taken without asking: `n` NaN returns `NaN` rather than throwing. The goal names only `min`/`max` NaN as errors, and this matches `Math.min`/`Math.max` propagation. If the lead wants `n` NaN to throw, AC-4 and the Data shapes rows change.
- Assumed out of scope: re-exporting from `src/index.ts` and runtime type checks for non-numbers. `test/index.test.ts` may check the index's export list; because `src/index.ts` is not touched, that test is unaffected.
- Lint: `eslint .` runs over the new files too. A stray unused variable or `any` in the tests would fail AC-1.
