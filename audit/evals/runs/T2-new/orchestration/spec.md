Status: READY
# Spec: pure slugify and truncate string helpers

## Goal
Add two pure string helpers, each with `node:test` tests, built as two independent tasks that can run in parallel:
1. `slugify(s)` in `src/text/slugify.ts`: lowercases and trims the input, turns each run of non-alphanumeric characters into one hyphen, and removes leading and trailing hyphens. Tests go in `test/slugify.test.ts`.
2. `truncate(s, max)` in `src/text/truncate.ts`: returns `s` unchanged when `s.length <= max`. Otherwise it returns the first `max - 1` characters plus `"…"` (U+2026, one character), so the result is exactly `max` characters long. It throws a `RangeError` when `max < 1`. Tests go in `test/truncate.test.ts`.

"Pure" means: no side effects, no I/O, no module state, and the same inputs always give the same output (or the same error).

Out of scope:
- Re-exporting either helper from `src/index.ts`. That barrel holds the workflow checker's API, and editing it would add a file outside the tasks' owned_files.
- A `src/text/index.ts` barrel. Neither task owns it.
- Unicode-aware slugs (transliteration such as "é" to "e", or keeping non-ASCII letters). "Alphanumeric" means ASCII `a-z` and `0-9` after lowercasing (see Risks).
- Grapheme- or code-point-aware truncation. "Characters" means UTF-16 code units, the same unit as `s.length` (see Risks).
- Options such as a custom separator, a custom ellipsis, a maximum slug length, or word-boundary truncation.
- Runtime type checks for non-string or non-number arguments. TypeScript types are the contract.
- Changes to package.json, tsconfig.json, eslint.config.js, any file in `src/` or `test/` other than the four named above, or anything under `orchestration/` or `.claude/`.

## Interfaces
Both are new ESM modules with a named export only, no default export, and no imports.

### `src/text/slugify.ts`
```ts
export function slugify(s: string): string
```
Behaviour:
1. `s.toLowerCase()`, then `.trim()`.
2. Replace every run of one or more characters not in `[a-z0-9]` with a single `"-"`.
3. Remove any leading and trailing `"-"`.

A reference implementation that meets the spec: `s.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")`. The trim is redundant with step 3 but is kept because the goal names it; it does no harm.

Edge cases, decided:
- Empty string, whitespace only, or only non-alphanumeric characters (for example `"!!!"`, `"---"`): returns `""`. It does not throw. Reason: the goal gives no error case for slugify, and `""` is what the rules produce.
- Existing hyphens and underscores are non-alphanumeric, so `"a--b"` and `"a_b"` become `"a-b"`.
- Digits are kept: `"Top 10 Tips"` becomes `"top-10-tips"`.
- Non-ASCII letters are non-alphanumeric: `"Café Crème"` becomes `"caf-cr-me"`. This is the literal reading of the goal; see Risks.
- Never throws. The output never contains two hyphens in a row, never starts or ends with a hyphen, and contains only `[a-z0-9-]`.

### `src/text/truncate.ts`
```ts
export function truncate(s: string, max: number): string
```
Behaviour, in this order:
1. If `!(max >= 1)`, throw `new RangeError(...)` whose message starts with `"truncate: "` and includes the value, for example `"truncate: max must be at least 1, got 0"`. Writing the test as `!(max >= 1)` rather than `max < 1` makes `NaN` throw as well (decided: a NaN limit is a caller bug, and without this check `truncate("abc", NaN)` would return `"…"`).
2. If `s.length <= max`, return `s` unchanged.
3. Otherwise return `s.slice(0, max - 1) + "…"`.

Edge cases, decided:
- The check on `max` comes first, so `truncate("", 0)` throws even though `""` is short enough.
- `max === 1` and `s.length > 1`: returns `"…"`.
- `s.length === max`: returns `s` unchanged (no ellipsis).
- `max === Infinity`: returns `s` unchanged.
- Non-integer `max` (for example `2.5`) is not validated and not tested; behaviour is whatever steps 2 and 3 give. Reason: the goal only names `max < 1`, and adding an integer check would be an unasked feature (QB-C1).
- Lengths are UTF-16 code units (`s.length`), so a surrogate pair at the cut point can be split. Not handled, see Risks.
- The ellipsis is the single character `"…"` (U+2026), not three dots.

Module conventions (from existing `src/` and `test/` files):
- Two-space indent, double quotes, semicolons.
- A one-line `//` header comment at the top of each module saying what it does (as in `src/paths.ts`).
- Tests import with an explicit `.ts` extension: `import { slugify } from "../src/text/slugify.ts";` and `import { truncate } from "../src/text/truncate.ts";`. This works because tsconfig.json sets `allowImportingTsExtensions` and `verbatimModuleSyntax`, and `npm test` runs with `--experimental-strip-types`.
- Tests use `import { test } from "node:test";` and `import assert from "node:assert/strict";`.
- Test files go directly in `test/` (not `test/text/`), like every existing test. The `npm test` glob `"test/**/*.test.ts"` picks them up.

## Data shapes
No new types or files besides the four named above.
- slugify input: any `string`. Output: a `string` matching `/^([a-z0-9]+(-[a-z0-9]+)*)?$/`.
- truncate input: a `string` and a `number`. Output: a `string` with `length <= max`. When truncated, the output has `length === max` and ends with `"…"`.
- Error (truncate only): a built-in `RangeError`, with `err instanceof RangeError` true and `err.message` starting with `"truncate: "`.

slugify examples:

| call | result |
|---|---|
| `slugify("Hello World")` | `"hello-world"` |
| `slugify("  Hello World  ")` | `"hello-world"` |
| `slugify("Hello, World!")` | `"hello-world"` |
| `slugify("a  --  b")` | `"a-b"` |
| `slugify("snake_case_name")` | `"snake-case-name"` |
| `slugify("--Leading and trailing--")` | `"leading-and-trailing"` |
| `slugify("Top 10 Tips")` | `"top-10-tips"` |
| `slugify("ABC123")` | `"abc123"` |
| `slugify("Café Crème")` | `"caf-cr-me"` |
| `slugify("")` | `""` |
| `slugify("   ")` | `""` |
| `slugify("!!!")` | `""` |

truncate examples:

| call | result |
|---|---|
| `truncate("hello", 10)` | `"hello"` |
| `truncate("hello", 5)` | `"hello"` |
| `truncate("hello world", 5)` | `"hell…"` |
| `truncate("hello", 1)` | `"…"` |
| `truncate("a", 1)` | `"a"` |
| `truncate("", 1)` | `""` |
| `truncate("hello", Infinity)` | `"hello"` |
| `truncate("hello", 0)` | throws RangeError |
| `truncate("hello", -3)` | throws RangeError |
| `truncate("", 0)` | throws RangeError |
| `truncate("hello", NaN)` | throws RangeError |

## Acceptance criteria
- AC-1: `src/text/slugify.ts` has a named export `slugify(s: string): string`, no default export, and no imports. Check: `npx tsc --noEmit` passes and `test/slugify.test.ts` imports `{ slugify }` from `"../src/text/slugify.ts"`. The reviewer reads the module to confirm there is no default export and no import.
- AC-2: slugify lowercases, trims, and collapses each run of non-alphanumeric characters (spaces, punctuation, underscores, hyphens, non-ASCII letters) into one hyphen, keeping digits. Check: `npm test`, tests in `test/slugify.test.ts` named "lowercases and joins words with a hyphen", "collapses runs of non-alphanumeric characters into one hyphen" and "keeps digits", covering the `"Hello World"`, `"Hello, World!"`, `"a  --  b"`, `"snake_case_name"`, `"Top 10 Tips"` and `"Café Crème"` rows of the Data shapes table.
- AC-3: slugify output has no leading or trailing hyphen, including when the input has surrounding whitespace or hyphens. Check: `npm test`, test "strips leading and trailing hyphens and whitespace" in `test/slugify.test.ts`, covering `"  Hello World  "` and `"--Leading and trailing--"`.
- AC-4: slugify returns `""` for empty, whitespace-only and all-symbol input, and does not throw. Check: `npm test`, test "returns an empty string when nothing alphanumeric is left" in `test/slugify.test.ts`, covering `""`, `"   "` and `"!!!"`.
- AC-5: `src/text/truncate.ts` has a named export `truncate(s: string, max: number): string`, no default export, and no imports. Check: `npx tsc --noEmit` passes and `test/truncate.test.ts` imports `{ truncate }` from `"../src/text/truncate.ts"`. The reviewer reads the module to confirm there is no default export and no import.
- AC-6: truncate returns `s` unchanged when `s.length <= max`, including `s.length === max`, `""`, and `max === Infinity`. Check: `npm test`, test "returns s unchanged when it fits" in `test/truncate.test.ts`, covering `("hello", 10)`, `("hello", 5)`, `("a", 1)`, `("", 1)` and `("hello", Infinity)`.
- AC-7: When `s.length > max`, truncate returns the first `max - 1` characters plus `"…"` (U+2026), so the result length equals `max`. Check: `npm test`, tests "truncates to max - 1 characters plus an ellipsis" (`("hello world", 5)` gives `"hell…"`, and its `length` is 5) and "max of 1 returns just the ellipsis" (`("hello", 1)` gives `"…"`) in `test/truncate.test.ts`.
- AC-8: truncate throws a `RangeError` whose message starts with `"truncate: "` when `max < 1` or `max` is NaN, checked before the length, so `("", 0)` throws too. Check: `npm test`, test "throws RangeError when max is less than 1" in `test/truncate.test.ts`, covering `("hello", 0)`, `("hello", -3)`, `("", 0)` and `("hello", NaN)`. Write each as `assert.throws(() => truncate(...), (err) => err instanceof RangeError && err.message.startsWith("truncate: "))`, or with the RegExp `/^RangeError: truncate: /`. Do not use `/^truncate: /`: `assert.throws` tests a RegExp against `String(err)`, which starts with `"RangeError: "`. With strict TypeScript the validator's `err` is `unknown`, so the `instanceof` check must come before `.message`, as written.
- AC-9: Lint, typecheck and the full test suite pass. Check: `npm run lint`, `npx tsc --noEmit` and `npm test`, the commands in `.claude/hooks/verify-commands.sh`.

## Task split
### T1: Add slugify helper and node:test tests
- owned_files: [src/text/slugify.ts, test/slugify.test.ts]
- depends_on: []
- covers: [AC-1, AC-2, AC-3, AC-4, AC-9]

Notes for the implementer:
- Use the test names given in AC-2 to AC-4, so the reviewer can map each criterion to a test.
- Create the `src/text/` directory if it does not exist yet; T2 may create it at the same time in its own worktree, which is not a conflict because no file in it is shared.

### T2: Add truncate helper and node:test tests
- owned_files: [src/text/truncate.ts, test/truncate.test.ts]
- depends_on: []
- covers: [AC-5, AC-6, AC-7, AC-8, AC-9]

Notes for the implementer:
- Follow the order in Interfaces: the `!(max >= 1)` check first, then the length check, then slice plus `"…"`.
- Use the test names given in AC-6 to AC-8.
- Write the ellipsis as the literal `"…"` or `"…"`, not `"..."`.

## Risks
- Unicode in slugify. The goal says "non-alphanumeric", which this spec reads as ASCII `[a-z0-9]`, so accented and non-Latin letters are dropped (`"Café"` gives `"caf"`, and an all-Cyrillic or all-CJK title gives `""`). For subscriber-facing URLs this may be unwanted. A Unicode-aware version (`/[^\p{L}\p{N}]+/gu`, or NFKD plus stripping combining marks) would change AC-2 and the Data shapes table. If the lead wants that, amend before implementation starts.
- truncate counts UTF-16 code units, as the goal's `s.length` implies, so it can split an emoji or other surrogate pair at the cut, leaving a lone surrogate before the `"…"`. Accepted for now and not tested. A code-point-aware version would also change what "length" means in AC-6 and AC-7.
- Decisions beyond the goal's literal wording: NaN `max` throws (via `!(max >= 1)`), the `max` check comes before the length check, and non-integer `max` is left unvalidated. If the lead disagrees with any of these, AC-8 changes.
- Error-message tests: the RegExp form must be `/^RangeError: truncate: /`, not `/^truncate: /` (QB-S5); AC-8 spells this out.
- Both tasks create files in the new `src/text/` directory. They share no file, so `npm run check-workflow` sees no owned_files overlap and the merges should not conflict. Both cover AC-9, which is checked again after both are merged.
- `eslint.config.js` at the repo root lints the whole repo (`eslint .`, ignoring only `node_modules/` and `.claude/worktrees/`), so the new files are linted with no config change. tsconfig.json includes `src` and `test`, so `src/text/` is typechecked too.
