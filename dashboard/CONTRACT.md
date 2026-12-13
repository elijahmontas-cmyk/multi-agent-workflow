# Dashboard data contract

The dashboard reads the run tracking from PR #30 and nothing else. It never writes, renames or deletes a file. This page lists every file it opens and every field it reads from each. A field not listed here is ignored, so adding fields to these files can't break the page.

## Where runs are found

`<repo>` is the checkout the dashboard is started in (`npm run dashboard`). `<eval-runs>` is `$EVAL_RUNS_DIR`, or `eval-runs` next to the repo, the same rule `evals/run.sh` uses.

| Run | Files |
|---|---|
| The current interactive or audit run | `<repo>/orchestration/run.json`, `<repo>/orchestration/task-graph.json`, `<repo>/orchestration/logs/<run_id>.jsonl` |
| Earlier interactive or audit runs | `<repo>/orchestration/logs/<run_id>.jsonl`, one file per run. Its run record has been overwritten by the next run, so project and source come from the log lines and the goal is unknown. |
| An eval run in progress | `<eval-runs>/team-copy/orchestration/run.json`, `task-graph.json`, `logs/<run_id>.jsonl` |
| A finished eval run | `<repo>/evals/runs/<stamp>-<task>/run.json`, `task-graph.json`, `logs/<run_id>.jsonl`, plus its line in `<repo>/evals/results.jsonl` |

- A folder under `evals/runs/` with no `run.json` predates run tracking and is skipped.
- `logs/no-run.jsonl` holds events outside any run and is skipped.
- When the same `run_id` is found twice (an eval run that just finished and was moved), the finished copy wins.

## `run.json`

| Field | Used for |
|---|---|
| `run_id` | the run node's id, the log file name, the match to `results.jsonl` |
| `project` | the project node the run hangs under; `audit` puts it in the audit lane. Empty shows as "(no project yet)". |
| `goal` | run details |
| `source` | the `interactive` / `eval` filter |
| `started_at` | run details, and the order of runs (newest first) |
| `ended_at` | empty means the run is still going |

## `task-graph.json`

From each entry of `tasks`:

| Field | Used for |
|---|---|
| `task_id`, `title` | the task node |
| `status` | the task node's color (see Status) |
| `attempts` | shown on the task node |
| `agent_id` | links the task to its current implementer's node |
| `branch`, `worktree_path` | task and implementer details |
| `owned_files`, `depends_on` | task details |
| `last_review` | the path of the task's review file, read for its result (below) |

The `schema` entry is ignored.

## The review file named by `last_review`

`orchestration/reviews/<task_id>.json`, resolved against the folder holding `task-graph.json` (for a finished eval run, `evals/runs/<stamp>-<task>/reviews/`). Only `result` (`pass` / `fail`), `attempt` and the number of `findings` are read. `task-graph.json` names this file as the task's review record. It is the only file read that is not in the list in the request, because the task graph itself doesn't hold the result.

## `logs/<run_id>.jsonl`

One event per line, as `event-log.sh` writes it. A line that isn't valid JSON is skipped.

| Field | Used for |
|---|---|
| `ts` | order, "last event" times, recent events |
| `event` | an agent is running between its `SubagentStart` and `SubagentStop`; `PreToolUse` lines are counted as its tool calls; `SessionEnd` ends an earlier interactive run that has no run record |
| `agent_id`, `agent_type` | one agent node per `agent_id`; lines with no `agent_id` belong to the lead (`agent_type` orchestrator) |
| `task_id` | which task an agent node hangs under (architects and the lead hang under the run) |
| `tool_name`, `detail` | recent events in the details panel |
| `project`, `source` | only for earlier interactive runs with no run record |

`session_id`, `tool_use_id` and `cwd` are not read.

## `evals/results.jsonl`

Only lines with a `run_id` (eval runs from PR #30 on). Read: `run_id`, `cost_usd`, `turns`, `pass` and `grade`. `"grade": "graded by owner"` (the `money` task) shows as blocked, "graded by owner", never as a fail.

## What isn't recorded

- **Cost and turns** exist only for finished eval runs, from `results.jsonl`. Interactive runs have no cost record in these files, and there's no per-agent cost anywhere, so those show "not recorded". An agent's "tool calls" is its count of `PreToolUse` lines, not its turns.
- **Earlier interactive runs** have no goal and no task graph: only their log survives, so their tasks come from the `task_id`s in the log, with status unknown.

## Status

Every node gets one of: `running`, `passed`, `failed`, `blocked`, and `pending` (a task not started yet) or `finished` (an agent with no verdict of its own, such as the architect).

| Node | Rule |
|---|---|
| task | `pending` → pending; `in_progress` or `review` → running; `completed` → passed; `blocked` → blocked. A task still `in_progress` or `review` when the run ended → failed; a task never started stays pending. A task known only from an earlier run's log → finished (status unknown). |
| implementer | running until its `SubagentStop`. Then: the task's current implementer gets the task's status (`review` → finished); an earlier one for the same task was retried → failed. |
| reviewer | running until its `SubagentStop`. Then: the task's latest reviewer gets the review file's result; an earlier one → failed (its task was retried). |
| architect | running until its `SubagentStop`, then finished |
| lead (orchestrator) | running while the run is; then the run's status |
| earlier interactive run | finished: only its log is left, so there's no verdict |
| run | running while `ended_at` is empty. After it ends: `results.jsonl` `pass` true → passed, `grade` "graded by owner" → blocked, `pass` false → failed; otherwise any blocked task → blocked, no tasks → blocked (it stopped to ask), all tasks completed → passed, else failed. |
| project | running if any of its runs is; else its newest run's status |

## Teams mode

Ignored: the page reads no team config, mailbox or teammate state.
