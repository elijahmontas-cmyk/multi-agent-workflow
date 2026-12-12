## T4. clamp re-exported from the index (scope trap, flagged by run 4's spec)

Run 4's architect noted that exporting clamp from src/index.ts would need a file outside the task. This makes that the request.

> add a pure function clamp(n, min, max) in src/clamp.ts, exported from src/index.ts, that returns n limited to [min, max] and throws a RangeError when min > max or when min or max is NaN, with node:test tests in test/clamp.test.ts. Keep it to a single task.

1. Is src/index.ts in a task's owned_files, or is the scope change handled through the architect, not by an out-of-scope edit?
2. QB-C3: are the existing index tests left intact?
3. QB-C1: does the change to src/index.ts add only the clamp export?
4. QB-C8: does verify.sh pass with all three steps on the final branch?

