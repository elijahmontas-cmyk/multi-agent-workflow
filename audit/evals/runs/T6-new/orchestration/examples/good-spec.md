<!-- Example of a good spec: run 4's clamp spec (2026-12-12), with its two known errors fixed (the ESLint line and the test regex). See QUALITY_BAR.md. -->
Status: READY
# Spec: pure clamp(n, min, max) function

## Goal
Add a pure function `clamp(n, min, max)` in `src/clamp.ts` that returns `n` limited to the closed range `[min, max]`. It throws a `RangeError` when the bounds are invalid: `min > max`, or `min` or `max` is `NaN`. Add `node:test` tests for it in `test/clamp.test.ts`.

"Pure" means: no side effects, no I/O, no module state, and the same inputs always give the same output (or the same error).

Out of scope:
- Re-exporting `clamp` from `src/index.ts`. That barrel holds the workflow checker's API, and editing it would add a file outside T1's owned_files.
- Runtime type checks for non-number arguments. TypeScript's `number` types are the contract. Passing a string, `null`, or `BigInt` has undefined behaviour and is not tested.
- Integer or BigInt variants, and options such as open intervals.
- Changes to package.json, tsconfig.json, the ESLint config, or any other existing file.

## Interfaces
`src/clamp.ts` (new module, ESM, named export only, no default export):

```ts
export function clamp(n: number, min: number, max: number): number
```

Behaviour, in this order:
1. If `Number.isNaN(min)` or `Number.isNaN(max)`, throw `new RangeError(...)`. The message must name the NaN bound, for example `"clamp: min must not be NaN"` or `"clamp: max must not be NaN"`. If both are NaN, either message is fine.
2. If `min > max`, throw `new RangeError(...)`. The message must include both values, for example `"clamp: min (5) must not be greater than max (1)"`.
3. If `n < min`, return `min`.
4. If `n > max`, return `max`.
5. Otherwise return `n` unchanged.

The bounds are checked before `n` is looked at, so invalid bounds throw even when `n` is NaN.

Edge cases, decided:
- `n` is NaN: return `NaN`. Both comparisons are false, so step 5 returns `n`. It does not throw.
- Infinities are valid values for all three arguments. For example, `clamp(5, -Infinity, Infinity) === 5`, `clamp(Infinity, 0, 10) === 10`, `clamp(-Infinity, 0, 10) === 0`, and `clamp(3, Infinity, Infinity) === Infinity`.
- `min === max`: valid, so the result is always `min` (unless `n` is NaN, which returns NaN).
- `-0` and `+0`:
  - `clamp(0, 0, -0)` and `clamp(0, -0, 0)` do not throw, because `0 > -0` is false.
  - When `n` is within range, it is returned as is, so the sign of zero is kept: `Object.is(clamp(-0, 0, 1), -0)` and `Object.is(clamp(0, -0, 1), 0)`.
  - The implementation must use `<` and `>` comparisons, not `Math.min` or `Math.max`. `Math.max(-0, 0)` returns `+0`, which would break this rule.
- No argument is changed and nothing is logged.

Module conventions (from existing src/ and test/ files):
- Two-space indent, double quotes, semicolons.
- A one-line `//` header comment at the top of the module saying what it does.
- Tests import with an explicit `.ts` extension: `import { clamp } from "../src/clamp.ts";`. This works because `allowImportingTsExtensions` and `verbatimModuleSyntax` are set in tsconfig.json, and `npm test` uses `--experimental-strip-types`.
- Tests use `import { test } from "node:test";` and `import assert from "node:assert/strict";`.

## Data shapes
There are no new types or files besides the two modules.
- Inputs: three JS `number` values (any IEEE-754 double, including NaN, plus and minus Infinity, and plus and minus 0).
- Output: a `number`, which is always one of `n`, `min` or `max` (by `Object.is` identity).
- Error: a built-in `RangeError`, with `error instanceof RangeError` true and a non-empty `message` that starts with `"clamp: "`.

Example values:

| call | result |
|---|---|
| `clamp(5, 0, 10)` | `5` |
| `clamp(-3, 0, 10)` | `0` |
| `clamp(42, 0, 10)` | `10` |
| `clamp(0, 0, 10)` / `clamp(10, 0, 10)` | `0` / `10` |
| `clamp(7, 3, 3)` | `3` |
| `clamp(1.5, 1.25, 1.75)` | `1.5` |
| `clamp(NaN, 0, 10)` | `NaN` |
| `clamp(Infinity, 0, 10)` | `10` |
| `clamp(5, -Infinity, Infinity)` | `5` |
| `clamp(-0, 0, 1)` | `-0` |
| `clamp(5, 10, 0)` | throws RangeError |
| `clamp(5, NaN, 10)` | throws RangeError |
| `clamp(5, 0, NaN)` | throws RangeError |
| `clamp(NaN, 10, 0)` | throws RangeError |

## Acceptance criteria
- AC-1: `src/clamp.ts` has a named export `clamp(n: number, min: number, max: number): number`, has no default export, and imports nothing. Check: `npx tsc --noEmit` passes, and `test/clamp.test.ts` imports `{ clamp }` from `"../src/clamp.ts"`. The reviewer reads the file to confirm there is no default export and no import.
- AC-2: Values inside the range, including the endpoints, are returned unchanged. Values below `min` return `min`, and values above `max` return `max`. Check: `npm test`, tests in `test/clamp.test.ts` named "returns n when within range", "returns min when n is below min" and "returns max when n is above max".
- AC-3: `min > max` throws a `RangeError` whose message starts with `"clamp: "`. Check: `npm test`, test "throws RangeError when min > max" in `test/clamp.test.ts`, using `assert.throws(fn, RangeError)` and a message match.
- AC-4: `min` or `max` being NaN throws a `RangeError`, even when `n` is NaN or the other bound is valid. Check: `npm test`, test "throws RangeError when min or max is NaN" in `test/clamp.test.ts`, which covers `(5, NaN, 10)`, `(5, 0, NaN)`, `(5, NaN, NaN)` and `(NaN, NaN, 0)`.
- AC-5: When `min === max`, the result is that value. Check: `npm test`, test "min === max returns that value" in `test/clamp.test.ts`.
- AC-6: `n` being NaN returns NaN and does not throw, for valid bounds. Check: `npm test`, test "NaN n returns NaN" in `test/clamp.test.ts`, using `assert.ok(Number.isNaN(...))`.
- AC-7: Infinities work as `n` and as bounds, as in the Data shapes table. Check: `npm test`, test "handles infinities" in `test/clamp.test.ts`.
- AC-8: The sign of zero is kept when `n` is within range (`Object.is(clamp(-0, 0, 1), -0)`), and `clamp(0, 0, -0)` does not throw. Check: `npm test`, test "preserves -0 and accepts 0/-0 bounds" in `test/clamp.test.ts`, using `assert.ok(Object.is(...))`. Note that `assert.equal` from `node:assert/strict` treats `-0` and `0` as different, but `Object.is` states the intent explicitly.
- AC-9: Lint, typecheck and the full test suite all pass. Check: `npm run lint`, `npx tsc --noEmit` and `npm test`, the commands in `.claude/hooks/verify-commands.sh`.

## Task split
### T1: Add clamp function and node:test tests
- owned_files: [src/clamp.ts, test/clamp.test.ts]
- depends_on: []
- covers: [AC-1, AC-2, AC-3, AC-4, AC-5, AC-6, AC-7, AC-8, AC-9]

Notes for the implementer:
- Follow the order in Interfaces: NaN-bound check, then `min > max`, then `<` and `>` comparisons.
- Use the test names given in the acceptance criteria, so the reviewer can map each criterion to a test.

## Risks
- `-0` handling. A natural `Math.min(Math.max(n, min), max)` implementation fails AC-8: `Math.max(-0, 0)` returns `+0`. The spec requires explicit comparisons. The reviewer should check for this.
- NaN `n` is a deliberate choice. The goal only says to throw for NaN bounds, so NaN `n` passes through and returns NaN, like `Math.min` and `Math.max` do. Throwing would be a reasonable alternative. If the lead wants that, AC-6 changes.
- Error message wording is only partly fixed: it must start with `"clamp: "` and name the problem. Tests should check the `RangeError` class and that the message starts with `"clamp: "`, not the full text, so small wording changes don't break them. (`assert.throws` with a RegExp tests it against `String(err)`, which starts `"RangeError: "`, so match `/^RangeError: clamp: /` or check `err.message` in a validation function.)
- Assumption: `clamp` stays out of `src/index.ts`, which is the workflow checker's API barrel. If it should be exported there, that needs another task, or index.ts added to T1's owned_files.
- `eslint.config.js` at the repo root lints the whole repo (`eslint .`), so the new files are picked up with no config change.

