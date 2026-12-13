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
| `pid`, `pid_started`, `pid_command` | optional; written by `run-record.sh --hook` at the lead's SessionStart (see "Process id" below). Shown under Technical details. Phase 4 uses them to stop a run. |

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
| `tool_name`, `detail` | recent events in the details panel, and the activity feed |
| `last_message` | the agent's last message, cut to 600 characters, on `Stop` and `SubagentStop` (from the hook input's `last_assistant_message`); empty on other events. Shown under Technical details. |
| `project`, `source` | only for earlier interactive runs with no run record |

`session_id` is read only by `usage.sh` (below); `tool_use_id` and `cwd` are not read.

The same file also holds the `AgentUsage` and `RunUsage` lines `usage.sh` appends (see "Cost and turns"). They are read as usage, not as events.

## `evals/results.jsonl`

Approved by the owner on PR #32. Only lines with a `run_id` (eval runs from PR #30 on). Read: `run_id`, `cost_usd`, `turns`, `pass` and `grade`. `"grade": "graded by owner"` (the `money` task) shows as blocked, "graded by owner", never as a fail.

## What isn't recorded

- **Cost and turns** of a run logged before phase 2 (no `usage.sh` lines) and not in `results.jsonl` show "not recorded". An agent's "tool calls" is its count of `PreToolUse` lines.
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

## The watch page: six statuses

The page (phase 2) shows six statuses, each with an icon, a word and an Okabe-Ito color (`docs/dashboard-standards.md` §2). `src/dashboard/view.ts` maps the statuses above onto them:

| Page status | When |
|---|---|
| Working | the run, task or agent is running. A running run of your own with a pending request is **Needs you** instead. |
| Passed | passed |
| Failed | failed. A run whose agent hit `StopFailure` is also **broken**: it shows in "Is anything broken?" until a later run of the same goal passes. |
| Needs you | your own runs only: a pending request (below), a blocked task, or a run that ended with its plan still `DRAFT` with questions |
| Stopped | blocked practice runs ("graded by owner" stays its own wording); a practice run that ended with its plan `DRAFT` ("stopped to ask N questions (this practice expects that)"); a run whose tasks never started; an earlier run with only its log |
| Not started | a task not started yet |

Practice (eval) runs never show **Needs you** and never alert: a blocked practice task shows as Failed, and their questions are listed "for reference" in the Needs-you panel.

## Cost and turns (`usage.sh`, phase 2)

Every field and event below was checked against the docs (https://code.claude.com/docs/en/hooks.md, statusline.md, headless.md, monitoring-usage.md) and against Claude Code 2.1.346. A row marked **observed** works on 2.1.346 but isn't promised by the docs; `test/usage.test.ts` checks it on the 9 saved runs, so a Claude Code update that breaks it fails a test instead of showing wrong numbers.

- **Sources:** `SubagentStop` input has `agent_transcript_path` (documented); every hook input has `transcript_path` (documented). `.claude/hooks/usage.sh` reads them:
  - on `SubagentStop`, one `AgentUsage` line for that agent;
  - on `Stop` (after each of the lead's turns) and `SessionEnd`, one `RunUsage` line: the lead's transcript plus the newest `AgentUsage` line of each subagent. The page shows the newest, so the number grows while a run is going.
- **Line:** `{"ts","run_id","event","session_id","agent_id","agent_type","responses","turns","models","unpriced","tokens":{"input","output","cache_read","cache_write_5m","cache_write_1h"},"cost_usd","price_table"}`. `RunUsage` adds `lead_cost_usd`, `agents_cost_usd` and `agents`.
- **Transcript lines (observed):** a model response is `type: "assistant"` with `message.id`, `message.model` and `message.usage`, split over several lines with the same `message.id`, so it is counted once (the last line wins). `cache_creation.ephemeral_1h_input_tokens` is priced as a 1-hour write; the rest of `cache_creation_input_tokens` as a 5-minute write.
- **Turns (observed):** the number of `type: "user"` lines in the transcript (the prompt and each tool result). For the lead's transcript this equals the `num_turns` Claude Code reports, which `--max-turns` limits, on all 9 saved runs. Subagents' turns are not part of it. The page compares the run's turns with the 80-turn cap.
- **Dollars:** tokens times `dashboard/prices.json`, copied from https://platform.claude.com/docs/en/about-claude/pricing with the date checked. A model missing from the table makes `cost_usd` null and is named in `unpriced`: "not recorded", never $0.
- **How close it is:** on 6 of the 9 saved runs, the sum equals the `total_cost_usd` Claude Code billed (within 1%). On the other 3 it is lower: by 2.2% and 2.7% on two runs whose transcripts are missing some output tokens (cause unknown), and by 36% on the run that was cut off. It was never higher. So:
  - when `results.jsonl` has a run's billed cost (practice runs), the page uses that;
  - otherwise it shows the `usage.sh` sum, marked "≈" and "estimated from the team's logs, which can read a little low".
  - before the run's first `RunUsage` line (under `claude -p` the lead's `Stop` comes only at the end), it shows the sum of the finished agents' `AgentUsage` lines, marked "≥" / "at least". If any of them has no price, the run's cost is "not recorded".
- **Live check (2026-12-13, eval run `20261213T170224Z-7e336c`, task clamp):** the `RunUsage` line on `Stop` and on `SessionEnd` both said $1.0619386 and 23 turns, exactly the `total_cost_usd` and `num_turns` Claude Code reported.
- **Synchronous, with a timeout:** registered without `async` (`SubagentStop` and `Stop` timeout 30 s, `SessionEnd` 10 s), because under `claude -p` async hooks still running at teardown are cancelled. It took 0.54 s on the largest saved transcript (41 MB).
- **Not used:** the status line's `cost.total_cost_usd` (only in an interactive terminal); OpenTelemetry `claude_code.api_request` events (they need a collector; a console-exporter probe printed nothing under `-p`); the `cost-state` line at the end of a transcript (undocumented).

## Process id (`run-record.sh`, phase 2; used by Stop now in phase 3)

- **Source (observed):** a hook's parent process is the Claude Code process of the session. In probes, `$PPID` in every hook under `claude -p` was the pid of `claude`. The docs don't expose a pid.
- **Hook change:** `run-record.sh --hook` at the lead's SessionStart writes `pid`, `pid_started` (`ps -o lstart=`) and `pid_command` (`ps -o comm=`) to `run.json`. If the parent is a shell (`sh`, `bash`, `zsh`, `dash`), it walks up to 3 levels to the process above it.
- **Use:** Stop now (`src/dashboard/talkback.ts`) signals SIGINT only when the run is yours and open, `ps` shows the same start time and command for that pid, and the command's name is `claude`, so a reused pid is never signalled.

## Pending requests

- **Source:** the run's message log, `orchestration/messages/<run_id>.jsonl` (`dashboard/MESSAGES.md`). From phase 3, `.claude/hooks/message.sh` writes it. Events with `v` above 1 are skipped and counted.
- **Pending:** a `question` or `review_request`, the newest revision of its thread, with no valid `reply` (one naming its revision and `body_hash`, given under the same `task_state`), and not expired. The rules are in `src/dashboard/messages.ts`, and `deliver.sh` applies the same ones in jq. Expired: its task's status or attempts, or the plan's first line, changed since it was asked (`task_state`).
- **Risk:** from `body.action` and `body.risk`, by the fixed rule in `docs/dashboard-standards.md` ("Risk badges").

## The four questions from phase 1

1. **How `--max-turns` counts a turn.** Not documented. Observed: `num_turns` is the number of `user` lines in the lead's transcript (the prompt and each tool result), on all 9 saved runs. Subagents' turns don't count. Tested in `test/usage.test.ts`.
2. **Whether `$PPID` is the Claude process in the desktop app.** Still open. The docs say hooks run in the desktop app, but don't describe its processes. It was observed only for `claude -p` (`$PPID` was `claude`). `run.json` records `pid_command`, so the first interactive run on the desktop app shows what the parent is. Phase 4 must check that before it sends any signal.
3. **How long a Stop hook can wait.** Command hooks time out after 600 s by default, and a hook's `timeout` field changes that (documented). No maximum is documented. A Stop hook that waited 70 s worked in the phase 1 probe. Phase 3 waits up to 1500 s under an 1800 s timeout (`deliver.sh`).
4. **The 1.5 s SessionEnd timeout.** Documented: SessionEnd hooks share a 1.5 s budget, raised to the highest `timeout` among them, up to 60 s. `usage.sh` sets 10 s, and took 0.54 s on the largest saved transcript. The `Stop` line after the lead's last turn already holds the final total, so a SessionEnd line cut short loses nothing.

## Teams mode

Ignored: the page reads no team config, mailbox or teammate state.
