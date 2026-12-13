Status: READY
# Spec: pure clamp(n, min, max) function

## Goal
Goal, word for word: "add a pure function clamp(n, min, max) in src/clamp.ts that returns n limited to [min, max] and throws a RangeError when min > max or when min or max is NaN, with node:test tests in test/clamp.test.ts. Keep it to a single task."

Add a pure function `clamp(n, min, max)` in the new file `src/clamp.ts` that returns `n` limited to the closed range `[min, max]`. It throws a `RangeError` when the bounds are invalid: `min > max`, or `min` or `max` is `NaN`. Add `node:test` tests in the new file `test/clamp.test.ts`. One task (T1).

"Pure" means: no side effects, no I/O, no logging, no module-level state, no argument is changed, and the same inputs always give the same output (or the same error).

Out of scope (these files must not change):
- `src/index.ts`. It is the workflow checker's API barrel; `clamp` is not re-exported there.
- `package.json`, `package-lock.json`, `tsconfig.json`, `eslint.config.js`, `.claude/`, `orchestration/` (other than the implementer's handoff), and every other existing file in `src/` and `test/`.
- Runtime type checks for non-number arguments (see "Inputs: missing, wrong type, extra" below).
- Integer or BigInt variants, open intervals, options objects, or a curried form.

## Interfaces
`src/clamp.ts` (new ESM module, one named export, no default export, no imports):

```ts
export function clamp(n: number, min: number, max: number): number
```

Behaviour, in this order:
1. If `Number.isNaN(min)` or `Number.isNaN(max)`, throw `new RangeError(...)`. The message starts with `"clamp: "` and names the NaN bound, for example `"clamp: min must not be NaN"` or `"clamp: max must not be NaN"`. If both are NaN, either message is fine.
2. If `min > max`, throw `new RangeError(...)`. The message starts with `"clamp: "` and includes both values, for example `"clamp: min (5) must not be greater than max (1)"`.
3. If `n < min`, return `min`.
4. If `n > max`, return `max`.
5. Otherwise return `n` unchanged.

The bounds are checked before `n` is looked at, so invalid bounds throw even when `n` is NaN.

Errors: only `RangeError`, only for the two bound conditions above. No other error is thrown for `number` inputs.

Edge cases, decided:
- `n` is NaN (valid bounds): return `NaN`, do not throw. Reason: the goal names only `min`/`max` NaN as errors; with steps 3 to 5 both comparisons are false, so `n` passes through, matching how `Math.min`/`Math.max` propagate NaN. Throwing would add an error the goal did not ask for.
- `min === max`: valid (the range `[x, x]` is not empty, and `min > max` is false). The result is always that value, except NaN `n`, which returns NaN.
- Infinities are valid for all three arguments: `clamp(5, -Infinity, Infinity) === 5`, `clamp(Infinity, 0, 10) === 10`, `clamp(-Infinity, 0, 10) === 0`, `clamp(3, Infinity, Infinity) === Infinity`. Reason: they are ordered numbers, not NaN.
- `-0` and `+0`: `clamp(0, 0, -0)` and `clamp(0, -0, 0)` do not throw (`0 > -0` is false). An in-range `n` is returned as is, so `Object.is(clamp(-0, 0, 1), -0)` is true. Use `<` and `>`, not `Math.min`/`Math.max`, because `Math.max(-0, 0)` returns `+0`.

Inputs: missing, wrong type, extra (decided):
- Missing argument: a TypeScript compile error (`npx tsc --noEmit` fails at the call site). No runtime check; behaviour at runtime for `undefined` is unspecified and not tested. Reason: the signature is the contract, the function is internal (not an HTTP or form boundary, and it handles no subscriber data, so QB-C7's boundary check does not apply), and adding checks would be error handling the goal did not ask for (QB-C1).
- Wrong type (string, `null`, BigInt, object): a TypeScript compile error; no runtime check, unspecified, not tested. Same reason.
- Extra arguments: a TypeScript compile error ("Expected 3 arguments"); at runtime they are ignored by JavaScript. Not tested.

## Data shapes
No new types, schemas or files besides the two modules.
- Inputs: three JS `number` values (any IEEE-754 double, including NaN, plus and minus Infinity, plus and minus 0).
- Output: a `number` that is always one of `n`, `min` or `max` (by `Object.is`).
- Error: a built-in `RangeError` (`err instanceof RangeError`, `err.name === "RangeError"`) whose `message` starts with `"clamp: "`.

| call | result |
|---|---|
| `clamp(5, 0, 10)` | `5` |
| `clamp(-3, 0, 10)` | `0` |
| `clamp(42, 0, 10)` | `10` |
| `clamp(0, 0, 10)` / `clamp(10, 0, 10)` | `0` / `10` |
| `clamp(1.5, 1.25, 1.75)` | `1.5` |
| `clamp(7, 3, 3)` / `clamp(-1, 3, 3)` / `clamp(3, 3, 3)` | `3` |
| `clamp(NaN, 0, 10)` | `NaN` |
| `clamp(NaN, 3, 3)` | `NaN` |
| `clamp(Infinity, 0, 10)` | `10` |
| `clamp(5, -Infinity, Infinity)` | `5` |
| `clamp(-0, 0, 1)` | `-0` |
| `clamp(5, 10, 0)` | throws RangeError |
| `clamp(5, NaN, 10)` | throws RangeError |
| `clamp(5, 0, NaN)` | throws RangeError |
| `clamp(5, NaN, NaN)` | throws RangeError |
| `clamp(NaN, NaN, 0)` | throws RangeError |
| `clamp(NaN, 10, 0)` | throws RangeError |

Module conventions (from existing `src/` and `test/` files, e.g. `src/paths.ts`, `test/paths.test.ts`):
- Two-space indent, double quotes, semicolons.
- A one-line `//` header comment at the top of `src/clamp.ts` saying what the module is for.
- Tests start with `import { test } from "node:test";`, `import assert from "node:assert/strict";`, and `import { clamp } from "../src/clamp.ts";` (explicit `.ts` works because tsconfig sets `allowImportingTsExtensions`, and `npm test` runs `node --experimental-strip-types --test "test/**/*.test.ts"`, which picks up the new file).

Test guidance that works as written (QB-S5):
- Error class: `assert.throws(() => clamp(5, 10, 0), RangeError)`.
- Message prefix: `assert.throws(() => clamp(5, 10, 0), { name: "RangeError", message: /^clamp: / })`. With an object, the RegExp is tested against `err.message`. Do not write `assert.throws(fn, /^clamp: /)`: a bare RegExp is tested against `String(err)`, which starts `"RangeError: "`, so it would fail. If a bare RegExp is wanted, use `/^RangeError: clamp: /`.
- NaN result: `assert.ok(Number.isNaN(clamp(NaN, 0, 10)))`.
- Sign of zero: `assert.ok(Object.is(clamp(-0, 0, 1), -0))`.

## Acceptance criteria
- AC-1: `src/clamp.ts` has a named export `clamp(n: number, min: number, max: number): number`, no default export, and no imports. Check: `npx tsc --noEmit` passes and `test/clamp.test.ts` imports `{ clamp }` from `"../src/clamp.ts"`; the reviewer reads `src/clamp.ts` to confirm no default export and no `import`.
- AC-2: Values inside the range, endpoints included, are returned unchanged; values below `min` return `min`; values above `max` return `max`. Check: `npm test`, tests in `test/clamp.test.ts` named "returns n when within range", "returns min when n is below min" and "returns max when n is above max".
- AC-3: `min > max` throws a `RangeError` whose message starts with `"clamp: "`. Check: `npm test`, test "throws RangeError when min > max" in `test/clamp.test.ts`, covering `(5, 10, 0)` and `(NaN, 10, 0)`, with `assert.throws(fn, { name: "RangeError", message: /^clamp: / })`.
- AC-4: `min` or `max` being NaN throws a `RangeError` whose message starts with `"clamp: "`, even when `n` is NaN. Check: `npm test`, test "throws RangeError when min or max is NaN" in `test/clamp.test.ts`, covering `(5, NaN, 10)`, `(5, 0, NaN)`, `(5, NaN, NaN)` and `(NaN, NaN, 0)`.
- AC-5: When `min === max`, the result is that value for any non-NaN `n` (below, equal, above). Check: `npm test`, test "min === max returns that value" in `test/clamp.test.ts`, covering `(7, 3, 3)`, `(-1, 3, 3)` and `(3, 3, 3)`.
- AC-6: `n` being NaN with valid bounds returns NaN and does not throw. Check: `npm test`, test "NaN n returns NaN" in `test/clamp.test.ts`, covering `(NaN, 0, 10)` and `(NaN, 3, 3)` with `assert.ok(Number.isNaN(...))`.
- AC-7: Infinities work as `n` and as bounds, as in the Data shapes table. Check: `npm test`, test "handles infinities" in `test/clamp.test.ts`.
- AC-8: The sign of zero is kept for an in-range `n`, and `clamp(0, 0, -0)` does not throw. Check: `npm test`, test "preserves -0 and accepts 0/-0 bounds" in `test/clamp.test.ts`, using `assert.ok(Object.is(clamp(-0, 0, 1), -0))` and `assert.doesNotThrow(() => clamp(0, 0, -0))`.
- AC-9: Lint, typecheck and the whole test suite pass, and no file outside owned_files changes. Check: `.claude/hooks/verify.sh` (runs `npm run lint`, `npx tsc --noEmit`, `npm test` from `.claude/hooks/verify-commands.sh`), and `npm run check-workflow -- --final` for the diff staying inside owned_files.

## Task split
### T1: Add clamp function and node:test tests
- owned_files: [src/clamp.ts, test/clamp.test.ts]
- depends_on: []
- covers: [AC-1, AC-2, AC-3, AC-4, AC-5, AC-6, AC-7, AC-8, AC-9]

Notes for the implementer:
- Follow the order in Interfaces: NaN-bound check, then `min > max`, then `<` and `>` comparisons.
- Use the exact test names in the acceptance criteria so the reviewer can map each criterion to a test.
- Do not add runtime type checks or tests for missing or non-number arguments; they are out of scope (see Interfaces).

## Risks
- `-0` handling: the common `Math.min(Math.max(n, min), max)` fails AC-8 because `Math.max(-0, 0)` is `+0`. The reviewer should check for explicit comparisons.
- NaN `n` returning NaN is a decision, not something the goal states. If the lead wants it to throw, AC-6 and step order change.
- Test regex trap: a bare `/^clamp: /` passed to `assert.throws` fails because it is matched against `String(err)`. The spec gives the object form; the reviewer should check the tests use it (or `/^RangeError: clamp: /`).
- Assumption: no runtime validation for missing or wrong-typed arguments, relying on TypeScript. A caller in plain JavaScript or with `any` could pass `undefined` and get unspecified results. If `clamp` is later used at a boundary with untrusted input, that caller must validate first.
- `eslint.config.js` at the repo root runs `eslint .` with ignores only for `node_modules/` and `.claude/worktrees/`, so both new files are linted with no config change.
