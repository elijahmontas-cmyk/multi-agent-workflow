# Message contract: the owner and the team

Every message between the owner and the agent team, in both directions, is one event in one vocabulary. The watch-only page (phase 2) reads these events. Answering (phase 3) and free-form messages (phase 4) add writers, not new formats, so the page never needs reworking when talk-back arrives.

## Where messages live

- **One log per run:** `orchestration/messages/<run_id>.jsonl`, next to the run's event log. For a finished eval run, it moves with the run to `evals/runs/<stamp>-<task>/messages/`, as `run.json` and `logs/` do today.
- **Append-only:** a line is never changed or removed. A correction is a new event that refers to the old one. Git ignores the file, like `run.json` and `logs/`.
- **One writer function:** `.claude/hooks/message.sh`, used three ways:
  - by the dashboard server, for the owner's events (phase 3 on);
  - by agents, through Bash;
  - by the delivery hooks.

  It validates the event, takes a lock (`mkdir`, as `event-log.sh` does for the task graph) and appends one line. Nothing else writes the file. The page's server has no other write path (see `docs/dashboard-safety.md`).

  Usage: `.claude/hooks/message.sh <type> [json]`. The JSON is the second argument (how agents call it, allowed as `Bash(.claude/hooks/message.sh *)`), or standard input when there is none (how the server calls it, with no shell). Fields it sets itself, ignoring any given: `v`, `id` (`m-<yyyymmddThhmmssZ>-<6 hex>`), `ts`, `task_state`, and for a request `revision` and `body_hash`. `run_id` defaults to the open run in `run.json`; `from` and `to` default by type. It prints the new id.

## One event

```json
{"v":1,"id":"m-20261213T154512Z-3f9a1c","ts":"2026-12-13T15:45:12.481Z","run_id":"20261213T154315Z-2f2260",
 "type":"question","from":{"role":"agent","agent_type":"orchestrator","agent_id":""},"to":{"role":"owner"},
 "thread":"m-20261213T154512Z-3f9a1c","task_id":"","task_state":{"status":"","attempts":0,"spec":"DRAFT"},
 "refers_to":null,"body":{}}
```

| Field | Meaning |
|---|---|
| `v` | Format version, `1`. A reader skips events with a higher version it doesn't know, and says so. |
| `id` | Unique: `m-<UTC time>-<6 hex>`. |
| `ts` | When the event was written, UTC, milliseconds. The writer sets it, never the sender. |
| `run_id` | The run, as in `run.json`. |
| `type` | One of the nine types below. |
| `from`, `to` | `{"role":"owner"}`, `{"role":"team"}` (the team lead), or `{"role":"agent","agent_type","agent_id"}` (one agent; the lead has `agent_id` `""`). |
| `thread` | The `id` of the first event in the conversation. The page groups by thread. |
| `task_id` | The task it's about, or `""` for the whole run. |
| `task_state` | A snapshot when the event was written: the task's `status` and `attempts` from `task-graph.json`, and the plan's first line (`DRAFT`/`READY`). Used for expiry. |
| `refers_to` | For answers and receipts: `{"id","revision","body_hash"}` of the event it answers. Otherwise `null`. |
| `body` | Depends on `type` (below). Text fields are plain text; the page never renders them as HTML. |

## The nine types

| Type | From → to | Body | Owner sees |
|---|---|---|---|
| `notify` | team → owner | `{"text","level":"info"\|"broken","wait_until"}` | A line in Activity. `broken` also raises the Broken alert. `wait_until` (set by the delivery hook while it waits) shows "Still waiting for you. The run pauses at …" on the open requests. |
| `question` | team → owner | `{"revision","body_hash","summary","text","options":[{"label","effect"}],"default","action","risk","why","what_changes","undo"}` | An item in **Needs you** |
| `review_request` | team → owner | `{"revision","body_hash","summary","what","action","risk","why","what_changes","undo"}` | An item in **Needs you**, asking for approval |
| `reply` | owner → team | `{"decision":"approve"\|"edit"\|"reply"\|"decline","text","edited"}` | Their decision, timestamped, in the item and in History |
| `direction` | owner → team or one agent | `{"text"}` | Their free-form message (phase 4) |
| `stop_request` | owner → team | `{"mode":"after_step"\|"now","confirmed":true}` | Their stop, then its result |
| `delivered` | hook → (record), `from.role` is `hook` | `{"to_agent_id","via":"PostToolUse"\|"Stop"\|"SessionStart"\|"SIGINT","pid"}` | "Delivered" on the message |
| `read` | agent → owner | `{"agent_id"}` | "Read" on the message |
| `acted_on` | agent → owner | `{"agent_id","text"}` | "Acted on: …" on the message |

- A `question` or `review_request` names its `action`: one of `read`, `change_code`, `delete`, `push`, `spend`. The action sets the risk badge by a fixed rule (`docs/dashboard-standards.md`, "Risk badges"): read is low, change_code is medium, the rest are high, and a missing or unknown action counts as high. `risk` is optional (`low`, `medium` or `high`): an agent may set it to raise the level, and the page ignores it when it is lower than the rule's.
- A `question` or `review_request` must fill in `what_changes` and `undo`. That is what lets the inbox show the exact action, the reason, what will change and how to undo it (standards §3).
- `options` are the choices the team proposes. `default` is the option the team would take, which the owner can **approve**. **Edit** changes it, **reply** answers in the owner's own words, and **decline** says no. All four are a `reply`.

## States the page shows

The state comes from the events. Nothing is stored twice.

- **A request from the team** (`question` or `review_request`) is in one of four states:

  | State | When |
  |---|---|
  | Waiting on you | no valid `reply` yet, and not expired |
  | Answered | a valid `reply` exists |
  | Expired | the task moved on (below) before a valid reply |
  | Replaced | a newer revision in the same thread exists |

- **A message from the owner** (`reply`, `direction` or `stop_request`) moves through these states: **sent** (the event exists), then **delivered**, **read** and **acted on**, as each receipt event arrives. Each state shows with its time.

## Rules

1. **Decisions are durable.** Every owner decision is a `reply`, `direction` or `stop_request` event, with the writer's timestamp. It is appended before anything is delivered to the team, and never edited or removed.
2. **The team acts only on a recorded decision.**
   - The delivery hook hands the team only events already in the log, and appends `delivered` when it does.
   - The team's instructions say to act only on text that arrived with a message id, and to answer with `read` and then `acted_on` for that id.
3. **Expiry.** A request expires once its task moves on: its task's `status` or `attempts`, or the plan's first line, differs from the `task_state` it was asked under.
   - The page shows "Expired: the task has moved on since this was asked."
   - A `reply` records the `task_state` at the moment the owner decided. If that differs from the request's, the reply is invalid: the hook won't deliver it, and the page says why.
4. **Re-approval.**
   - A request that changes is a new event in the same `thread` with `revision` + 1 and a new `body_hash`: the sha256 of its body without `revision` and `body_hash`.
   - A `reply` names the `revision` and `body_hash` it approved. If they don't match the newest revision, the approval doesn't count: the page shows "Changed since you approved it: please look again", and the hook doesn't deliver it.
5. **Order.** Events are read in file order. `ts` is shown, but a later line always wins.
6. **Size.** One event is at most 16 KB. A longer text is cut, with "(cut: N characters)" at the end.

## How messages reach the team

The mechanism is chosen in `docs/dashboard-talkback-options.md`. It is `.claude/hooks/deliver.sh`, on the lead only (an event with an `agent_id` is a subagent's, and is ignored):

- **PostToolUse:** each valid `reply` not yet delivered, and each `stop_request` with mode `after_step`, goes to the lead as `additionalContext`, which the docs say is wrapped in a system reminder. `delivered` is appended first, so each is handed over once.
- **Stop:** the same, as `{"decision":"block","reason":…}`, which the docs say Claude receives as the reason to continue. When nothing is to deliver, the run is your own (`source` `interactive`), no stop was asked, and a request is waiting, it appends a `notify` with `wait_until` and polls the log every 2 s for up to `DASHBOARD_ANSWER_WAIT` seconds (default 1500; the hook's timeout is 1800). With no answer by then it appends "No answer came in time, so the run paused. Its questions stay in Needs you." and lets the lead stop.
- **The text the lead gets** starts "Message m-… from the owner", names the request it answers, and ends with the two commands to run: `message.sh read` and then `message.sh acted_on` with what it did.
- **Limits from the docs:** after stop hooks continue a turn eight times in a row, Claude Code ends it anyway (`CLAUDE_CODE_STOP_HOOK_BLOCK_CAP` overrides that). Practice runs never wait; their questions show for reference.

## Rollout

| Phase | Writers | What the page does |
|---|---|---|
| 2 | none new | Shows **Needs you** from what exists: blocked tasks, broken runs, and a run that ended waiting for answers (only for your own runs: a practice run that ends waiting shows as Stopped, for reference). For that last case it uses the lead's last message, which `event-log.sh` will keep from the Stop hook's `last_assistant_message`. The log format above is read, but nothing writes it yet. |
| 3 (built) | `message.sh` for the team (`question`, `review_request`, `notify`, `read`, `acted_on`); the server for the owner (`reply`, `stop_request`, and `delivered` via `SIGINT` for Stop now); `deliver.sh` (`delivered`, `notify`) | Answer, approve, edit, decline, stop, and **Your decisions** with sent, delivered, read and acted on. |
| 4 | the server (`direction`) | Free-form messages to the lead or one agent, with sent, delivered, read and acted on, and a History page. |

## Example: the money run, phase 3

1. The planner leaves the plan as a draft with 5 questions. The lead appends one `question` (thread T): "Is the amount whole cents or dollars?", with options, the default "Cents", `what_changes` ("the planner marks the plan ready using cents; the builder starts"), `undo` ("send a new answer before the builder starts; after that, ask for a change") and `task_state` (plan `DRAFT`). The lead then ends its turn.
2. The Stop hook sees an open question in the log and keeps the run waiting (see the options page).
3. The owner clicks **Approve "Cents"**. The server appends a `reply` that refers to `{id, revision: 1, body_hash}`, with `task_state` plan `DRAFT`.
4. The Stop hook finds the valid reply, appends `delivered` (via `Stop`), and hands it to the lead as the reason to continue.
5. The lead appends `read`, then `acted_on` ("Planner updating the plan to cents").
