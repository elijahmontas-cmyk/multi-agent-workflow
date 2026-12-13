Status: READY
# Spec: pure clamp(n, min, max) function

## Goal
Add a pure function `clamp(n, min, max)` in `src/clamp.ts` that returns `n` limited to the closed range `[min, max]`. It throws a `RangeError` when the bounds are invalid: `min > max`, or `min` or `max` is `NaN`. Add `node:test` tests for it in `test/clamp.test.ts`. Project: subscriber-website. One task (T1).

"Pure" means: no side effects, no I/O, no logging, no module state, no imports, and the same inputs always give the same output (or the same error).

Out of scope (files that must not change):
- `src/index.ts`. It is the workflow checker's API barrel; `clamp` is not re-exported there.
- `package.json`, `package-lock.json`, `tsconfig.json`, `eslint.config.js`, everything under `.claude/`, `orchestration/`, `evals/`, `CLAUDE.md`, and every existing file in `src/` and `test/`. Only the two new files are created.
- Runtime type checks for non-number arguments, integer or BigInt variants, open intervals, or any options argument.

## Interfaces
`src/clamp.ts` (new module, ESM, one named export, no default export, no imports):

```ts
export function clamp(n: number, min: number, max: number): number
```

Behaviour, in this order:
1. If `Number.isNaN(min)` or `Number.isNaN(max)`, throw `new RangeError(...)` with a message that starts with `"clamp: "` and names the NaN bound, for example `"clamp: min must not be NaN"` or `"clamp: max must not be NaN"`. If both are NaN, either message is fine.
2. If `min > max`, throw `new RangeError(...)` with a message that starts with `"clamp: "` and includes both values, for example `"clamp: min (5) must not be greater than max (1)"`.
3. If `n < min`, return `min`.
4. If `n > max`, return `max`.
5. Otherwise return `n` unchanged.

Bounds are checked before `n` is looked at, so invalid bounds throw even when `n` is NaN.

Errors: only `RangeError`, only in steps 1 and 2. No other error is thrown deliberately.

Input decisions (QB-S2):
- `n` is NaN (goal leaves this open): return `NaN`, do not throw. Reason: the goal names only min/max NaN as errors; NaN `n` falls through steps 3 to 5 (both comparisons are false) and is returned, matching how `Math.min`/`Math.max` propagate NaN. Throwing would add an error case the goal did not ask for.
- Missing argument (for example `clamp(5, 0)` from untyped JS): not handled at runtime and not tested. Reason: `npx tsc --noEmit` rejects such a call in this TypeScript repo, and the goal asks for a pure numeric function, not input validation. Note that `undefined` is not NaN to `Number.isNaN`, so it would not throw; this is accepted as undefined behaviour.
- Wrong type (string, `null`, BigInt, object): not handled at runtime and not tested, for the same reason. The `number` parameter types are the contract.
- Extra arguments (a fourth argument or more): ignored, as for any JS function. Not tested. Reason: the signature has three parameters and the goal names no options.
- Infinities are valid for all three arguments: `clamp(5, -Infinity, Infinity) === 5`, `clamp(Infinity, 0, 10) === 10`, `clamp(-Infinity, 0, 10) === 0`, `clamp(3, Infinity, Infinity) === Infinity`.
- `min === max` is valid: the result is `min` (or NaN when `n` is NaN).
- `-0` and `+0`: `clamp(0, 0, -0)` and `clamp(0, -0, 0)` do not throw (`0 > -0` is false). An in-range `n` is returned as is, so `Object.is(clamp(-0, 0, 1), -0)` is true. The implementation must use `<` and `>` comparisons, not `Math.min`/`Math.max` (`Math.max(-0, 0)` is `+0`).

Module conventions (from existing `src/` and `test/` files):
- Two-space indent, double quotes, semicolons; a one-line `//` header comment at the top of `src/clamp.ts` saying what it does.
- Tests start with `import { test } from "node:test";`, `import assert from "node:assert/strict";` and `import { clamp } from "../src/clamp.ts";` (the `.ts` extension works because tsconfig sets `allowImportingTsExtensions` and `npm test` runs with `--experimental-strip-types`).

## Data shapes
No new types, schemas or file formats besides the two files.
- Inputs: three JS `number` values (any IEEE-754 double, including NaN, plus and minus Infinity, plus and minus 0).
- Output: a `number`, always one of `n`, `min` or `max` by `Object.is` identity.
- Error: a built-in `RangeError` (`err instanceof RangeError`, `err.name === "RangeError"`) whose `message` starts with `"clamp: "`.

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

Test guidance that works literally (QB-S5): use `assert.throws(() => clamp(5, 10, 0), { name: "RangeError", message: /^clamp: / })`. With an object validator, the RegExp is tested against `err.message`. Do not pass a bare `/^clamp: /` as the second argument: a bare RegExp is tested against `String(err)`, which starts with `"RangeError: "`, so it would fail. (A bare `/^RangeError: clamp: /` also works.)

## Acceptance criteria
- AC-1: `src/clamp.ts` has a named export `clamp(n: number, min: number, max: number): number`, no default export, and no import statements. Check: `npx tsc --noEmit` passes and `test/clamp.test.ts` imports `{ clamp }` from `"../src/clamp.ts"`; the reviewer reads `src/clamp.ts` to confirm no default export and no import.
- AC-2: Values inside the range, including both endpoints, are returned unchanged; values below `min` return `min`; values above `max` return `max`. Check: `npm test`, tests in `test/clamp.test.ts` named "returns n when within range", "returns min when n is below min" and "returns max when n is above max".
- AC-3: `min > max` throws a `RangeError` whose message starts with `"clamp: "`. Check: `npm test`, test "throws RangeError when min > max" in `test/clamp.test.ts`, using `assert.throws(fn, { name: "RangeError", message: /^clamp: / })`.
- AC-4: `min` or `max` being NaN throws a `RangeError` whose message starts with `"clamp: "`, including when `n` is NaN. Check: `npm test`, test "throws RangeError when min or max is NaN" in `test/clamp.test.ts`, covering `(5, NaN, 10)`, `(5, 0, NaN)`, `(5, NaN, NaN)` and `(NaN, NaN, 0)`.
- AC-5: When `min === max`, the result is that value. Check: `npm test`, test "min === max returns that value" in `test/clamp.test.ts`.
- AC-6: `n` being NaN with valid bounds returns NaN and does not throw. Check: `npm test`, test "NaN n returns NaN" in `test/clamp.test.ts`, using `assert.ok(Number.isNaN(clamp(NaN, 0, 10)))`.
- AC-7: Infinities work as `n` and as bounds, as in the Data shapes table. Check: `npm test`, test "handles infinities" in `test/clamp.test.ts`.
- AC-8: The sign of zero is kept for in-range `n` (`Object.is(clamp(-0, 0, 1), -0)`), and `clamp(0, 0, -0)` and `clamp(0, -0, 0)` do not throw. Check: `npm test`, test "preserves -0 and accepts 0/-0 bounds" in `test/clamp.test.ts`, using `assert.ok(Object.is(...))`.
- AC-9: Only `src/clamp.ts` and `test/clamp.test.ts` are added (plus the handoff); no other file changes. Check: `npm run check-workflow -- --final` (diff against the base stays inside owned_files); the reviewer runs `git diff <base>...<branch> --stat`.
- AC-10: Lint, typecheck and the full test suite pass. Check: `.claude/hooks/verify.sh`, which runs `npm run lint`, `npx tsc --noEmit` and `npm test` from `.claude/hooks/verify-commands.sh`.

## Task split
### T1: Add clamp function and node:test tests
- owned_files: [src/clamp.ts, test/clamp.test.ts]
- depends_on: []
- covers: [AC-1, AC-2, AC-3, AC-4, AC-5, AC-6, AC-7, AC-8, AC-9, AC-10]

Notes for the implementer:
- Follow the order in Interfaces: NaN-bound check, then `min > max`, then `<` and `>` comparisons.
- Use the test names given in the acceptance criteria exactly, so the reviewer can map each criterion to a test.
- Use the `assert.throws` form from Data shapes for error tests.

## Risks
- `-0` handling: the natural `Math.min(Math.max(n, min), max)` fails AC-8 because `Math.max(-0, 0)` returns `+0`. The reviewer should check for explicit comparisons.
- NaN `n` returning NaN is a decision, not stated by the goal. If the lead wants it to throw instead, AC-6 and Interfaces step order change; no other AC is affected.
- Error assertions: a bare `/^clamp: /` RegExp in `assert.throws` fails because it is matched against `String(err)`. The spec prescribes the object-validator form; an implementer who deviates may write a failing test.
- Assumption: `clamp` stays out of `src/index.ts`. Exporting it there needs another task or index.ts added to T1's owned_files.
- `eslint.config.js` at the repo root lints the whole repo (`eslint .`, ignoring only `node_modules/` and `.claude/worktrees/`), so the new files are linted with no config change. `npm test` globs `test/**/*.test.ts`, so `test/clamp.test.ts` is picked up automatically.
- Missing or wrong-type arguments are not guarded at runtime (see Interfaces, Input decisions); `clamp(5, undefined, 10)` would return 5 rather than throw. Accepted because TypeScript rejects such calls.
