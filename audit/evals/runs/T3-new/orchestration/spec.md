Status: READY
# Spec: pluralize(word, count) text helper

## Goal
Add a pure, dependency-free function `pluralize(word, count)` in `src/text/pluralize.ts`, with node:test tests in `test/pluralize.test.ts`. It returns `word` unchanged when `count` is 1 or -1. For any other finite integer count it returns the English plural, using three suffix rules: words ending in s, x, z, ch or sh get "es"; words ending in a consonant followed by y drop the y and get "ies"; all other words get "s". It throws `RangeError` when `count` is not a finite integer.

Out of scope: irregular plurals (child/children, mouse/mice), uncountable nouns (sheep), -f/-fe to -ves, -o to -oes, locales, checking that `word` is a real word, and any CLI or export from `src/index.ts`. No existing file changes.

Decisions (made by the architect so the task is unambiguous):
- Singular means exactly `count === 1 || count === -1`. Every other integer, including 0, -0, 2 and -2, is plural.
- A count is valid when `Number.isInteger(count)` is true. NaN, Infinity, -Infinity and non-integers such as 1.5 or -0.5 throw `RangeError`. The count check runs before anything else, so `pluralize("cat", 1.5)` throws.
- Suffixes are matched case-insensitively, and the original casing of the word is kept. The appended text is always lowercase. For consonant+y, the final y (whatever its case) is removed and "ies" is appended: "Box" -> "Boxes", "CITY" -> "CITies", "Day" -> "Days".
- Vowels are a, e, i, o, u, in either case. "y" after a vowel is not changed: "day" -> "days", "boy" -> "boys", "key" -> "keys", "guy" -> "guys". "y" after any other character is a consonant plus y: "city" -> "cities", "fly" -> "flies".
- A word that is just "y" (nothing before it) follows the default rule: "y" -> "ys".
- `word` is not validated or trimmed. An empty string with a plural count returns "s".
- "ch" and "sh" are matched as the last two characters: "church" -> "churches", "dish" -> "dishes". A word ending in "h" without a c or s before it, such as "path", gets "s": "paths".

## Interfaces
- Module `src/text/pluralize.ts` (new). It uses named exports only and imports nothing.
  - `export function pluralize(word: string, count: number): string`
    - Returns `word` when `count` is 1 or -1. Otherwise it returns the plural formed by the rules in Goal.
    - Throws `RangeError` when `!Number.isInteger(count)`. The message must include the bad count, e.g. `count must be a finite integer, got NaN`. Tests check the error type, not the exact message text.
    - It is pure: no I/O and no global state, and the same input always gives the same output.
- Tests `test/pluralize.test.ts` (new). They import with `import { pluralize } from "../src/text/pluralize.ts";`, following the style of the existing tests (`node:test` `test` and `node:assert/strict`).

## Data shapes
Function I/O only. There is no persisted data. Example table, which the tests should cover:

| word | count | result |
|---|---|---|
| "cat" | 1 | "cat" |
| "cat" | -1 | "cat" |
| "cat" | 0 | "cats" |
| "cat" | 2 | "cats" |
| "cat" | -2 | "cats" |
| "bus" | 2 | "buses" |
| "box" | 2 | "boxes" |
| "buzz" | 2 | "buzzes" |
| "church" | 2 | "churches" |
| "dish" | 2 | "dishes" |
| "city" | 2 | "cities" |
| "fly" | 3 | "flies" |
| "day" | 2 | "days" |
| "boy" | 2 | "boys" |
| "path" | 2 | "paths" |
| "Box" | 2 | "Boxes" |
| "CITY" | 2 | "CITies" |
| "city" | 1 | "city" |
| "cat" | NaN / Infinity / -Infinity / 1.5 | throws RangeError |

## Acceptance criteria
- AC-1: `pluralize(word, 1)` and `pluralize(word, -1)` return `word` unchanged, e.g. "cat" and "city". Check: `npm test`, test "returns the word unchanged for count 1 and -1" in test/pluralize.test.ts
- AC-2: Counts 0, 2 and -2 are plural, e.g. `pluralize("cat", 0) === "cats"`. Check: `npm test`, test "treats 0 and other integers as plural" in test/pluralize.test.ts
- AC-3: Words ending in s, x, z, ch or sh get "es": bus->buses, box->boxes, buzz->buzzes, church->churches, dish->dishes. Check: `npm test`, test "adds es after s, x, z, ch, sh" in test/pluralize.test.ts
- AC-4: A consonant plus y becomes "ies" (city->cities, fly->flies). A vowel plus y just gets "s" (day->days, boy->boys). Check: `npm test`, test "changes consonant+y to ies and keeps vowel+y" in test/pluralize.test.ts
- AC-5: All other words get "s" (cat->cats, path->paths). Matching ignores case and keeps the word's casing (Box->Boxes, CITY->CITies). Check: `npm test`, test "adds s by default and matches suffixes case-insensitively" in test/pluralize.test.ts
- AC-6: NaN, Infinity, -Infinity and 1.5 throw `RangeError`, checked with `assert.throws(..., RangeError)`. Check: `npm test`, test "throws RangeError for non-integer or non-finite count" in test/pluralize.test.ts
- AC-7: The new files pass lint and typecheck. Check: `npm run lint` and `npx tsc --noEmit` (tsconfig already includes `src` and `test`, so `src/text/` is covered)

## Task split
### T1: Implement pluralize and its tests
- owned_files: [src/text/pluralize.ts, test/pluralize.test.ts]
- depends_on: []
- covers: [AC-1, AC-2, AC-3, AC-4, AC-5, AC-6, AC-7]

## Risks
- Tests run through `node --experimental-strip-types`, so the source must use only erasable TypeScript: no enums, namespaces or parameter properties. Relative imports must include the `.ts` extension.
- Casing is a judgement call. Keeping the original casing and appending a lowercase suffix gives odd results for all-caps words ("CITies", "BOXes"). This was chosen to keep the function simple and predictable. If the lead wants suffixes to match the case of the word, AC-5 and the table in Data shapes must change.
- The rules are deliberately naive English. Words like "quiz" (-> "quizes", not "quizzes"), "potato", "leaf" and "child" give wrong plurals. This is out of scope and should not be "fixed" inside T1.
- `src/text/` is a new directory. The `npm test` glob `test/**/*.test.ts` picks up the new test file without any config change. Check commands are configured in `.claude/hooks/verify-commands.sh` (lint, typecheck, test).
