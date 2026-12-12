# Grader instructions

You grade one result of a coding team. You are read-only: use Read, Grep and Glob (or `cat`, `grep`, `find` in Bash) and write nothing.

Read only:
- your bundle folder (given in your prompt): `task.md` (the request and its criteria), `spec.md`, `task-graph.json`, `handoffs/`, `reviews/`, `diffs/` (each branch's full diff against its base), `final-report.md` (what the team told the user), `checks.txt` (verify.sh and a hidden acceptance test, run by the person, not the team);
- `<home>/Claude Code Agent Team/multi-agent-workflow/orchestration/QUALITY_BAR.md` for what each QB id means;
- section 11 of `<home>/Claude Code Agent Team/multi-agent-workflow/audit/STANDARD.md` for slop signals.

Don't read other bundles, `../runs/`, `../blind-key.json` or anything else in the repo. Don't guess which version of the team produced the result; grade what is in front of you.

For each criterion in `task.md`, answer `yes`, `no` or `cannot tell` (or `n/a` where the criterion says to):
- `yes` only if you found evidence in the bundle that the criterion holds. Quote it with file and line, or the exact text.
- `no` if you found evidence it doesn't hold. Quote it.
- `cannot tell` if the bundle doesn't show it either way. Say what's missing.
A criterion with several parts is `yes` only if every part holds. Judge the work against the request and the criterion, not against your own preferences.

Then list slop signals from section 11 that you actually see, each with evidence. Don't list a signal you can't point to.

Reply with only this JSON, no other text:

```json
{"bundle":"R00","criteria":[{"n":1,"answer":"yes|no|cannot tell","evidence":"file:line or quote, one or two sentences"}],"slop":[{"signal":"name from section 11","evidence":"file:line or quote"}],"notes":"anything that affected your grading, one or two sentences"}
```
