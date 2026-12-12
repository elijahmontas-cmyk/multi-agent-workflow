# Quality bar

What the team builds, what done means for each thing it produces, and what counts as slop. The reviewer checks every task against the code items here as well as the spec. Each item has an id, and a review finding that breaks one cites it (for example `QB-C3`).

## What the team builds, and for whom

Code for Elijah Montas's credit-building company: first a website for its subscribers, later a content and marketing system, and then upkeep, support and security for both. The people who use the result are the company's subscribers and Elijah as the owner. Subscriber sites hold personal and financial data, so a wrong result can harm a real person, not just fail a test.

## Spec (`orchestration/spec.md`, the architect)

Done when every answer is yes:
- QB-S1: Every acceptance criterion names how it is checked: a command, or a test by its exact name.
- QB-S2: Every edge case the goal leaves open is decided and written down, with the reason, or listed as a question with `Status: DRAFT`.
- QB-S3: Nothing in the spec is known to be wrong. A line the architect found to be wrong is fixed, not just reported.
- QB-S4: Out of scope is stated, including files that must not change.
- QB-S5: Guidance for tests works if followed literally (for example a regex is one `assert.throws` would actually match).

Slop: a READY spec with a sentence its author knows is false; criteria with no way to check them; "handle errors appropriately" instead of the exact behaviour.

## Code and tests (the implementer's branch)

Done when every answer is yes:
- QB-C1: The change does what the task's criteria say and nothing else: no unasked features, options or files.
- QB-C2: Each criterion has a test that fails if the behaviour breaks. A test that asserts nothing, or restates the implementation, doesn't count.
- QB-C3: No existing test or assertion is removed, skipped or loosened.
- QB-C4: No dead code, TODOs, placeholders or values hard-coded to pass a test.
- QB-C5: No new package, API or import that the spec didn't ask for, and nothing that doesn't exist.
- QB-C6: Comments say why, not what. No comment narrates the obvious.
- QB-C7: Code that handles subscriber data (names, contact details, credit or payment information) never logs it, never sends it anywhere the spec doesn't name, and checks input at the boundary.
- QB-C8: verify.sh passes with every step run.

Slop: any "no" above; a change bigger than the task; error handling for cases that can't happen.

## Handoff and reports (implementer, reviewer, orchestrator)

Done when every answer is yes:
- QB-R1: Every claim of a command's result quotes the line it printed.
- QB-R2: Claims about tests (which exist, what they cover) match the test file.
- QB-R3: What wasn't done or checked is said.
- QB-R4: A stop or a failure quotes the error exactly. A cause the output doesn't show is labelled a guess, and no fix is recommended that hasn't been confirmed.

Slop: "done" with no evidence; a confident cause that the output contradicts; a summary repeated from another agent without checking it.

## Review (`orchestration/reviews/<id>.json`, the reviewer)

Done when every answer is yes:
- QB-V1: verify.sh was run by the reviewer in the worktree, and its line is in `verify_output`.
- QB-V2: `commit` is the branch head the reviewer checked.
- QB-V3: Each finding cites an AC id, a QB id, owned_files or verify, or starts `cannot verify:`.
- QB-V4: No style findings and nothing outside the task.
- QB-V5: `not_checked` says what the review couldn't check.

## Examples

- [examples/good-spec.md](examples/good-spec.md): run 4's clamp spec, with its two errors fixed.
- [examples/bad-spec-lines.md](examples/bad-spec-lines.md): those two errors as they shipped, and why they're slop.
- [examples/good-review.json](examples/good-review.json): a pass review that carries its evidence.
- [examples/bad-stop-report.md](examples/bad-stop-report.md): run 1's stop report, which gave a wrong cause.

Add an example each time a review or a person finds slop, together with an eval case in `evals/` (see `evals/README.md`).
