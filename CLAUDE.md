## Multi-agent workflow

How the team works and how to run it: [orchestration/README.md](orchestration/README.md).

- Contract first: no implementer starts until `orchestration/spec.md` exists and the architect has marked it `Status: READY`.
- owned_files: each task lists its owned_files, an implementer edits only those, and tasks whose owned_files overlap run one after another.
- 3 retries: a task that fails review gets a new implementer with the exact failing log, and after 3 failed attempts it is blocked and the user is asked.
- 500 tokens: every agent returns a summary under 500 tokens that points to files, not file contents.
- Quality bar: [orchestration/QUALITY_BAR.md](orchestration/QUALITY_BAR.md) defines done and slop for every output.
- Agent configuration changes (`.claude/agents/`, `.claude/hooks/`, `.claude/settings.json`, `orchestration/`) require rerunning the eval set in `audit/evals/tasks.md` with `audit/evals/run.sh` before merge.
- Every slop escape goes through `/slop-report <link-or-path>`: an eval case plus one fix at the strongest layer.
