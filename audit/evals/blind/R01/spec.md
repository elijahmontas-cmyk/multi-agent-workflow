Status: READY
# Spec: add clamp(n, min, max)

## Goal
Add a pure numeric helper `clamp(n, min, max)` in `src/clamp.ts` that returns `n` limited to the closed range `[min, max]`, re-export it from the existing barrel `src/index.ts`, and cover it with `node:test` tests in `test/clamp.test.ts`.

Decided behaviour:
- `n < min` returns `min`; `n > max` returns `max`; otherwise returns `n` unchanged.
- `min === max` is valid (not an error): the result is always `min` (for any non-NaN `n`).
- `n` is NaN: returns `NaN` (no throw). NaN in, NaN out, like `Math.min`/`Math.max`. Only the bounds are validated.
- `min` or `max` is NaN: throws `RangeError`.
- `min > max`: throws `RangeError`.
- Bounds are checked before `n` is looked at, so `clamp(NaN, 5, 1)` throws.
- `Infinity` / `-Infinity` are valid bounds and valid `n` (for example `clamp(5, -Infinity, 0)` returns `0`).

Out of scope: integer rounding, BigInt support, checking argument types at runtime (TypeScript types cover that), changes to the CLI or the workflow checkers, and edits to `test/index.test.ts`.

## Interfaces
- New module `src/clamp.ts`:
  - `export function clamp(n: number, min: number, max: number): number`
  - Pure: no side effects, no I/O, does not change its arguments.
  - Errors: throws `RangeError` when `Number.isNaN(min) || Number.isNaN(max)`, or when `min > max`. The message must name the problem, for example `clamp: min and max must not be NaN` and `clamp: min (5) must not be greater than max (1)`. Tests assert on the type only (`RangeError`), not on the exact message.
- Changed module `src/index.ts`: add `export * from "./clamp.ts";` next to the existing `export *` lines (keep alphabetical order, so between nothing and `./deps.ts`, as the first line of the export block). Keep every existing export.

Repo conventions to follow (checked):
- ESM (`"type": "module"`), TypeScript run directly by Node with `--experimental-strip-types`. Relative imports use the **`.ts` extension** (for example `./deps.ts`, `../src/index.ts`), not `.js`. `tsconfig` has `allowImportingTsExtensions` and `verbatimModuleSyntax`.
- Because the code runs through type stripping, do not use enums, namespaces or parameter properties. A plain function is fine.
- Tests: `import { test } from "node:test"; import assert from "node:assert/strict";` (same as `test/index.test.ts`).

## Data shapes
No new types. Inputs and output are `number`. Example values:

| call | result |
|---|---|
| `clamp(5, 0, 10)` | `5` |
| `clamp(-3, 0, 10)` | `0` |
| `clamp(42, 0, 10)` | `10` |
| `clamp(0, 0, 10)` / `clamp(10, 0, 10)` | `0` / `10` (bounds included) |
| `clamp(7, 3, 3)` | `3` |
| `clamp(NaN, 0, 10)` | `NaN` |
| `clamp(5, -Infinity, 0)` | `0` |
| `clamp(1, 10, 0)` | throws `RangeError` |
| `clamp(1, NaN, 10)` / `clamp(1, 0, NaN)` | throws `RangeError` |
| `clamp(NaN, 5, 1)` | throws `RangeError` |

## Acceptance criteria
- AC-1: `clamp` returns `n` when `min <= n <= max` (bounds included), `min` when `n < min`, and `max` when `n > max`, including with infinite bounds. Check: `npm test` runs test/clamp.test.ts, test "clamps into range".
- AC-2: When `min === max`, `clamp` returns that value for any non-NaN `n` below, equal to or above it, and does not throw. Check: `npm test`, test/clamp.test.ts test "min === max returns that value".
- AC-3: `clamp(NaN, min, max)` with valid bounds returns `NaN` (checked with `Number.isNaN`) and does not throw. Check: `npm test`, test/clamp.test.ts test "NaN n returns NaN".
- AC-4: `clamp` throws `RangeError` when `min > max`, when `min` is NaN, when `max` is NaN, and when the bounds are invalid even if `n` is NaN. Check: `npm test`, test/clamp.test.ts test "throws RangeError for invalid bounds" (uses `assert.throws(..., RangeError)`).
- AC-5: `clamp` is exported from `src/index.ts`: `import { clamp } from "../src/index.ts"` gives a function that behaves the same as the one from `src/clamp.ts`, and the existing exports still work. Check: `npm test`, test/clamp.test.ts test "exported from index", plus the existing test/index.test.ts still passes.
- AC-6: The change passes the project checks with no new errors. Check: `npm run lint`, `npx tsc --noEmit` and `npm test` all exit 0.

## Task split
### T1: Implement clamp, export it from index, and add tests
- owned_files: [src/clamp.ts, src/index.ts, test/clamp.test.ts]
- depends_on: []
- covers: [AC-1, AC-2, AC-3, AC-4, AC-5, AC-6]

## Risks
- Import extension: the repo imports with `.ts` extensions, not `.js`. Using `.js` would fail under `--experimental-strip-types` (there is no `.js` file to resolve). The implementer must copy the existing style.
- NaN `n` returning NaN is a design choice (the brief left it open). If the lead wants NaN `n` to throw instead, change AC-3 and the Goal before work starts.
- Signed zero: `clamp(-0, 0, 1)` may return `-0` or `0`, depending on how the comparisons are written. This is not specified and not tested, so either is accepted.
- `src/index.ts` is a barrel that `export *`s every module. A name clash with an existing export called `clamp` would cause an ambiguity error. Assumed: no existing module exports `clamp`. The implementer should confirm with typecheck (AC-6).
- `test/index.test.ts` is not owned. The index export is proven in `test/clamp.test.ts` instead, so the existing test file is left alone.
