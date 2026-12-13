Status: READY
# Spec: pure clamp(n, min, max) exported from src/index.ts

## Goal
Add a pure function `clamp(n, min, max)` in `src/clamp.ts` that returns `n` limited to the closed range `[min, max]`, and re-export it from `src/index.ts`. It throws a `RangeError` when the bounds are invalid: `min > max`, or `min` or `max` is `NaN`. Add `node:test` tests in `test/clamp.test.ts`. One task (T1).

"Pure" means: no side effects, no I/O, no module state, no logging, no argument mutation, and the same inputs always give the same output (or the same error).

Repo layout, as found: `src/index.ts` exists. It is the package's barrel and today has a header comment plus nine `export * from "./<module>.ts";` lines (deps, final, issues, paths, review, run, spec, taskGraph, workflow). No module in `src/` exports a name `clamp`, so adding `export * from "./clamp.ts";` causes no export-name collision. `test/index.test.ts` asserts six checker exports exist; adding a line keeps them all.

Out of scope (these files must not change):
- `test/index.test.ts` and every other existing test file. The index re-export is tested in `test/clamp.test.ts` instead.
- Every existing `src/` module other than `src/index.ts`, and in `src/index.ts` every existing line: the change there is one added line only.
- `package.json`, `tsconfig.json`, `eslint.config.js`, `.claude/`, and `orchestration/` (other than this spec).
- Runtime type checks for non-number arguments (see Interfaces, "Inputs the goal leaves open").
- Integer/BigInt variants, open intervals, options objects, or a default export.

## Interfaces
`src/clamp.ts` (new module, ESM, named export only, no default export, no imports):

```ts
export function clamp(n: number, min: number, max: number): number
```

Behaviour, in this order:
1. If `Number.isNaN(min)` or `Number.isNaN(max)`, throw `new RangeError(...)`. Message starts with `"clamp: "` and names the NaN bound, for example `"clamp: min must not be NaN"` / `"clamp: max must not be NaN"`. If both are NaN, either message is fine.
2. If `min > max`, throw `new RangeError(...)`. Message starts with `"clamp: "` and includes both values, for example `"clamp: min (5) must not be greater than max (1)"`.
3. If `n < min`, return `min`.
4. If `n > max`, return `max`.
5. Otherwise return `n` unchanged.

Bounds are checked before `n`, so invalid bounds throw even when `n` is NaN. Use `<` / `>` comparisons, not `Math.min`/`Math.max` (`Math.max(-0, 0)` is `+0`, which breaks the -0 rule below).

`src/index.ts` (changed): add exactly one line, `export * from "./clamp.ts";`, placed first among the `export *` lines to keep them alphabetical. Nothing else in the file changes.

Inputs the goal leaves open, decided:
- `n` is NaN (valid bounds): returns `NaN`, does not throw. Reason: the goal only names NaN bounds as errors; NaN passes through as with `Math.min`/`Math.max`.
- Infinities: valid for all three arguments. `clamp(5, -Infinity, Infinity) === 5`, `clamp(Infinity, 0, 10) === 10`, `clamp(-Infinity, 0, 10) === 0`, `clamp(3, Infinity, Infinity) === Infinity`. Reason: they are ordered numbers, not NaN, and the goal does not exclude them.
- `min === max`: valid; result is `min` (NaN `n` still returns NaN). Reason: `min > max` is false, so the goal does not make it an error.
- `-0` / `+0`: `clamp(0, 0, -0)` and `clamp(0, -0, 0)` do not throw (`0 > -0` is false). An in-range `n` is returned as is: `Object.is(clamp(-0, 0, 1), -0)`. Reason: step 5 returns `n` itself.
- Missing arguments (e.g. `clamp(5)`): rejected by `npx tsc --noEmit` at compile time; no runtime check. Runtime behaviour for JS callers is undefined and not tested. Reason: TypeScript's required `number` parameters are the contract, and the codebase does not add runtime type guards for typed internal APIs.
- Wrong types (string, `null`, `undefined`, BigInt, object): same as missing, a compile error, no runtime check, not tested. Reason as above; a runtime guard would be error handling the goal did not ask for (QB-C1).
- Extra arguments (e.g. `clamp(1, 0, 2, 3)`): compile error in TS; at runtime JS ignores them. No runtime check, not tested. Reason as above.

Module conventions (from existing `src/` and `test/` files): two-space indent, double quotes, semicolons; a one-line `//` header comment at the top of `src/clamp.ts`; tests use `import { test } from "node:test";`, `import assert from "node:assert/strict";`, and explicit `.ts` import paths (`"../src/clamp.ts"`, `"../src/index.ts"`), which work because tsconfig sets `allowImportingTsExtensions` and `npm test` runs with `--experimental-strip-types`.

## Data shapes
No new types, schemas or file formats.
- Inputs: three JS `number` values (any IEEE-754 double, including NaN, plus/minus Infinity, plus/minus 0).
- Output: a `number`, always one of `n`, `min` or `max` by `Object.is` identity.
- Error: a built-in `RangeError` (`err instanceof RangeError`, `err.name === "RangeError"`) whose `message` starts with `"clamp: "`.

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
- AC-1: `src/clamp.ts` has a named export `clamp(n: number, min: number, max: number): number`, no default export, and no import statements. Check: `npx tsc --noEmit` passes and `test/clamp.test.ts` imports `{ clamp }` from `"../src/clamp.ts"`; the reviewer reads `src/clamp.ts` to confirm no default export and no import.
- AC-2: `clamp` is exported from `src/index.ts` and is the same function as in `src/clamp.ts`; the existing checker exports are still there. Check: `npm test`, test "index re-exports clamp" in `test/clamp.test.ts` (imports `* as api from "../src/index.ts"` and asserts `assert.equal(api.clamp, clamp)`), plus the existing test "index exports the checkers" in `test/index.test.ts` still passing; the reviewer confirms the `src/index.ts` diff is one added line.
- AC-3: In-range values (including both endpoints) are returned unchanged; below `min` returns `min`; above `max` returns `max`. Check: `npm test`, tests in `test/clamp.test.ts` named "returns n when within range", "returns min when n is below min" and "returns max when n is above max".
- AC-4: `min > max` throws a `RangeError` whose message starts with `"clamp: "`. Check: `npm test`, test "throws RangeError when min > max" in `test/clamp.test.ts`, written as `assert.throws(() => clamp(5, 10, 0), RangeError)` and `assert.throws(() => clamp(5, 10, 0), { name: "RangeError", message: /^clamp: / })`. (With the object form the RegExp is tested against `err.message`. Do not pass a bare RegExp such as `/^clamp: /` as the second argument: that is tested against `String(err)`, which starts `"RangeError: "`, and would fail.)
- AC-5: `min` or `max` being NaN throws a `RangeError` with a `"clamp: "` message, even when `n` is NaN or the other bound is valid. Check: `npm test`, test "throws RangeError when min or max is NaN" in `test/clamp.test.ts`, covering `(5, NaN, 10)`, `(5, 0, NaN)`, `(5, NaN, NaN)` and `(NaN, NaN, 0)` with the same two `assert.throws` forms as AC-4.
- AC-6: `min === max` returns that value. Check: `npm test`, test "min === max returns that value" in `test/clamp.test.ts`.
- AC-7: NaN `n` with valid bounds returns NaN and does not throw. Check: `npm test`, test "NaN n returns NaN" in `test/clamp.test.ts`, using `assert.ok(Number.isNaN(clamp(NaN, 0, 10)))`.
- AC-8: Infinities work as `n` and as bounds, per the Data shapes table. Check: `npm test`, test "handles infinities" in `test/clamp.test.ts`.
- AC-9: The sign of zero is kept for in-range `n`, and `0`/`-0` bounds do not throw. Check: `npm test`, test "preserves -0 and accepts 0/-0 bounds" in `test/clamp.test.ts`, using `assert.ok(Object.is(clamp(-0, 0, 1), -0))`, `assert.ok(Object.is(clamp(0, -0, 1), 0))` and `assert.doesNotThrow(() => clamp(0, 0, -0))`.
- AC-10: Lint, typecheck and the full test suite pass. Check: `npm run lint`, `npx tsc --noEmit` and `npm test` (the commands in `.claude/hooks/verify-commands.sh`, run by `.claude/hooks/verify.sh`).

## Task split
### T1: Add clamp, re-export it from the index, and test it
- owned_files: [src/clamp.ts, src/index.ts, test/clamp.test.ts]
- depends_on: []
- covers: [AC-1, AC-2, AC-3, AC-4, AC-5, AC-6, AC-7, AC-8, AC-9, AC-10]

Notes for the implementer:
- Follow the step order in Interfaces: NaN-bound check, then `min > max`, then `<` / `>` comparisons.
- Use the exact test names in the acceptance criteria so the reviewer can map each criterion to a test.
- In `src/index.ts`, add only `export * from "./clamp.ts";`; do not reorder or edit other lines.

## Risks
- `-0` handling: a `Math.min(Math.max(n, min), max)` implementation fails AC-9. The reviewer should check that explicit comparisons are used.
- NaN `n` returning NaN is a decision, not stated by the goal. If the lead wants it to throw, AC-7 and the Interfaces edge-case line change.
- `src/index.ts` is the workflow checker's API barrel; adding `clamp` mixes an unrelated utility into it. The goal asks for it explicitly, so it is in scope. Assumption: no future module adds another `clamp` export, which would make `export *` silently drop the ambiguous name (TypeScript reports it as an error, so `npx tsc --noEmit` would catch it).
- Error message wording is only partly fixed (prefix `"clamp: "` plus naming the problem). Tests must not assert the full text.
- `eslint.config.js` exists at the repo root and lints everything except `node_modules/` and `.claude/worktrees/`, so the new files are linted with no config change.
