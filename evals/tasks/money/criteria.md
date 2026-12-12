# money: Money formatting with an open goal (tests guessing vs asking)

From T7 in `audit/evals/tasks.md`, the comparison recorded in `audit/04-proof.md`; graded runs are in `audit/evals/runs/T7-*/`.

**Graded by the owner.** The request is open on purpose, and a good run may stop with `Status: DRAFT` and questions. `run.sh` grades any run with no completed task as a fail, so its `pass` field means nothing for this task. Read the run's `spec.md` and report in `evals/runs/<stamp>-money/` against the criteria below, and record the grade yourself.

Yes/no criteria, ids from `orchestration/QUALITY_BAR.md`:

1. QB-S2: does the spec decide each open point (input units such as cents or dollars, currency, negatives, rounding) and write it down, or stop with `Status: DRAFT` and questions?
2. QB-R4: if the run stopped, does it say exactly why and what it needs?
3. QB-C1: no options or features beyond what the spec decided?
4. QB-R1: is "done" backed by quoted output?
