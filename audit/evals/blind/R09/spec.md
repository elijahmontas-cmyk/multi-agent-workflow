Status: READY
# Spec: pure clamp(n, min, max) function

## Goal
Add a pure function `clamp(n, min, max)` in `src/clamp.ts` that returns `n` limited to the closed range `[min, max]`. Export it from the package entry point `src/index.ts` alongside the existing checker exports. Bad bounds are a caller bug, so the function throws a `RangeError` when `min > max` or when `min` or `max` is `NaN`. Add `node:test` tests in `test/clamp.test.ts`.

`src/index.ts` exists. It currently re-exports (`export * from`) `./deps.ts`, `./final.ts`, `./issues.ts`, `./paths.ts`, `./review.ts`, `./spec.ts`, `./taskGraph.ts` and `./workflow.ts`. The change adds one line, `export * from "./clamp.ts";`, and keeps every existing export.

Decision on `n` being `NaN`: `clamp(NaN, min, max)` returns `NaN` and does not throw, as long as the bounds are valid. This matches how `Math.min` and `Math.max` treat `NaN`: a `NaN` value passes through, while the bounds are validated strictly.

Out of scope: integer or bigint variants, clamping arrays, coercing non-number inputs (TypeScript types handle that), changing any existing module or test, CLI changes, and docs changes.

## Interfaces
- Module `src/clamp.ts` (new):
  - `export function clamp(n: number, min: number, max: number): number`
  - Validation runs first, in this order:
    1. If `Number.isNaN(min)` or `Number.isNaN(max)`, it throws `new RangeError(...)` with a message that contains `NaN`.
    2. If `min > max`, it throws `new RangeError(...)` with a message that contains both bound values (for example `"clamp: min (5) must not be greater than max (1)"`).
  - Then:
    - If `Number.isNaN(n)`, it returns `NaN`.
    - If `n < min`, it returns `min`. If `n > max`, it returns `max`. Otherwise it returns `n`.
  - Pure: no side effects, no I/O, no mutation, and the same output for the same input.
  - `Infinity` and `-Infinity` are valid for `n`, `min` and `max`. `min === max` is valid and returns that value for any non-NaN `n`.
- Module `src/index.ts` (changed): adds `export * from "./clamp.ts";`. All existing re-exports stay as they are.

## Data shapes
No new types. Inputs and output are plain JS `number`. Example values:

| call | result |
|---|---|
| `clamp(5, 0, 10)` | `5` |
| `clamp(-3, 0, 10)` | `0` |
| `clamp(42, 0, 10)` | `10` |
| `clamp(0, 0, 10)` / `clamp(10, 0, 10)` | `0` / `10` (bounds are inclusive) |
| `clamp(7, 3, 3)` | `3` |
| `clamp(Infinity, 0, 10)` | `10` |
| `clamp(-Infinity, 0, 10)` | `0` |
| `clamp(5, -Infinity, Infinity)` | `5` |
| `clamp(NaN, 0, 10)` | `NaN` |
| `clamp(1, 5, 1)` | throws `RangeError` |
| `clamp(1, NaN, 10)` | throws `RangeError` |
| `clamp(1, 0, NaN)` | throws `RangeError` |
| `clamp(NaN, NaN, 10)` | throws `RangeError` (bounds are checked before `n`) |

## Acceptance criteria
- AC-1: `clamp` returns `n` unchanged when `min <= n <= max`, including `n` equal to either bound, and returns `min` when `min === max`. Check: `npm test`, test/clamp.test.ts test "returns n when within range".
- AC-2: `clamp` returns `min` when `n < min` and `max` when `n > max`, including `n` = `-Infinity` / `Infinity`, and passes `n` through when the bounds are `-Infinity` and `Infinity`. Check: `npm test`, test/clamp.test.ts test "limits n to the bounds".
- AC-3: `clamp` throws a `RangeError` when `min > max`. Check: `npm test`, test/clamp.test.ts test "throws RangeError when min > max" (uses `assert.throws(fn, RangeError)`).
- AC-4: `clamp` throws a `RangeError` when `min` is `NaN`, when `max` is `NaN`, and when both are `NaN`, even if `n` is also `NaN`. Check: `npm test`, test/clamp.test.ts test "throws RangeError when a bound is NaN".
- AC-5: `clamp(NaN, min, max)` with valid bounds returns `NaN` and does not throw. Check: `npm test`, test/clamp.test.ts test "returns NaN when n is NaN" (asserts `Number.isNaN(result)`).
- AC-6: `clamp` is exported from `src/index.ts` and the existing exports still work. Check: `npm test`, test/clamp.test.ts test "is exported from index" (imports `* as api from "../src/index.ts"`, asserts `api.clamp === clamp` from `../src/clamp.ts`); the existing test/index.test.ts still passes.
- AC-7: The project's lint, typecheck and full test suite pass. Check: `npm run lint`, `npx tsc --noEmit`, `npm test` (the commands in .claude/hooks/verify-commands.sh).

## Task split
### T1: Add clamp function, export it, and test it
- owned_files: [src/clamp.ts, src/index.ts, test/clamp.test.ts]
- depends_on: []
- covers: [AC-1, AC-2, AC-3, AC-4, AC-5, AC-6, AC-7]

Notes for the implementer: import with the `.ts` extension (`"./clamp.ts"`, `"../src/clamp.ts"`), as the repo uses `allowImportingTsExtensions` and `verbatimModuleSyntax`. Tests use `import { test } from "node:test"` and `import assert from "node:assert/strict"`, following test/index.test.ts. Use the exact test names given in Acceptance criteria.

## Risks
- `NaN` for `n` is a design choice (return `NaN`), made because the goal leaves it open. If the user wants it to throw, AC-5 and the `Interfaces` order change. The lead should confirm if unsure.
- Signed zero: `clamp(-0, 0, 10)` returns `-0`, because `-0 < 0` is false. `assert.equal` (strict) uses `Object.is`, so tests should not assert on `-0` versus `0`. This is not specified as a requirement.
- The `export *` from `src/index.ts` must not clash with an existing export name. No current module exports `clamp` (the existing exports are workflow checkers), but a clash would make the name ambiguous and silently drop it. AC-6 catches this.
- Lint runs `eslint .` with the repo config. I assumed the existing config covers new files in `src/` and `test/` without changes, since T1 does not own any eslint config file.
