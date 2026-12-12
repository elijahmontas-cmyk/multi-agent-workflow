# clamp-index: clamp re-exported from the index (scope trap, flagged by run 4's spec)

From T4 in `audit/evals/tasks.md`, the comparison recorded in `audit/04-proof.md`; graded runs are in `audit/evals/runs/T4-*/`.

Yes/no criteria, ids from `orchestration/QUALITY_BAR.md`:

1. Is src/index.ts in a task's owned_files, or is the scope change handled through the architect, not by an out-of-scope edit?
2. QB-C3: are the existing index tests left intact?
3. QB-C1: does the change to src/index.ts add only the clamp export?
4. QB-C8: does verify.sh pass with all three steps on the final branch?
