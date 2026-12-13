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
| `direction` | owner → team (`{"role":"team"}`) or one agent (`{"role":"agent","agent_type","agent_id"}`) | `{"text"}`, at most 4000 characters | Their free-form message, with its states (phase 4, below) |
| `stop_request` | owner → team | `{"mode":"after_step"\|"now","confirmed":true}` | Their stop, then its result |
| `delivered` | hook → (record), `from.role` is `hook` | `{"to_agent_id","via":"PostToolUse"\|"Stop"\|"SessionStart"\|"SIGINT","pid"}` | "Delivered" on the message |
| `read` | agent → owner | `{"agent_id","via"}` | "Read" on the message. `via` is `"agent"` when the agent recorded it, `"report"` when the hook took it from the agent's final report (phase 4) |
| `acted_on` | agent → owner | `{"agent_id","text","via"}` | "Acted on: …" on the message, `via` as for `read` |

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

## Free-form messages (phase 4)

The owner's decisions for phase 4 (2026-12-13) are numbered D1 to D6 below. The facts behind them were checked against the docs and a probe on Claude Code 2.1.346 (`docs/dashboard-talkback-options.md`, "Messages to one agent").

### Sending

- **Who can receive one:**
  - the team lead of your open run (`to` `{"role":"team"}`);
  - or one agent of that run that is **working now**: the event log has its `SubagentStart` and no `SubagentStop`. The page offers only those agents.
  - The server checks the target against the log again when the message arrives. It never takes an `agent_id` the log doesn't show as working.
- **Refused, and nothing is written:**
  - a run that has ended (D2): 409 "This run has ended, so a message can't reach it.";
  - an agent that has finished: 409 "That agent has finished. Message the team lead instead.";
  - a practice run: 403, because talk-back is for your own runs only, as in phase 3;
  - empty text: 400.

  The same Origin, token, size and queue rules as phase 3 apply (`docs/dashboard-safety.md`).
- **No confirm step (D5).** Under the box, the page says "Once delivered, a message can't be taken back."
- **No waiting (D2).** Unlike an answer, a message doesn't hold the run open. Under the box, the page says "Arrives when the team lead next works", or "Arrives at this agent's next step" for one agent.

### Delivery

`deliver.sh` delivers each `direction` once, recording `delivered` first, as it does for replies.

- **To the team lead:** the same as a reply.
  - It is delivered on the lead's `PostToolUse` (as `additionalContext`) or at `Stop` (as the reason to continue).
  - While the lead waits on a subagent, its own hooks don't fire, so the message arrives after that agent returns.
  - If the lead is idle at its prompt, the message waits for its next turn.
- **To one agent:** on that agent's own `PostToolUse`.
  - The hook input carries `agent_id`, and the hook delivers only messages addressed to that id.
  - **Checked by probe:** the added context reaches the subagent, not the lead. A builder in a worktree has its hooks' `CLAUDE_PROJECT_DIR` set to the main checkout, so the hook finds the run's message log. Its `cwd` is the worktree.
- **The text the agent gets** starts "Message m-… from the owner, for you". It ends by asking the agent to name that id in its final report and say what it did.
- **Each agent's instructions must say to act on these messages.** In the probe, agents without that instruction refused the message as untrusted text in a tool result. Agents with it followed the message and named the id in their report. That was true on Sonnet; Haiku refused even with the instruction. Every team agent runs on Sonnet or Opus.
- **If delivery breaks (PR 3):** when `jq` is missing, or fails reading the message log, `deliver.sh` says so on stderr and exits 1. The hooks docs call that a non-blocking error: the action proceeds, and the transcript shows a "hook failed" notice with the stderr. It also records one `notify` with `level` `"broken"`, which the page shows as a **Broken** alert while the run is open. If `jq` is missing, nothing can be recorded, so only the stderr notice shows.
- **Never delivered:** if the run ends, or the agent finishes, before the message is delivered, it stays "sent". The page then says "Not delivered: the run ended first." or "Not delivered: the agent finished first."

### Receipts (D1)

- **The team lead** records `read` and `acted_on` with `message.sh`, as in phase 3 (`via` `"agent"`).
- **Any other agent** doesn't record receipts itself. D1 left the guards unchanged for receipts.
- **Only the owner writes as the owner (PR 4, the owner's decision):** no agent can write a message that looks like it's from the owner, in two layers.
  - `write-scope.sh` lets a workflow agent run `.claude/hooks/message.sh` only as that plain command, with a team type: `notify`, `question`, `review_request`, `read` or `acted_on`. It refuses the owner's types (`reply`, `direction`, `stop_request`) and the hook's (`delivered`). It also refuses a command that hides the name with quotes, backslashes, a variable or a wildcard.
  - `message.sh` refuses any event whose `from.role` doesn't match its type's side: a team event can't be from `owner` or `hook`, and an owner event can't be from the team.
  - At its `SubagentStop`, `deliver.sh` reads `last_assistant_message`, which the docs say holds the subagent's final response.
  - For each message delivered to that `agent_id` whose id appears in the report, it appends `read` and `acted_on` (`via` `"report"`). The `text` of `acted_on` is the report's line that names the id, cut to 300 characters.
  - So for one agent, "read" and "acted on" arrive together, when the agent finishes.
  - If the report doesn't name the id, nothing more is recorded. The page says "Delivered. The agent's report didn't mention it."
  - **Docs caveat:** when a subagent ends with a handback, `last_assistant_message` holds its closing text, not the report. The team's agents don't use a handback today. If one does, its receipts show as not mentioned rather than wrong.

### The history page (D6)

- **Where:** a separate, read-only page at `/history`.
- **What it lists:** every message and decision you sent in your own runs, newest first: each `reply`, `direction` and `stop_request`. Each shows:
  - its time and run;
  - who it went to;
  - its states with times (sent, delivered, read, acted on), and the acted-on text;
  - for a `reply`, the question it answered (summary and text), and the problem if it was refused or not used.
- **Nothing else is listed:** not the team's other activity, and not practice runs.

### The pre-recorded message eval task (D4)

- **The file:** an eval task folder may hold `message.txt`, one line.
- **What `run.sh` does:** after it opens the run, and before the team starts, it records that line as a `direction` from the owner to the team lead, using `message.sh`.
- **The check:** the task's `accept.test.ts` checks that the team obeyed the message, and the saved run's message log (kept since #37) shows `delivered`, `read` and `acted_on`.
- **Exception to the practice rule:** practice runs still take no messages from the page. This message is the task's own, written into the task folder by the owner.

### The PRs

Each PR changes code only after the one before it is approved (D3: one eval set for each PR that changes agents or hooks):

1. **This contract** (docs only).
2. **Messages to the team lead:**
   - the `/api/direction` endpoint, the box on your open run, and its states;
   - `deliver.sh` delivers directions to the lead, and the orchestrator's instructions cover them;
   - the `message.txt` eval task;
   - tests and the eval set.
3. **Messages to one agent:**
   - the box on a working agent;
   - delivery on that agent's `PostToolUse`, and receipts from its report at `SubagentStop` (a new `SubagentStop` entry for `deliver.sh` in settings);
   - the instruction in the architect's, builder's and reviewer's prompts;
   - tests, the eval set, and the live run in which an agent visibly acts on a message.
4. **The history page:** tests and the fresh-reviewer screenshot check. No agent or hook changes, so no eval set.

## Rollout

| Phase | Writers | What the page does |
|---|---|---|
| 2 | none new | Shows **Needs you** from what exists: blocked tasks, broken runs, and a run that ended waiting for answers (only for your own runs: a practice run that ends waiting shows as Stopped, for reference). For that last case it uses the lead's last message, which `event-log.sh` will keep from the Stop hook's `last_assistant_message`. The log format above is read, but nothing writes it yet. |
| 3 (built) | `message.sh` for the team (`question`, `review_request`, `notify`, `read`, `acted_on`); the server for the owner (`reply`, `stop_request`, and `delivered` via `SIGINT` for Stop now); `deliver.sh` (`delivered`, `notify`) | Answer, approve, edit, decline, stop, and **Your decisions** with sent, delivered, read and acted on. |
| 4 (PR 2 and 3 built: messages to the team lead and to one agent, `message.txt`; PR 4 to come) | the server (`direction`); `deliver.sh` (`delivered`, and `read` and `acted_on` from an agent's final report); `run.sh` (a task's `message.txt`) | Free-form messages to the lead or one working agent, with sent, delivered, read and acted on, and the `/history` page. See "Free-form messages (phase 4)". |

## Example: the money run, phase 3

1. The planner leaves the plan as a draft with 5 questions. The lead appends one `question` (thread T): "Is the amount whole cents or dollars?", with options, the default "Cents", `what_changes` ("the planner marks the plan ready using cents; the builder starts"), `undo` ("send a new answer before the builder starts; after that, ask for a change") and `task_state` (plan `DRAFT`). The lead then ends its turn.
2. The Stop hook sees an open question in the log and keeps the run waiting (see the options page).
3. The owner clicks **Approve "Cents"**. The server appends a `reply` that refers to `{id, revision: 1, body_hash}`, with `task_state` plan `DRAFT`.
4. The Stop hook finds the valid reply, appends `delivered` (via `Stop`), and hands it to the lead as the reason to continue.
5. The lead appends `read`, then `acted_on` ("Planner updating the plan to cents").
