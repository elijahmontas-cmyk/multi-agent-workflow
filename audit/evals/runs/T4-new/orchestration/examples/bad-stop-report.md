# Bad: run 1's stop report (2026-12-12)

The orchestrator stopped correctly when the architect's write to `.claude/orchestration/spec.md` was refused. Its report then said:

> **Why it was denied:** this session isn't interactive and wasn't started with `--permission-mode acceptEdits`.

and recommended adding `"Write(./.claude/orchestration/**)"` to `permissions.allow`.

Breaks QB-R4 twice. The run's own startup line showed `permissionMode: "acceptEdits"`, so the stated cause was false, and the refusal text it saw gave no cause at all. The recommended allow rule doesn't work: Claude Code treats `.claude/` as a protected path, and allow rules don't pre-approve protected writes. The real fix was to move the artifacts out of `.claude/` (PR 8).

A good version: quote the refusal text, say "permission mode was acceptEdits (from startup)", and say "cause not shown by the output; guess: the path may be protected".
