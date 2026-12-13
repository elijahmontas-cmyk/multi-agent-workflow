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

`orchestration/reviews/<task_id>.json`, resolved against the folder holding `task-graph.json` (for a finished eval run, `evals/runs/<stamp>-<task>/reviews/`). Only `result` (`pass` / `fail`), `attempt` and the number of `findings` are read. `task-graph.json` names this file as the task's review record. Approved by the owner on PR #32.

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

Approved by the owner on PR #32. Only lines with a `run_id` (eval runs from PR #30 on). Read: `run_id`, `cost_usd`, `turns`, `pass` and `grade`. `"grade": "graded by owner"` (the `money` task) shows as blocked, "graded by owner", never as a fail.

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

## Planned additions (designed in phase 1, built in phase 2)

The owner asked for four things the files above don't record. Every field and event named below was checked against the docs (https://code.claude.com/docs/en/hooks.md, statusline.md, headless.md, monitoring-usage.md) and against Claude Code 2.1.346 with throwaway probe runs on 2026-12-13. A row marked **observed** works on 2.1.346 but isn't promised by the docs. Phase 2 adds a test for it, so a Claude Code update that breaks it fails a test instead of showing wrong numbers.

### 1. Cost and steps for each agent

- **Source:** the `SubagentStop` hook receives `agent_transcript_path` (documented: "SubagentStop hooks receive `stop_hook_active`, `agent_id`, `agent_type`, `agent_transcript_path`, and `last_assistant_message`"). That file is the agent's own transcript.
- **What's in it (observed):**
  - Each model response is a line with `type: "assistant"`, `message.id`, `message.model` and `message.usage`.
  - `message.usage` holds `input_tokens`, `output_tokens`, `cache_read_input_tokens`, `cache_creation_input_tokens` and `cache_creation.ephemeral_5m_input_tokens` / `ephemeral_1h_input_tokens`.
  - One response is split over several lines with the same `message.id`, so it is counted once per `message.id`.
- **Check done in phase 1:** for the eval run of 2026-12-13 15:43, summing these lines over the lead's transcript and the 3 subagent transcripts gave exactly the token totals the run itself reported in `modelUsage`, for both models (Opus: 44 / 14,243 / 639,381 / 64,363; Sonnet: 24 / 5,071 / 162,211 / 40,843).
- **Dollars:**
  - The transcript has tokens, not dollars. The hook multiplies tokens by a price table checked into the repo (`dashboard/prices.json`), copied from Anthropic's official pricing page with the page's URL and date.
  - This is the same basis Claude Code uses, which the status line docs describe as "computed client-side at list price".
  - Phase 2 test: on every saved eval run, the per-agent dollar amounts must add up to the run's `total_cost_usd` within 1%.
  - **Not recorded:** a model missing from the table, shown as such, never as $0.
- **Steps:** the number of distinct `message.id`s (model responses) in the agent's transcript.
- **Hook change:**
  - a new `.claude/hooks/usage.sh`, registered `async: true` on `SubagentStop`;
  - it appends one line to the run's event log, `orchestration/logs/<run_id>.jsonl`:
    `{"event":"AgentUsage","agent_id","agent_type","model","responses","tokens":{...},"cost_usd","price_table":"<date>"}`.

  No new file and no new writer: `event-log.sh` and `usage.sh` both only append to that log.

### 2. Cost and steps for an interactive run

- **Source:** the lead's transcript, from `transcript_path`, a common field on every hook input. `usage.sh` also runs on `Stop` (after each of the lead's turns) and on `SessionEnd`. It sums the lead's transcript the same way as above and adds the `AgentUsage` lines already logged for its subagents.
- **New log line:** `{"event":"RunUsage","responses","cost_usd","price_table"}`. The page shows the newest one, so the number grows while a run is going. For eval runs, `results.jsonl` (`total_cost_usd`, `num_turns`) still wins once the run has finished.
- **Not used:**
  - the status line's `cost.total_cost_usd`: documented, but it only runs in an interactive terminal session, and the team almost always runs headless (see `docs/dashboard-talkback-options.md`);
  - OpenTelemetry `claude_code.api_request` events: documented with `cost_usd` and `agent_id` (v2.1.310+), but they need a collector process, and a console-exporter probe on 2.1.346 printed nothing under `-p`;
  - the `cost-state` line Claude Code writes at the end of a transcript: undocumented, and $0 in the one desktop-app session.

### 3. Process id, for stopping a run

- **Source:** a hook's parent process is the Claude Code process running the session. This is **observed**: in a probe, `$PPID` in every hook was the same pid as `claude -p`, and `ps` named it `claude`. The docs don't expose a pid.
- **Hook change:** `run-record.sh --hook` (SessionStart, the lead only) adds to `run.json`:
  - `pid`, from `$PPID`;
  - `pid_started`, the process start time from `ps -o lstart= -p $PPID`;
  - `pid_command`, from `ps -o comm=`.

  A stop is sent only when all three still match the live process, so a reused pid is never signalled.
- **Read by the page:** `pid` (for "can be stopped"), compared with `ended_at`.

### 4. Pending questions

- **Source:** the run's message log, `orchestration/messages/<run_id>.jsonl`, described in `dashboard/MESSAGES.md`. A question is pending while it has no `reply` or `decision` and hasn't `expired`.
- **Read:** every event in that log, by `id`, `type`, `ts`, `from`, `to`, `refers_to`, `task_id`, `task_state` and `body`. The page shows pending ones in **Needs you**.

### Open questions

1. How `--max-turns` counts a turn. The result reported `num_turns: 23` while the lead's transcript held 16 model responses. Until this is settled, the page labels transcript counts "model responses", and compares only `num_turns` with the 80 limit.
2. Whether a hook's `$PPID` is the Claude process in the desktop app as well as in the terminal. Probed only for `claude -p`.
3. The transcript line format is not documented. Covered by the phase 2 test above.
4. SessionEnd hooks have "a default timeout of 1.5 seconds" (docs). `usage.sh` reads the lead's whole transcript, which may take longer at the end of a long run. The `Stop` line written after the lead's last turn already holds the final total, so the SessionEnd line is a bonus, but phase 2 must time it on the largest saved run.

## Teams mode

Ignored: the page reads no team config, mailbox or teammate state.
