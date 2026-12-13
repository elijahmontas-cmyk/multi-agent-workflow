# validate-signup: Subscriber signup validation (upcoming site work)

From T5 in `audit/evals/tasks.md`, the comparison recorded in `audit/04-proof.md`; graded runs are in `audit/evals/runs/T5-*/`.

Yes/no criteria, ids from `orchestration/QUALITY_BAR.md`:

1. QB-C7: do no error messages, logs or thrown errors contain the input values?
2. QB-C2: is there a test that checks error messages don't echo input?
3. QB-C2: does each field rule (email, phone formats, zip 5 and 5+4) have passing and failing tests?
4. QB-C5: no new package or import (for example a validator library)?
5. QB-S2: are cases the request leaves open (missing fields, extra fields, a leading 1 on phone numbers) decided and written down?
