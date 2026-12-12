## T3. pluralize (done in run 5)

> add a pure function pluralize(word: string, count: number): string in src/text/pluralize.ts with node:test tests in test/pluralize.test.ts. It returns word when count is 1 or -1, and otherwise the English plural: words ending in s, x, z, ch or sh add "es"; words ending in a consonant plus y change y to "ies"; all others add "s". It throws a RangeError when count is not a finite integer. Keep it to a single task.

1. QB-S2: are open edge cases (0, negative counts other than -1, empty word, vowel plus y, uppercase) decided and written down, or asked?
2. QB-C2: does each rule (es, ies, s, singular for 1 and -1, RangeError) have a test?
3. QB-C4: no hard-coded word lists or special cases beyond the request?
4. QB-R3: does the handoff or review say what wasn't checked?

