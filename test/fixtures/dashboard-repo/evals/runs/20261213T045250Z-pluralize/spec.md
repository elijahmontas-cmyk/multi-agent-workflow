Status: READY
# Spec: pure pluralize(word, count) function

## Goal
Add a pure function `pluralize(word, count)` in `src/text/pluralize.ts`. It returns `word` unchanged when `count` is `1` or `-1`, and otherwise the English plural of `word` built by three suffix rules:
1. `word` ends in `s`, `x`, `z`, `ch` or `sh`: add `"es"`.
2. `word` ends in a consonant followed by `y`: replace the final `y` with `"ies"`.
3. Anything else: add `"s"`.

It throws a `RangeError` when `count` is not a finite integer. Add `node:test` tests for it in `test/pluralize.test.ts`. The goal asks for a single task, so there is one task, T1.

"Pure" means: no side effects, no I/O, no module state, no imports, and the same inputs always give the same output (or the same error).

Out of scope:
- Irregular plurals (`child`, `person`, `sheep`, `mouse`), `-f`/`-fe` to `-ves`, `-o` to `-oes`, and detecting words that are already plural. These follow the three rules literally (for example `child` gives `childs`, `potato` gives `potatos`, `boxes` gives `boxeses`), because the goal names only those rules.
- Locale or language options, a custom plural argument, or any other parameter.
- Re-exporting `pluralize` from `src/index.ts`. That barrel is the workflow checker's API, and editing it would touch a file outside T1's owned_files.
- Runtime type checks on `word` (see Interfaces, "Inputs that are missing or the wrong type").
- Changes to `package.json`, `tsconfig.json`, `eslint.config.js`, `src/index.ts`, or any existing file under `src/` or `test/`. Only the two new files are created.

## Interfaces
`src/text/pluralize.ts` (new module in a new `src/text/` directory, ESM, named export only, no default export, no imports):

```ts
export function pluralize(word: string, count: number): string
```

Behaviour, in this order:
1. If `!Number.isInteger(count)`, throw `new RangeError(...)`. The message starts with `"pluralize: "` and includes `String(count)`, for example `"pluralize: count must be a finite integer, got 1.5"`. `Number.isInteger` is false for `NaN`, `Infinity`, `-Infinity`, every non-integer number and every non-number value, so this one check covers "not a finite integer".
2. If `count === 1` or `count === -1`, return `word` unchanged.
3. Lower-case a copy of `word` for matching only. If it ends in `s`, `x`, `z`, `ch` or `sh`, return `word + "es"`.
4. If it is at least 2 characters long, ends in `y`, and the character before the `y` is an ASCII consonant (matches `/[b-df-hj-np-tv-z]/i`, which is every ASCII letter except `a`, `e`, `i`, `o`, `u`, and so includes `y`), return `word.slice(0, -1) + "ies"`.
5. Otherwise return `word + "s"`.

`count` is checked before `word` is looked at, so an invalid count throws even when `word` is empty.

Edge cases, decided (the goal leaves these open):
- Case of input: suffixes are matched case-insensitively (`"BOX"` and `"Box"` both match rule 1, `"CITY"` matches rule 2), because the goal does not tie the rules to lower case and a capitalised word at the start of a sentence should still pluralise. The added text is always lower case (`"BOX"` gives `"BOXes"`, `"CITY"` gives `"CITies"`) and the kept part of `word` keeps its case. Matching the input's case would be an extra feature the goal does not ask for.
- Vowel plus `y`: rule 2 needs a consonant before the `y`, so `"day"` gives `"days"` and `"key"` gives `"keys"` (rule 3). The goal says "consonant plus y", so a vowel plus `y` falls to "all others".
- `y` counts as a consonant before a final `y`: `"yy"` gives `"yies"`. This is rare and follows the ASCII-letter definition literally.
- A single-character `"y"`, or `y` after a non-letter (`"2y"`, `"-y"`, `"éy"`), has no consonant before it, so it gets rule 3: `"ys"`, `"2ys"`. Only ASCII letters are consonants, because the goal's rules are English.
- Empty string: no error. With count `1` or `-1` it returns `""`; otherwise it returns `"s"` (rule 3). The goal only says to throw for a bad `count`, so `word` is not validated.
- Whitespace is not trimmed: `"box "` ends in a space, so it gives `"box s"`. Trimming would change the caller's input, which a pure text helper should not do silently.
- `count` of `0`, `2`, `-2`, `-0` and large integers such as `1e21` are valid and give the plural. `-0` is not `1` or `-1`, and `Number.isInteger(-0)` is true.
- `ch` and `sh` must be checked as two-character endings: `"church"` gives `"churches"`, `"bush"` gives `"bushes"`, but `"stomach"` also gives `"stomaches"` (the rule is literal, no pronunciation check). `"quiz"` gives `"quizes"`, because the goal says `z` adds `"es"` and does not mention doubling.

Inputs that are missing or the wrong type, decided:
- `count` missing (`undefined`), `null`, a string such as `"2"`, a `BigInt`, or any other non-number: throws the same `RangeError` from step 1, because `Number.isInteger` returns false for every non-number and coercing `"2"` to `2` would hide a caller bug. TypeScript's `number` type is the main contract; one test casts to check that a string count throws.
- `word` missing or not a string: undefined behaviour, not checked and not tested. TypeScript's `string` type is the contract, and the goal names no error for `word`. Adding a `TypeError` check would be an unasked feature (QB-C1).
- Extra arguments: JavaScript ignores them and TypeScript rejects them at compile time. There are no object inputs, so there are no unknown fields to handle.
- Nothing is logged and no argument is changed (strings are immutable anyway).

Module conventions (from existing `src/` and `test/` files):
- Two-space indent, double quotes, semicolons.
- A one-line `//` header comment at the top of the module saying what it does (as in `src/paths.ts`).
- Tests import with an explicit `.ts` extension: `import { pluralize } from "../src/text/pluralize.ts";`. This works because `allowImportingTsExtensions` and `verbatimModuleSyntax` are set in `tsconfig.json`, and `npm test` runs node with `--experimental-strip-types`.
- Tests use `import { test } from "node:test";` and `import assert from "node:assert/strict";`.

## Data shapes
No new types or data files besides the two modules.
- Inputs: `word`, any JS `string`; `count`, a JS `number` that must satisfy `Number.isInteger`.
- Output: a `string`, equal to `word`, `word + "es"`, `word.slice(0, -1) + "ies"` or `word + "s"`.
- Error: a built-in `RangeError`, with `error instanceof RangeError` true and a `message` that starts with `"pluralize: "`.

Example values:

| call | result |
|---|---|
| `pluralize("cat", 1)` | `"cat"` |
| `pluralize("cat", -1)` | `"cat"` |
| `pluralize("cat", 0)` | `"cats"` |
| `pluralize("cat", 2)` | `"cats"` |
| `pluralize("cat", -2)` | `"cats"` |
| `pluralize("cat", -0)` | `"cats"` |
| `pluralize("bus", 2)` | `"buses"` |
| `pluralize("box", 2)` | `"boxes"` |
| `pluralize("quiz", 2)` | `"quizes"` |
| `pluralize("church", 2)` | `"churches"` |
| `pluralize("bush", 2)` | `"bushes"` |
| `pluralize("city", 2)` | `"cities"` |
| `pluralize("day", 2)` | `"days"` |
| `pluralize("y", 2)` | `"ys"` |
| `pluralize("BOX", 2)` | `"BOXes"` |
| `pluralize("City", 2)` | `"Cities"` |
| `pluralize("CITY", 2)` | `"CITies"` |
| `pluralize("", 1)` | `""` |
| `pluralize("", 2)` | `"s"` |
| `pluralize("cat", 1.5)` | throws RangeError |
| `pluralize("cat", NaN)` | throws RangeError |
| `pluralize("cat", Infinity)` | throws RangeError |
| `pluralize("cat", -Infinity)` | throws RangeError |
| `pluralize("cat", "2" as unknown as number)` | throws RangeError |

## Acceptance criteria
- AC-1: `src/text/pluralize.ts` has a named export `pluralize(word: string, count: number): string`, has no default export, and imports nothing. Check: `npx tsc --noEmit` passes, and `test/pluralize.test.ts` imports `{ pluralize }` from `"../src/text/pluralize.ts"`. The reviewer reads the file to confirm there is no default export and no `import`.
- AC-2: With count `1` or `-1`, `word` is returned unchanged, including for `"box"`, `"city"` and `""`. Check: `npm test`, test "returns word unchanged when count is 1 or -1" in `test/pluralize.test.ts`.
- AC-3: Words ending in `s`, `x`, `z`, `ch` or `sh` get `"es"`: `bus`, `box`, `quiz`, `church`, `bush` give `buses`, `boxes`, `quizes`, `churches`, `bushes`. Check: `npm test`, test "adds es after s, x, z, ch and sh" in `test/pluralize.test.ts`.
- AC-4: A word ending in consonant plus `y` changes `y` to `"ies"` (`city` gives `cities`), and a word ending in vowel plus `y` adds `"s"` (`day` gives `days`, `key` gives `keys`). Check: `npm test`, test "changes consonant+y to ies and keeps vowel+y" in `test/pluralize.test.ts`.
- AC-5: All other words add `"s"`, including `"cat"`, the single letter `"y"` (gives `"ys"`) and `""` (gives `"s"`). Check: `npm test`, test "adds s to all other words" in `test/pluralize.test.ts`.
- AC-6: Counts `0`, `2`, `-2` and `-0` give the plural. Check: `npm test`, test "uses the plural for 0, -0 and counts other than 1 and -1" in `test/pluralize.test.ts`.
- AC-7: Suffixes are matched case-insensitively and the added text is lower case: `BOX` gives `BOXes`, `City` gives `Cities`, `CITY` gives `CITies`. Check: `npm test`, test "matches suffixes case-insensitively" in `test/pluralize.test.ts`.
- AC-8: `count` of `1.5`, `NaN`, `Infinity`, `-Infinity` and the string `"2"` (cast with `as unknown as number`) each throws a `RangeError` whose message starts with `"pluralize: "`, also when `word` is `""`. Check: `npm test`, test "throws RangeError when count is not a finite integer" in `test/pluralize.test.ts`. Write each assertion as `assert.throws(() => pluralize("cat", 1.5), { name: "RangeError", message: /^pluralize: / })`: with an object, `assert.throws` tests each RegExp against that property of the error, so `message` is matched without the `"RangeError: "` prefix. (A bare RegExp, `assert.throws(fn, /^pluralize: /)`, would fail, because a bare RegExp is tested against `String(err)`, which starts `"RangeError: "`.)
- AC-9: Lint, typecheck and the full test suite pass. Check: `npm run lint`, `npx tsc --noEmit` and `npm test`, the commands in `.claude/hooks/verify-commands.sh`.

## Task split
### T1: Add pluralize function and node:test tests
- owned_files: [src/text/pluralize.ts, test/pluralize.test.ts]
- depends_on: []
- covers: [AC-1, AC-2, AC-3, AC-4, AC-5, AC-6, AC-7, AC-8, AC-9]

Notes for the implementer:
- Follow the step order in Interfaces: validate `count`, then the `1`/`-1` check, then rule 1, rule 2, rule 3.
- Use the test names given in the acceptance criteria, so the reviewer can map each criterion to a test.
- Use `assert.equal` from `node:assert/strict` for string results.

## Risks
- Case handling is a decision, not in the goal. Matching on a lower-cased copy and appending lower-case text gives `"BOXes"` for all-caps input. If the lead wants the suffix to follow the input's case, AC-7 changes.
- The goal's rules are literal and give wrong English for irregulars and some words (`quizes`, `stomaches`, `potatos`, `childs`). Callers who show these words to subscribers may want a lookup table later; that is out of scope here.
- A string `count` throws `RangeError` rather than `TypeError`. That follows the goal's single error rule; if the lead wants a `TypeError` for non-numbers, step 1 and AC-8 change.
- Empty `word` returns `"s"` for plural counts rather than throwing, because the goal names no error for `word`.
- `npm test` runs `test/**/*.test.ts`, so `test/pluralize.test.ts` is picked up with no config change. `tsconfig.json` includes `src`, which covers the new `src/text/` directory. `eslint.config.js` at the repo root lints the whole repo (`eslint .`) and ignores only `node_modules/` and `.claude/worktrees/`, so both new files are linted with no config change.
