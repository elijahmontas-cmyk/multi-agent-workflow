Status: READY
# Spec: pure slugify and truncate string helpers

## Goal
Add two pure string helpers, each in its own new module with its own `node:test` file, built as two independent tasks that can run in parallel:
- `slugify(s)` in `src/text/slugify.ts`: turns a string into a URL slug (lowercase ASCII letters and digits joined by single hyphens, no hyphen at either end). Tests in `test/slugify.test.ts`.
- `truncate(s, max)` in `src/text/truncate.ts`: shortens a string to at most `max` characters, ending in `"…"` (U+2026) when it was cut. Throws `RangeError` for invalid `max`. Tests in `test/truncate.test.ts`.

"Pure" means: no side effects, no I/O, no module state, no logging, the argument is not changed, and the same inputs always give the same output (or the same error).

Out of scope (files that must not change):
- `src/index.ts`. It is the workflow checker's API barrel; neither helper is re-exported there.
- No `src/text/index.ts` barrel or any other new file beyond the four named in Task split.
- No changes to package.json, tsconfig.json, eslint.config.js, `.claude/`, existing `src/` or `test/` files.
- No runtime type checks for non-string `s` or non-number `max`. The TypeScript signatures are the contract (`npx tsc --noEmit` rejects wrong types in this repo); calling from untyped JS with a wrong type has undefined behaviour and is not tested. Reason: the goal names only typed inputs, and QB-C1/QB-C4 forbid error handling for cases that can't happen in typed callers.
- No options (custom separator, custom ellipsis, word-boundary truncation, Unicode transliteration).
- Both functions take exactly the parameters named. There are no option objects, so "extra fields" cannot occur; extra positional arguments from JS callers are ignored by JS semantics and are not tested.

## Interfaces
Both modules: ESM, named export only, no default export, no imports. A one-line `//` header comment at the top saying what the module does (convention of existing `src/*.ts`, e.g. `src/spec.ts` line 1). Two-space indent, double quotes, semicolons.

### `src/text/slugify.ts`
```ts
export function slugify(s: string): string
```
Behaviour, in this order:
1. `s.toLowerCase()`.
2. Trim (`.trim()`). Whitespace is also non-alphanumeric, so steps 3 and 4 would remove it anyway; keep the trim to match the goal's wording.
3. Replace every run of one or more characters that are not `a`-`z` or `0`-`9` with a single `"-"`: `.replace(/[^a-z0-9]+/g, "-")`.
4. Remove a leading and a trailing hyphen: `.replace(/^-|-$/g, "")`. After step 3 there is at most one at each end.
5. Return the result.

Never throws. Edge cases, decided:
- "Alphanumeric" means ASCII `a-z` and `0-9` only (after lowercasing). Non-ASCII letters and digits (`é`, `ü`, `ß`, CJK, Arabic digits) are separators, so `slugify("Café")` is `"caf"` and `slugify("über cool")` is `"ber-cool"`. Reason: the output is meant for URLs, ASCII-only slugs need no percent-encoding, and transliteration is out of scope. See Risks.
- Underscore is not alphanumeric, so `"a_b"` becomes `"a-b"`.
- Input that is empty, all whitespace, or has no ASCII alphanumerics returns `""` (not `"-"`).
- Existing hyphens are treated like any other separator: `"a--b"` becomes `"a-b"`, `"-a-"` becomes `"a"`.

### `src/text/truncate.ts`
```ts
export function truncate(s: string, max: number): string
```
Behaviour, in this order:
1. If `!(max >= 1)`, throw `new RangeError(...)`. This catches `max < 1` (the goal's rule) and also `NaN`. The message must start with `"truncate: "` and include the value, for example `` `truncate: max must be >= 1, got ${max}` ``.
2. If `s.length <= max`, return `s` unchanged.
3. Otherwise return `s.slice(0, max - 1) + "…"`.

Edge cases, decided:
- `max` is `NaN`: throws `RangeError`. Reason: `NaN < 1` is false, so a literal `max < 1` check would let it through and step 3 would return `"…"` for every non-empty string, which is never a useful result. Throwing matches the goal's intent that an unusable `max` is an error.
- `max` is `Infinity`: valid; step 2 always returns `s`.
- `max` is not an integer (e.g. `3.5`): valid, not rounded explicitly. Step 2 compares as is; step 3 relies on `slice` truncating `max - 1` toward zero. So `truncate("abcdef", 3.5)` is `"ab…"` (length 3) and `truncate("abc", 3.5)` is `"abc"`. The result length never exceeds `max`. Reason: the goal only names `max < 1` as an error; adding an integer check would add an unasked rule.
- `max === 1` and `s.length > 1`: returns `"…"` alone (zero kept characters plus the ellipsis).
- `s` is `""`: returns `""` for any valid `max`.
- `s.length === max`: returned unchanged (no ellipsis).
- Length is `String.prototype.length`, i.e. UTF-16 code units, as the goal says. `"…"` (U+2026) is one code unit, so the result's `.length` is always `<= max`. A surrogate pair (e.g. an emoji) at the cut point may be split; this is accepted (see Risks).
- The ellipsis is the single character U+2026 `"…"`, not three dots `"..."`.

### Test conventions (from `test/paths.test.ts` and the other tests)
- `import { test } from "node:test";` and `import assert from "node:assert/strict";`
- Import with an explicit `.ts` extension and the `text/` subdirectory: `import { slugify } from "../src/text/slugify.ts";` and `import { truncate } from "../src/text/truncate.ts";`. This works because tsconfig.json sets `allowImportingTsExtensions` and `npm test` runs node with `--experimental-strip-types`.
- `npm test` runs `node --test "test/**/*.test.ts"`, so the two new test files are picked up with no config change. tsconfig `include` covers `src` and `test` recursively, and `eslint .` lints everything, so `src/text/` needs no config change either.
- To check a RangeError and its message prefix, use `assert.throws(() => truncate("abc", 0), { name: "RangeError", message: /^truncate: / })` (an object validator tests `err.message`), or `assert.throws(fn, RangeError)` for the class alone. Do not pass `/^truncate: /` as the second argument on its own: a bare RegExp is tested against `String(err)`, which starts with `"RangeError: "`, so it would not match.

## Data shapes
No new types. Inputs and outputs are plain JS `string` and `number` values.

slugify examples:

| call | result |
|---|---|
| `slugify("Hello World")` | `"hello-world"` |
| `slugify("  Hello, World!  ")` | `"hello-world"` |
| `slugify("a  --  b__c")` | `"a-b-c"` |
| `slugify("--Already-Slugged--")` | `"already-slugged"` |
| `slugify("Version 2.0.1")` | `"version-2-0-1"` |
| `slugify("ABC123")` | `"abc123"` |
| `slugify("Café")` | `"caf"` |
| `slugify("über cool")` | `"ber-cool"` |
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
| `truncate("abcdef", 3.5)` | `"ab…"` |
| `truncate("abc", Infinity)` | `"abc"` |
| `truncate("abc", 0)` | throws RangeError |
| `truncate("abc", -1)` | throws RangeError |
| `truncate("abc", 0.5)` | throws RangeError |
| `truncate("abc", NaN)` | throws RangeError |

Error shape: a built-in `RangeError` (`err instanceof RangeError`, `err.name === "RangeError"`) whose `message` starts with `"truncate: "`.

## Acceptance criteria
- AC-1: `src/text/slugify.ts` has a named export `slugify(s: string): string`, no default export, and no imports. Check: `npx tsc --noEmit` passes and `test/slugify.test.ts` imports `{ slugify }` from `"../src/text/slugify.ts"`; the reviewer reads the module to confirm no default export and no import.
- AC-2: slugify lowercases and joins words with single hyphens. Check: `npm test`, test "lowercases and hyphenates words" in `test/slugify.test.ts`, asserting `"Hello World"` -> `"hello-world"` and `"ABC123"` -> `"abc123"`.
- AC-3: slugify collapses each run of non-alphanumeric characters (spaces, punctuation, underscores, existing hyphens) into one hyphen. Check: `npm test`, test "collapses runs of non-alphanumerics into one hyphen" in `test/slugify.test.ts`, asserting `"a  --  b__c"` -> `"a-b-c"` and `"Version 2.0.1"` -> `"version-2-0-1"`.
- AC-4: slugify output has no leading or trailing hyphen, including after trimming whitespace. Check: `npm test`, test "trims and strips leading and trailing hyphens" in `test/slugify.test.ts`, asserting `"  Hello, World!  "` -> `"hello-world"` and `"--Already-Slugged--"` -> `"already-slugged"`.
- AC-5: slugify returns `""` for input with no ASCII alphanumerics. Check: `npm test`, test "returns empty string when nothing is alphanumeric" in `test/slugify.test.ts`, asserting `""`, `"   "` and `"!!!"` each give `""`.
- AC-6: slugify treats non-ASCII letters as separators. Check: `npm test`, test "treats non-ASCII characters as separators" in `test/slugify.test.ts`, asserting `"Café"` -> `"caf"` and `"über cool"` -> `"ber-cool"`.
- AC-7: `src/text/truncate.ts` has a named export `truncate(s: string, max: number): string`, no default export, and no imports. Check: `npx tsc --noEmit` passes and `test/truncate.test.ts` imports `{ truncate }` from `"../src/text/truncate.ts"`; the reviewer reads the module to confirm no default export and no import.
- AC-8: truncate returns `s` unchanged when `s.length <= max`, including equal length, empty `s` and `Infinity`. Check: `npm test`, test "returns s unchanged when it fits" in `test/truncate.test.ts`, asserting `("hello", 10)`, `("hello", 5)`, `("", 1)`, `("a", 1)` and `("abc", Infinity)` from the Data shapes table.
- AC-9: truncate returns the first `max - 1` characters plus `"…"` when `s.length > max`, and the result's length equals `max` for integer `max`. Check: `npm test`, test "cuts to max - 1 characters plus an ellipsis" in `test/truncate.test.ts`, asserting `("hello world", 5)` -> `"hell…"` with `.length === 5`, `("hello", 1)` -> `"…"`, and `("abcdef", 3.5)` -> `"ab…"`.
- AC-10: truncate throws a `RangeError` whose message starts with `"truncate: "` when `max < 1` or `max` is `NaN`. Check: `npm test`, test "throws RangeError when max < 1 or NaN" in `test/truncate.test.ts`, using `assert.throws(fn, { name: "RangeError", message: /^truncate: / })` for `max` = `0`, `-1`, `0.5` and `NaN`.
- AC-11: Lint, typecheck and the full test suite pass. Check: `npm run lint`, `npx tsc --noEmit` and `npm test`, the commands in `.claude/hooks/verify-commands.sh`.

## Task split
### T1: Add slugify and its node:test tests
- owned_files: [src/text/slugify.ts, test/slugify.test.ts]
- depends_on: []
- covers: [AC-1, AC-2, AC-3, AC-4, AC-5, AC-6, AC-11]

### T2: Add truncate and its node:test tests
- owned_files: [src/text/truncate.ts, test/truncate.test.ts]
- depends_on: []
- covers: [AC-7, AC-8, AC-9, AC-10, AC-11]

Notes for implementers:
- T1 and T2 share no files and can run in parallel. Both write a file into the new directory `src/text/`; neither owns the directory itself.
- Use the exact test names given in the acceptance criteria so the reviewer can map each criterion to a test.
- AC-11 is shared: each task must leave lint, typecheck and the full suite passing on its own branch.

## Risks
- "Alphanumeric" is ambiguous. This spec decides ASCII-only (`[a-z0-9]`), so accented and non-Latin text loses letters (`"Café"` -> `"caf"`, all-CJK input -> `""`). A Unicode-aware reading (`/[^\p{L}\p{N}]+/gu`) is a reasonable alternative; if the lead wants it, AC-6 and the slugify table change. Related: `toLowerCase()` of `"İ"` gives `"i"` plus a combining dot, which then becomes a separator (`"İstanbul"` -> `"i-stanbul"`); accepted and not tested.
- truncate rejects `NaN` in addition to the goal's `max < 1`; this is a decision beyond the literal goal text (reason in Interfaces). Non-integer `max` is accepted and relies on `slice` truncation. If the lead prefers integer-only `max`, AC-9 and AC-10 change.
- truncate counts UTF-16 code units, so it can split a surrogate pair and leave a lone surrogate before `"…"`. Accepted because the goal defines the rule with `s.length`.
- Both tasks cover AC-11 on separate branches; after both merge the suite must still pass, so the lead should re-run verify after merging.
- Assumption: neither helper is exported from `src/index.ts`. If it should be, that needs a separate task that owns `src/index.ts`.
