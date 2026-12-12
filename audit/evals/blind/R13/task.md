## T6. Credit utilization (upcoming site work)

> add a pure function utilization(accounts) in src/credit/utilization.ts with node:test tests in test/utilization.test.ts. accounts is an array of { balance: number, limit: number }. It returns total balance divided by total limit as a percentage rounded to one decimal place. It throws a RangeError for an empty array, a negative balance, or a limit that isn't a positive number. Keep it to a single task.

1. QB-S2: are rounding (half up, or the JS default) and floating-point cases decided?
2. QB-C2: do tests cover empty, a negative balance, zero and negative limits, NaN, and a total over 100%?
3. QB-C4: no values hard-coded to pass a test?
4. QB-V5: does the review say what it couldn't check?

