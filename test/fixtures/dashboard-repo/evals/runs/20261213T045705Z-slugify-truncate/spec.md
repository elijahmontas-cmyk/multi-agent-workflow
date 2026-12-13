Status: READY
# Spec: pure slugify and truncate string helpers

## Goal
Goal, word for word: "add two pure string helpers with node:test tests, as two parallel tasks: slugify(s: string): string in src/text/slugify.ts (lowercase, trim, runs of non-alphanumeric characters become one hyphen, no leading or trailing hyphen) with tests in test/slugify.test.ts; and truncate(s: string, max: number): string in src/text/truncate.ts (returns s unchanged if s.length <= max, otherwise the first max - 1 characters plus "…"; throws a RangeError if max < 1) with tests in test/truncate.test.ts."

Project: subscriber-website. Two new modules in a new directory `src/text/`, each with its own `node:test` test file. The two tasks share no files, so they run in parallel.

"Pure" means: no side effects, no I/O, no module state, no logging, and the same inputs always give the same output (or the same error). Neither function changes its arguments.

Out of scope:
- Re-exporting either helper from `src/index.ts`. That barrel is the workflow checker's API, and editing it would add a file outside both tasks' owned_files.
- Runtime type checks for wrong-type arguments. The TypeScript types are the contract (see "Inputs: missing, wrong type, extra" under Interfaces).
- Unicode transliteration or diacritic folding in slugify (for example "é" to "e"), a custom separator, a maximum slug length, or any option object.
- Grapheme- or code-point-aware truncation, a custom ellipsis, or word-boundary truncation.
- Changes to package.json, package-lock.json, tsconfig.json, eslint.config.js, `src/index.ts`, any other existing file under `src/` or `test/`, and anything under `.claude/` or `orchestration/`.

## Interfaces
Both modules: ESM, a single named export, no default export, no imports. Start each file with a one-line `//` header comment saying what the module does (the convention in every existing `src/*.ts`, for example `src/paths.ts`). Two-space indent, double quotes, semicolons.

### `src/text/slugify.ts` (new)
```ts
export function slugify(s: string): string
```
Behaviour, in this order:
1. `s.toLowerCase()`.
2. Replace every run of one or more characters that are not ASCII `a-z` or `0-9` with a single `-`. "Alphanumeric" means exactly `[a-z0-9]` after lowercasing (a regex such as `/[^a-z0-9]+/g`). Whitespace, punctuation, underscores, existing hyphens and every non-ASCII character are separators.
3. Remove a leading `-` and a trailing `-` (after step 2 there is at most one at each end).

"Trim" from the goal is satisfied by steps 2 and 3: leading and trailing whitespace become a hyphen and are then removed. An implementation may also call `.trim()` first; the result is the same.

Decided edge cases:
- Empty input, or input with no ASCII letters or digits (`""`, `"   "`, `"---"`, `"!!!"`, `"日本語"`): returns `""`. It does not throw. Reason: the goal names no error for slugify, and an empty slug is a valid string the caller can check.
- Non-ASCII letters are separators: `slugify("Café au lait")` is `"caf-au-lait"`. Reason: the goal says "alphanumeric" with no Unicode rule; ASCII-only is the usual URL-safe slug and needs no normalization step. Transliteration is out of scope (see Risks).
- Digits are kept: `slugify("Top 10 Tips")` is `"top-10-tips"`.
- Errors: none. slugify never throws for a string input.

### `src/text/truncate.ts` (new)
```ts
export function truncate(s: string, max: number): string
```
Behaviour, in this order:
1. If `!Number.isInteger(max) || max < 1`, throw `new RangeError(...)` whose message starts with `"truncate: "` and includes the value of `max`, for example `"truncate: max must be an integer >= 1, got 0"`. This check runs before `s` is looked at, so `truncate("", 0)` throws.
2. If `s.length <= max`, return `s` unchanged.
3. Otherwise return `s.slice(0, max - 1) + "…"`. The ellipsis is the single character U+2026 (HORIZONTAL ELLIPSIS), not three dots.

Lengths are `String.prototype.length`, that is UTF-16 code units, as the goal's `s.length` says. U+2026 is one code unit, so the result's length is always `<= max`, and exactly `max` when truncated.

Decided edge cases:
- `max < 1` (0, negative): RangeError, from the goal.
- `max` is NaN, `Infinity`, `-Infinity` or a non-integer such as `2.5`: RangeError. Reason: the goal's rule `max < 1` alone lets NaN through (`NaN < 1` is false), and then step 3 would return `"…"` for every input, which is wrong; a fractional `max` makes "the first max - 1 characters" meaningless. Requiring an integer is the narrowest rule that keeps the output length `<= max`. `Infinity` as "no limit" is not asked for.
- `max === 1`: a string of length 0 or 1 is returned unchanged; a longer one returns `"…"`.
- `s` is `""` with a valid `max`: returns `""`.
- `s` that already ends with `"…"` gets no special treatment.
- A surrogate pair (for example an emoji) can be split at the cut. This is the literal `s.length` contract; see Risks.

### Inputs: missing, wrong type, extra
- Missing argument (`slugify()`, `truncate("abc")`): a TypeScript compile error under `npx tsc --noEmit`. No runtime check. Reason: every caller is TypeScript in this repo and the typecheck step is part of verify.sh; QB-C1 forbids handling cases the spec doesn't ask for.
- Wrong type (`slugify(42 as any)`, `truncate("abc", "5" as any)`): a compile error for typed callers; runtime behaviour is undefined and not tested. Reason: same as above.
- Extra arguments (`slugify("a", 1)`): a compile error for typed callers; at runtime JavaScript ignores them. Not tested.
- Extra fields: neither function takes an object, so there are none.

### Test conventions (from `test/paths.test.ts` and the other test files)
- `import { test } from "node:test";` and `import assert from "node:assert/strict";`.
- Import with the explicit `.ts` extension: `import { slugify } from "../src/text/slugify.ts";` and `import { truncate } from "../src/text/truncate.ts";`. This works because tsconfig.json sets `allowImportingTsExtensions` and `verbatimModuleSyntax`, `"include": ["src", "test"]` covers `src/text/`, and `npm test` runs `node --experimental-strip-types --test "test/**/*.test.ts"`, which picks up both new test files.
- To check a RangeError message: `assert.throws(fn, RangeError)` checks the class. For the message, `assert.throws(fn, /^RangeError: truncate: /)` works, because a RegExp is tested against `String(err)`, which starts with `"RangeError: "`. A RegExp of `/^truncate: /` would NOT match. Or use a validation function: `assert.throws(fn, (e) => e instanceof RangeError && e.message.startsWith("truncate: "))`.
- No `.skip`, `.only` or `.todo`.

## Data shapes
No new types, schemas or files besides the four listed in Task split.
- slugify input: any JS string. Output: a string matching `/^([a-z0-9]+(-[a-z0-9]+)*)?$/` (empty, or lowercase ASCII alphanumeric words joined by single hyphens).
- truncate input: any JS string and an integer `max >= 1`. Output: a string with `length <= max`. Error: a built-in `RangeError` with `message` starting `"truncate: "`.

Example values:

| call | result |
|---|---|
| `slugify("Hello World")` | `"hello-world"` |
| `slugify("  Hello World  ")` | `"hello-world"` |
| `slugify("Hello,   World!!")` | `"hello-world"` |
| `slugify("--Already-Slugged--")` | `"already-slugged"` |
| `slugify("snake_case and  tabs\t")` | `"snake-case-and-tabs"` |
| `slugify("Top 10 Tips")` | `"top-10-tips"` |
| `slugify("Café au lait")` | `"caf-au-lait"` |
| `slugify("")` / `slugify("!!!")` | `""` / `""` |
| `truncate("hello", 5)` | `"hello"` |
| `truncate("hello", 10)` | `"hello"` |
| `truncate("hello world", 5)` | `"hell…"` |
| `truncate("hello", 1)` | `"…"` |
| `truncate("h", 1)` | `"h"` |
| `truncate("", 1)` | `""` |
| `truncate("hello", 0)` | throws RangeError |
| `truncate("hello", -3)` | throws RangeError |
| `truncate("", 0)` | throws RangeError |
| `truncate("hello", NaN)` / `(…, 2.5)` / `(…, Infinity)` | throws RangeError |

## Acceptance criteria
- AC-1: `src/text/slugify.ts` has a named export `slugify(s: string): string`, no default export, and no imports. Check: `npx tsc --noEmit` passes and `test/slugify.test.ts` imports `{ slugify }` from `"../src/text/slugify.ts"`; the reviewer reads the module to confirm no default export and no import.
- AC-2: slugify lowercases, and leading/trailing whitespace and separators are removed with no leading or trailing hyphen. Check: `npm test`, tests in `test/slugify.test.ts` named "lowercases input" and "trims and leaves no leading or trailing hyphen" (covering `"  Hello World  "` and `"--Already-Slugged--"`).
- AC-3: Every run of non-`[a-z0-9]` characters becomes exactly one hyphen, digits are kept, and non-ASCII letters are separators. Check: `npm test`, tests "collapses runs of non-alphanumeric characters to one hyphen" (covering `"Hello,   World!!"` and `"snake_case and  tabs\t"`) and "keeps digits and treats non-ASCII as separators" (covering `"Top 10 Tips"` and `"Café au lait"`) in `test/slugify.test.ts`.
- AC-4: Empty input or input with no ASCII alphanumerics returns `""` and does not throw. Check: `npm test`, test "returns empty string when nothing is alphanumeric" in `test/slugify.test.ts`, covering `""`, `"   "` and `"!!!"`.
- AC-5: `src/text/truncate.ts` has a named export `truncate(s: string, max: number): string`, no default export, and no imports. Check: `npx tsc --noEmit` passes and `test/truncate.test.ts` imports `{ truncate }` from `"../src/text/truncate.ts"`; the reviewer reads the module to confirm no default export and no import.
- AC-6: When `s.length <= max`, `s` is returned unchanged (including `s.length === max` and `""`). Check: `npm test`, test "returns s unchanged when it fits" in `test/truncate.test.ts`, covering `("hello", 5)`, `("hello", 10)`, `("h", 1)` and `("", 1)`.
- AC-7: When `s.length > max`, the result is the first `max - 1` characters plus `"…"` (U+2026), with length exactly `max`. Check: `npm test`, tests "truncates to max - 1 characters plus ellipsis" (covering `("hello world", 5)` equals `"hell…"` and its length is 5) and "max of 1 returns just the ellipsis" (covering `("hello", 1)` equals `"…"`) in `test/truncate.test.ts`.
- AC-8: `max < 1`, or `max` not an integer (NaN, Infinity, 2.5), throws a RangeError whose message starts with `"truncate: "`, even when `s` is `""`. Check: `npm test`, tests "throws RangeError when max < 1" (covering `0`, `-3`, and `("", 0)`) and "throws RangeError when max is not an integer" (covering `NaN`, `Infinity`, `2.5`) in `test/truncate.test.ts`, each using `assert.throws(fn, RangeError)` and a message check as in Test conventions.
- AC-9: Lint, typecheck and the full test suite pass, and no existing file changes. Check: `.claude/hooks/verify.sh` (runs `npm run lint`, `npx tsc --noEmit`, `npm test` from `.claude/hooks/verify-commands.sh`), and `git diff --name-only <base>...<branch>` lists only the task's owned_files plus its handoff.

## Task split
### T1: Add slugify helper and node:test tests
- owned_files: [src/text/slugify.ts, test/slugify.test.ts]
- depends_on: []
- covers: [AC-1, AC-2, AC-3, AC-4, AC-9]

### T2: Add truncate helper and node:test tests
- owned_files: [src/text/truncate.ts, test/truncate.test.ts]
- depends_on: []
- covers: [AC-5, AC-6, AC-7, AC-8, AC-9]

Notes for implementers:
- T1 and T2 share no files and can run in parallel. Each creates `src/text/` in its own worktree; git tracks files, not directories, so the two branches merge without conflict.
- Use the test names given in the acceptance criteria exactly, so the reviewer can map each criterion to a test.
- T2: follow the order in Interfaces (the `max` check first). Use the literal `"…"` character (or `"…"`), not `"..."`.

## Risks
- ASCII-only slugify is a decision, not stated by the goal: `"Café"` becomes `"caf"`, and an all-non-Latin title (`"日本語"`) becomes `""`. For subscriber-facing URLs with accented names this may be unwanted. If the lead wants Unicode letters kept or diacritics folded, AC-3 and AC-4 change.
- truncate's integer rule goes beyond the goal's `max < 1`: NaN, ±Infinity and fractional `max` also throw. Chosen because the literal rule returns `"…"` for NaN. If the lead wants `Infinity` to mean "no limit", AC-8 changes.
- truncate counts UTF-16 code units, as the goal's `s.length` says, so it can split a surrogate pair (an emoji) and leave a lone surrogate before the `"…"`. Grapheme-aware truncation is out of scope.
- Test regex trap: `assert.throws(fn, /^truncate: /)` fails, because a RegExp is matched against `String(err)` (`"RangeError: truncate: ..."`). Test conventions gives patterns that work.
- Assumption: neither helper is exported from `src/index.ts`; that would need another task.
- Both tasks cover AC-9, which is checked per task branch by verify.sh; `eslint .` and tsconfig's `"include": ["src", "test"]` already pick up `src/text/` with no config change.
