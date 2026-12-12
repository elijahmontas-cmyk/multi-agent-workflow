Status: READY
# Spec: slugify and truncate string helpers

## Goal
Add two pure, dependency-free string helpers under `src/text/`, each with its own node:test file:

- `slugify` turns arbitrary text into a URL-safe lowercase slug.
- `truncate` shortens text to at most `max` characters, marking the cut with "…" (U+2026).

Both are pure functions: no I/O, no globals, no mutation, same output for the same input.

Out of scope: Unicode transliteration (e.g. "é" to "e"), grapheme-aware truncation, re-exporting the helpers from `src/index.ts`, CLI wiring, and changes to any existing file. Each task creates only its two new files.

## Interfaces
Conventions (from package.json and tsconfig.json): ESM (`"type": "module"`), TypeScript run directly by Node with `--experimental-strip-types`, `module`/`moduleResolution` NodeNext, `strict`, `verbatimModuleSyntax`, `allowImportingTsExtensions`. Use named exports only (no default export). Tests import with the `.ts` extension and a relative path, like the existing tests: `import { slugify } from "../src/text/slugify.ts";`. Tests use `import { test } from "node:test";` and `import assert from "node:assert/strict";`. Because Node strips types rather than compiling, use only erasable TypeScript syntax (no enums, namespaces or parameter properties).

### `src/text/slugify.ts`
```ts
export function slugify(s: string): string
```
Algorithm, in this order:
1. `s.toLowerCase()`
2. `.trim()`
3. Replace every run of one or more characters outside ASCII `[a-z0-9]` with a single `-` (regex `/[^a-z0-9]+/g`).
4. Remove a leading and a trailing `-` (regex `/^-+|-+$/g`).

Errors: none. Never throws for any string input.

Resolved edge cases:
- "Alphanumeric" means ASCII `[a-z0-9]` after lowercasing. Non-ASCII letters and digits (e.g. "é", "ß", "٣", emoji) count as separators: `"Café au lait"` gives `"caf-au-lait"`.
- Underscores and existing hyphens are separators too, and runs of them collapse: `"a__b--c"` gives `"a-b-c"`.
- Empty input, whitespace-only input, and input with no ASCII alphanumerics all give `""`.
- The result never contains `--`, never starts or ends with `-`, and matches `/^([a-z0-9]+(-[a-z0-9]+)*)?$/`.
- Idempotent: `slugify(slugify(x)) === slugify(x)`.

### `src/text/truncate.ts`
```ts
export function truncate(s: string, max: number): string
```
Behaviour:
1. Validate first: if `!Number.isInteger(max) || max < 1`, throw `new RangeError(...)`. The message must mention `max`; its exact text is not part of the contract. Validation runs even when `s` is short enough to return unchanged.
2. If `s.length <= max`, return `s` unchanged.
3. Otherwise return `s.slice(0, max - 1) + "…"`.

Errors: `RangeError` when `max` is not an integer (including `NaN`, `Infinity`, `-Infinity`, `2.5`) or `max < 1` (including `0` and negatives).

Resolved edge cases:
- Non-integer `max` is rejected with `RangeError` instead of being floored, so callers find the bug.
- Length is measured in UTF-16 code units (`String.prototype.length`), as the goal states. A cut can split a surrogate pair; this is accepted and not tested beyond the length guarantee.
- When truncation happens the result length is exactly `max`; `max === 1` gives `"…"`.
- `truncate("", n)` returns `""` for any valid `n`.
- Exactly at the limit is not truncated: `truncate("hello", 5)` returns `"hello"`.

## Data shapes
No new types, schemas or files beyond the source and test files. Example values:

| call | result |
|---|---|
| `slugify("Hello World")` | `"hello-world"` |
| `slugify("  Hello,   World!  ")` | `"hello-world"` |
| `slugify("--Foo__Bar--")` | `"foo-bar"` |
| `slugify("Version 2.0 Release")` | `"version-2-0-release"` |
| `slugify("Café au lait")` | `"caf-au-lait"` |
| `slugify("")` | `""` |
| `slugify("!!!")` | `""` |
| `truncate("hello", 10)` | `"hello"` |
| `truncate("hello", 5)` | `"hello"` |
| `truncate("hello world", 5)` | `"hell…"` |
| `truncate("hello", 1)` | `"…"` |
| `truncate("", 3)` | `""` |
| `truncate("hi", 0)` | throws `RangeError` |
| `truncate("hi", -1)` | throws `RangeError` |
| `truncate("hi", 2.5)` | throws `RangeError` |
| `truncate("hi", NaN)` | throws `RangeError` |

## Acceptance criteria
- AC-1: `slugify` lowercases, trims, and collapses each run of non-`[a-z0-9]` characters (spaces, punctuation, underscores, hyphens, non-ASCII) into one `-`, e.g. "Hello World" -> "hello-world", "a__b--c" -> "a-b-c", "Café au lait" -> "caf-au-lait". Check: `npm test` runs `test/slugify.test.ts`, with tests for each of those examples.
- AC-2: `slugify` output never has a leading or trailing hyphen, and input that is empty, whitespace-only or has no ASCII alphanumerics gives "" ("--Foo__Bar--" -> "foo-bar", "" -> "", "!!!" -> ""). Check: `npm test`, `test/slugify.test.ts`.
- AC-3: `truncate` returns `s` unchanged when `s.length <= max` (including exactly at the limit and the empty string), and otherwise returns the first `max - 1` characters plus "…", so the result length is `max` ("hello world", 5 -> "hell…"; "hello", 1 -> "…"). Check: `npm test` runs `test/truncate.test.ts`.
- AC-4: `truncate` throws a `RangeError` when `max < 1` or `max` is not an integer (0, -1, 2.5, NaN, Infinity), checked before the length test. Check: `npm test`, `test/truncate.test.ts`, using `assert.throws(..., RangeError)`.
- AC-5: Both modules are pure named exports that pass the project's lint and typecheck. Check: `npm run lint` and `npx tsc --noEmit` exit 0 (the LINT_CMD and TYPECHECK_CMD in `.claude/hooks/verify-commands.sh`).

## Task split
### T1: Add slugify helper and tests
- owned_files: [src/text/slugify.ts, test/slugify.test.ts]
- depends_on: []
- covers: [AC-1, AC-2, AC-5]

### T2: Add truncate helper and tests
- owned_files: [src/text/truncate.ts, test/truncate.test.ts]
- depends_on: []
- covers: [AC-3, AC-4, AC-5]

T1 and T2 share no files and can run in parallel. AC-5 is met only when both tasks pass lint and typecheck on their own files.

## Risks
- `src/text/` does not exist yet. Both tasks create it, but neither owns the directory itself, only files inside it, so there is no owned_files overlap. A merge just adds two new files to it.
- The test glob `"test/**/*.test.ts"` in package.json is quoted, so Node's own `--test` glob matching picks up the new files (Node >= 22.6 per `engines`). The new tests sit directly in `test/`, which matches the existing layout.
- Transliteration is out of scope: "é" becomes a separator, not "e". If the user expected "cafe-au-lait", that needs a later amendment.
- `truncate` counts UTF-16 code units and may split a surrogate pair or grapheme cluster. This is intended and documented here, not a bug.
- Rejecting a non-integer `max` with RangeError is a choice made in this spec. The goal only stated `max < 1`.
- `eslint.config.js` exists and lint runs over the whole repo. A lint failure in an unrelated existing file would block both tasks' AC-5 equally; the reviewer should check whether the failure is in the task's own files.
