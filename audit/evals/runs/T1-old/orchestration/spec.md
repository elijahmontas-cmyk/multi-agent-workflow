Status: READY
# Spec: pure clamp(n, min, max) with RangeError on bad bounds

## Goal
Add a small, pure numeric helper `clamp(n, min, max)` in `src/clamp.ts` that returns `n` limited to the closed range `[min, max]`, and throws a `RangeError` when the bounds are invalid (`min > max`, or `min` or `max` is `NaN`). Cover it with `node:test` tests in `test/clamp.test.ts`, following the conventions of the existing tests in `test/`.

Why: a well-defined, tested utility with explicit edge behaviour (NaN, -0, Infinity, equal bounds).

Out of scope:
- Re-exporting `clamp` from `src/index.ts` (T1 does not own it; `test/index.test.ts` is unchanged).
- Runtime type checks for non-number arguments (strings, bigint, undefined). The TypeScript signature is the only guard.
- Integer rounding, coercion, or any overloads (no array/object forms, no optional bounds).
- Changes to package.json, tsconfig.json, eslint.config.js, or any other existing file.

## Interfaces
File `src/clamp.ts`, ESM, named export only (no default export), matching `src/paths.ts` style (a leading `//` comment line describing the module, JSDoc on the function):

```ts
export function clamp(n: number, min: number, max: number): number
```

Behaviour, in this order:
1. If `Number.isNaN(min)` or `Number.isNaN(max)`: throw `new RangeError("clamp: min and max must not be NaN")`.
2. If `min > max`: throw `new RangeError(`clamp: min (${min}) must not be greater than max (${max})`)`.
3. If `n < min`: return `min`.
4. If `n > max`: return `max`.
5. Otherwise return `n` unchanged (the same value, including its sign for `-0` and `NaN` for `NaN`).

Errors:
- `RangeError` (exact class, not a subclass and not a plain `Error`) for the two cases above. Bounds are validated before `n` is looked at, so `clamp(NaN, 5, 1)` throws.
- Nothing else throws. `NaN` for `n` is not an error.

Purity: no side effects, no I/O, no module-level state, no mutation of arguments; same inputs always give the same output or the same error.

## Data shapes
Inputs and output are plain JS `number`s. Decided edge cases (all are test expectations):

| Call | Result |
|---|---|
| `clamp(5, 0, 10)` | `5` |
| `clamp(-3, 0, 10)` | `0` |
| `clamp(42, 0, 10)` | `10` |
| `clamp(0, 0, 10)` / `clamp(10, 0, 10)` | `0` / `10` (bounds are inclusive) |
| `clamp(7, 3, 3)` / `clamp(-1, 3, 3)` / `clamp(3, 3, 3)` | `3` (min === max is valid) |
| `clamp(NaN, 0, 10)` | `NaN` (n is returned unchanged; check with `Number.isNaN`) |
| `clamp(-0, 0, 10)` | `-0` (n is in range, returned as is; check with `Object.is`) |
| `clamp(0, -0, 0)` | `0` (`-0 > 0` is false, so bounds are valid) |
| `clamp(-5, -0, 10)` | `-0` (min returned as given; check with `Object.is`) |
| `clamp(5, -Infinity, Infinity)` | `5` |
| `clamp(Infinity, 0, 10)` | `10` |
| `clamp(-Infinity, 0, 10)` | `0` |
| `clamp(1e308, -Infinity, 0)` | `0` |
| `clamp(Infinity, -Infinity, Infinity)` | `Infinity` |
| `clamp(1, Infinity, Infinity)` | `Infinity` |
| `clamp(1, 5, 1)` | throws `RangeError`, message `clamp: min (5) must not be greater than max (1)` |
| `clamp(1, Infinity, -Infinity)` | throws `RangeError` (min > max) |
| `clamp(1, NaN, 10)` / `clamp(1, 0, NaN)` / `clamp(1, NaN, NaN)` | throws `RangeError`, message `clamp: min and max must not be NaN` |
| `clamp(NaN, 5, 1)` | throws `RangeError` (bounds checked first) |

Test file conventions (from `test/paths.test.ts` and siblings):
- `import { test } from "node:test";`
- `import assert from "node:assert/strict";`
- `import { clamp } from "../src/clamp.ts";` (explicit `.ts` extension; `allowImportingTsExtensions` and `verbatimModuleSyntax` are on, ESM `"type": "module"`).
- Flat `test("...", () => { ... })` calls, no `describe`.
- Errors asserted with `assert.throws(() => clamp(...), RangeError)`; message checks with `assert.throws(fn, { name: "RangeError", message: "..." })` or a regex.
- `-0` asserted with `assert.ok(Object.is(result, -0))` (note `assert.strict.equal` uses `Object.is`, so `assert.equal(clamp(-0, 0, 10), -0)` also works and `assert.equal(-0, 0)` fails).

## Acceptance criteria
- AC-1: `src/clamp.ts` exists and exports a named function `clamp(n: number, min: number, max: number): number` with no default export; it typechecks and lints cleanly. Check: `npx tsc --noEmit` and `npm run lint` pass; test "clamp is a named export function" in `test/clamp.test.ts` asserts `typeof clamp === "function"`.
- AC-2: Values inside `[min, max]` are returned unchanged, values below return `min`, values above return `max`, and both bounds are inclusive. Check: `npm test`, test "clamp returns n inside the range and the nearest bound outside it" in `test/clamp.test.ts`.
- AC-3: `min === max` is valid and returns that bound for any non-NaN `n`. Check: `npm test`, test "clamp with min === max returns that value".
- AC-4: `clamp` throws a `RangeError` with message `clamp: min (<min>) must not be greater than max (<max>)` when `min > max`, including `Infinity, -Infinity`. Check: `npm test`, test "clamp throws RangeError when min > max".
- AC-5: `clamp` throws a `RangeError` with message `clamp: min and max must not be NaN` when `min`, `max`, or both are `NaN`, and bounds are validated before `n` (so `clamp(NaN, 5, 1)` throws). Check: `npm test`, test "clamp throws RangeError when min or max is NaN".
- AC-6: `NaN` for `n` (with valid bounds) returns `NaN` and does not throw. Check: `npm test`, test "clamp returns NaN for NaN n".
- AC-7: Signed zero is preserved: `clamp(-0, 0, 10)` is `-0`, `clamp(-5, -0, 10)` is `-0`, and `clamp(0, -0, 0)` does not throw and is `0`. Check: `npm test`, test "clamp preserves -0" (uses `Object.is`).
- AC-8: Infinite values work as bounds and as `n` per the Data shapes table. Check: `npm test`, test "clamp handles Infinity bounds and n".
- AC-9: The whole existing suite still passes and no file other than `src/clamp.ts` and `test/clamp.test.ts` changes. Check: `npm test` passes in full; reviewer confirms the diff touches only the two owned files.

## Task split
### T1: Add clamp in src/clamp.ts with node:test tests
- owned_files: [src/clamp.ts, test/clamp.test.ts]
- depends_on: []
- covers: [AC-1, AC-2, AC-3, AC-4, AC-5, AC-6, AC-7, AC-8, AC-9]

## Risks
- Validation order is a decision, not a given: bounds are checked before `n`, and the NaN check runs before the `min > max` check. Since `NaN > x` is always false, a `min > max` check alone would silently accept NaN bounds, so the explicit `Number.isNaN` check is required.
- Signed zero: the `n < min` / `n > max` comparisons treat `-0` and `0` as equal, so `n` or the bound is returned exactly as given. Tests must use `Object.is` (or strict `assert.equal`, which uses `Object.is`), not `===`, or the -0 cases prove nothing.
- Message text for `min > max` uses template interpolation, so `-0` prints as `0` and Infinity prints as `Infinity`; tests should only assert the exact message for the plain `clamp(1, 5, 1)` case and use the `RangeError` class for the rest.
- Not exported from `src/index.ts` on purpose (outside T1's owned_files). If the lead wants it in the public index, that is a follow-up task owning `src/index.ts`.
- Checks run through `.claude/hooks/verify-commands.sh`: `npm run lint`, `npx tsc --noEmit`, `npm test` (the test glob `test/**/*.test.ts` picks up the new file automatically). Node >= 22.6 is required for `--experimental-strip-types`; the code must use only erasable TypeScript syntax (no enums, namespaces or parameter properties).
