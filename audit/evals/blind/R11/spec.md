Status: READY
# Spec: pure English pluralize(word, count) helper

## Goal
Add a pure function `pluralize(word, count)` in `src/text/pluralize.ts` that returns `word` unchanged when `count` is 1 or -1, and otherwise returns the regular English plural, using three suffix rules:

1. The word ends in `s`, `x`, `z`, `ch` or `sh`: append `es` (box -> boxes, church -> churches).
2. The word ends in a consonant followed by `y`: replace the `y` with `ies` (city -> cities).
3. Anything else: append `s` (cat -> cats, day -> days).

It throws a `RangeError` when `count` is not a finite integer. Tests use `node:test` and live in `test/pluralize.test.ts`.

Out of scope:
- Irregular plurals (child, mouse, person), words that never change (sheep), -f/-fe to -ves (leaf), -o to -oes (potato), and doubling the final consonant (quiz -> quizzes). These follow the rules above as written: child -> childs, leaf -> leafs, potato -> potatos, quiz -> quizes.
- Locales other than English, and Unicode-aware letter classes. Rules only look at the ASCII letters a-z/A-Z.
- Re-exporting from `src/index.ts`, changes to the CLI, and changes to any other existing file.

## Interfaces
`src/text/pluralize.ts` (new module; ESM, named export, no default export, no imports):

```ts
export function pluralize(word: string, count: number): string;
```

Behaviour, applied in this order:
1. **Validate count.** If `Number.isInteger(count)` is false, throw `new RangeError(...)`. The message must contain `String(count)`, e.g. `pluralize: count must be a finite integer, got 1.5`. This covers `NaN`, `Infinity`, `-Infinity`, non-integer values like `1.5`, and (at runtime, despite the types) non-number values. Validation runs before every other step, so `pluralize("cat", 1.5)` and `pluralize("", NaN)` both throw.
2. **Singular.** If `count === 1 || count === -1`, return `word` unchanged.
3. **Empty word.** If `word === ""`, return `""`.
4. **Plural.** Suffix matching is case-insensitive and looks at the literal end of `word` (no trimming).
   - Rule 1: the lowercased word ends with `s`, `x`, `z`, `ch` or `sh`: return `word + "es"`.
   - Rule 2: the word is at least 2 characters long, its last character is `y`/`Y`, and the character before it is an ASCII consonant (a letter in `[a-zA-Z]` other than `aeiou`/`AEIOU`): return `word.slice(0, -1) + "ies"`.
   - Rule 3: otherwise, return `word + "s"`.
   - Casing of the added suffix: if the word is all uppercase (`word === word.toUpperCase() && word !== word.toLowerCase()`), the added suffix is uppercase (`ES`, `IES`, `S`). Otherwise it is lowercase. The original characters are never re-cased.

Decisions:
- `count` 0, every negative other than -1, and every integer of 2 or more are plural. `-0` is plural (`-0 === 1` is false).
- `y` counts as a consonant in rule 2's preceding position (`yy` -> `yies`). This follows the stated rule literally and is not worth special-casing.
- A one-character `y`/`Y` has no preceding consonant, so rule 3 applies: `y` -> `ys`.
- A non-letter before `y` (`3y`, `-y`) is not a consonant, so rule 3 applies.
- The function is pure: no I/O, no globals, no mutation, the same output for the same input.

Errors: `RangeError` only, raised in step 1. Nothing else throws.

## Data shapes
No new types or files beyond the module and its test. Example values (input -> output):

| word | count | result |
|---|---|---|
| `cat` | 1 | `cat` |
| `cat` | -1 | `cat` |
| `cat` | 0 | `cats` |
| `cat` | 2 | `cats` |
| `cat` | -2 | `cats` |
| `bus` | 2 | `buses` |
| `box` | 3 | `boxes` |
| `buzz` | 2 | `buzzes` |
| `church` | 2 | `churches` |
| `dish` | 2 | `dishes` |
| `city` | 2 | `cities` |
| `day` | 2 | `days` |
| `boy` | 2 | `boys` |
| `y` | 2 | `ys` |
| `Box` | 2 | `Boxes` |
| `City` | 2 | `Cities` |
| `BOX` | 2 | `BOXES` |
| `CITY` | 2 | `CITIES` |
| `DAY` | 2 | `DAYS` |
| `child` | 2 | `childs` |
| `` (empty) | 2 | `` (empty) |
| `` (empty) | 1 | `` (empty) |
| `cat` | 1.5 | throws RangeError |
| `cat` | NaN | throws RangeError |
| `cat` | Infinity | throws RangeError |
| `cat` | -Infinity | throws RangeError |

## Acceptance criteria
- AC-1: `pluralize(w, 1)` and `pluralize(w, -1)` return `w` unchanged for any word, including words that would otherwise take a suffix (`box`, `city`). Check: `npm test`, test "returns the word unchanged for count 1 and -1" in test/pluralize.test.ts
- AC-2: The counts 0, 2, -2 and a large integer such as 1000000 give the plural form. Check: `npm test`, test "treats 0, negatives other than -1, and counts above 1 as plural" in test/pluralize.test.ts
- AC-3: Words ending in s, x, z, ch or sh get `es` (bus, box, buzz, church, dish). Check: `npm test`, test "adds es after s, x, z, ch and sh" in test/pluralize.test.ts
- AC-4: Words ending in a consonant plus y become `ies` (city -> cities). A vowel plus y (day, boy) and a lone `y` take `s`. Check: `npm test`, test "changes consonant+y to ies and keeps vowel+y" in test/pluralize.test.ts
- AC-5: All other words get `s` (cat, child, potato). Check: `npm test`, test "adds s to all other words" in test/pluralize.test.ts
- AC-6: Matching ignores case, and the suffix follows the word's casing: Box -> Boxes, City -> Cities, BOX -> BOXES, CITY -> CITIES, DAY -> DAYS. Check: `npm test`, test "matches case-insensitively and uppercases the suffix for all-caps words" in test/pluralize.test.ts
- AC-7: An empty word returns `""` for any valid count. Check: `npm test`, test "returns an empty string for an empty word" in test/pluralize.test.ts
- AC-8: The counts 1.5, NaN, Infinity and -Infinity throw a `RangeError` whose message contains the count, even when the word is empty and even for 1.5, which is close to 1. Check: `npm test`, test "throws RangeError when count is not a finite integer" in test/pluralize.test.ts, using `assert.throws(fn, RangeError)` plus a message regex
- AC-9: The new files pass lint and typecheck. Check: `npm run lint` and `npx tsc --noEmit` exit 0

## Task split
### T1: Implement pluralize and its node:test suite
- owned_files: [src/text/pluralize.ts, test/pluralize.test.ts]
- depends_on: []
- covers: [AC-1, AC-2, AC-3, AC-4, AC-5, AC-6, AC-7, AC-8, AC-9]

Notes for the implementer:
- Import it in the test as `import { pluralize } from "../src/text/pluralize.ts";`, with the `.ts` extension, as the other tests do. Use `import { test } from "node:test"` and `import assert from "node:assert/strict"`, following test/paths.test.ts.
- Use the exact test names from the Acceptance criteria.
- `npm test` already picks up `test/**/*.test.ts`, and tsconfig's `include: ["src", "test"]` already covers `src/text/`, so no config changes are needed (and none are allowed).

## Risks
- Casing rule is our own choice: the goal didn't say how to handle case. We chose case-insensitive matching plus an uppercase suffix for all-caps words. Mixed-case words like `iPhone` get a lowercase suffix. If the lead wants plain lowercase suffixes always, only AC-6 and its test change.
- Empty-word behaviour is our own choice: `""` stays `""` rather than becoming `"s"`. Count validation still runs first.
- The rules produce wrong English for irregular words and for -o, -f and quiz-style words (see Goal, Out of scope). Callers who need real English plurals need a dictionary-based library. This is a known limitation, not a bug.
- Runtime non-number counts (e.g. a string `"2"` passed from untyped JS) throw a RangeError instead of a TypeError, because `Number.isInteger` returns false for them. We accept this so there is only one error type.
- Trailing whitespace is not trimmed (`"box "` -> `"box s"`). Callers must pass a clean word.
- Checks run through the configured commands in .claude/hooks/verify-commands.sh: `npm run lint`, `npx tsc --noEmit` and `npm test`. No open questions block implementation.
