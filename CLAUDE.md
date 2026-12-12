## Multi-agent workflow

How the team works and how to run it: [.claude/orchestration/README.md](.claude/orchestration/README.md).

- Contract first: no implementer starts until `.claude/orchestration/spec.md` exists and the architect has marked it `Status: READY`.
- owned_files: each task lists its owned_files, an implementer edits only those, and tasks whose owned_files overlap run one after another.
- 3 retries: a task that fails review gets a new implementer with the exact failing log, and after 3 failed attempts it is blocked and the user is asked.
- 500 tokens: every agent returns a summary under 500 tokens that points to files, not file contents.
