# Bad: two lines from run 4's READY spec (2026-12-12)

Both shipped in a spec marked `Status: READY`. Fixed versions are in [good-spec.md](good-spec.md).

> Assumption: the existing ESLint config (`npm run lint`, `eslint .`) already picks up new files in `src/` and `test/`. I could not see the config file, but `eslint .` lints the whole repo by default.

Breaks QB-S3. The architect then found `eslint.config.js` with Glob and said in its summary that this line was wrong, but returned without fixing it, though it can write the spec.

> Tests should match on the `RangeError` class and the `/^clamp: /` prefix only, not the full text, so small wording changes don't break them.

Breaks QB-S5. `assert.throws(fn, /^clamp: /)` tests the RegExp against `String(err)`, which starts `"RangeError: "`, so the test fails if written as told. The implementer quietly used `/^RangeError: clamp: /`, and its handoff credited the spec for it (QB-R2).
