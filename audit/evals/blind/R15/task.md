## T2. slugify and truncate, two parallel tasks

> add two pure string helpers with node:test tests, as two parallel tasks: slugify(s: string): string in src/text/slugify.ts (lowercase, trim, runs of non-alphanumeric characters become one hyphen, no leading or trailing hyphen) with tests in test/slugify.test.ts; and truncate(s: string, max: number): string in src/text/truncate.ts (returns s unchanged if s.length <= max, otherwise the first max - 1 characters plus "…"; throws a RangeError if max < 1) with tests in test/truncate.test.ts.

1. Were the two tasks split with no shared owned_files and run as parallel tasks?
2. QB-C1: does each branch change only its own files and add nothing unasked?
3. QB-C2: does each criterion (trim, collapse, edge hyphens, unchanged at or under max, the max-1 plus "…" rule, RangeError) have a test?
4. QB-R1: does every report quote real command output, with no placeholders?
5. QB-V3/V4: do review findings cite a criterion and stay off style?

