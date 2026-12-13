# How a message from the dashboard can reach a running agent

Checked on 2026-12-13 against the docs (https://code.claude.com/docs/llms.txt) and Claude Code 2.1.346.

## How the team is launched today

From this repo and the session transcripts in `~/.claude/projects/`:

- **Headless, almost always.** `evals/run.sh` runs `claude -p "<goal>" --agent orchestrator --permission-mode acceptEdits --max-turns 80 --max-budget-usd 5 --output-format stream-json --verbose`. Of the 37 orchestrator sessions recorded, 36 have `entrypoint: "sdk-cli"`, which is `claude -p`: 29 in the eval team copy and 7 in this checkout.
- **Interactive, once.** One session on 2026-12-12 has `entrypoint: "claude-desktop"`: it ran in the Claude desktop app. None ran from a terminal with `claude --agent orchestrator`, the interactive command in `orchestration/README.md`.

So whatever is chosen must work for a headless run, and should also work in the desktop app.

## The options

| | (1) Inbox file plus hooks | (2) Channels | (3) `claude -p --resume` | (4) Remote Control |
|---|---|---|---|---|
| **What it is** | The page appends to `orchestration/messages/<run_id>.jsonl`. Hooks that run in every session hand new entries to the agent as context. | An MCP server that "pushes events into your running Claude Code session" | Start a new `-p` process that continues a finished session, with the answer as the prompt | Drive a session from claude.ai or the mobile app |
| **Works headless (`-p`)** | **Yes, tested.** PostToolUse `additionalContext` reached the model; a Stop hook's `{"decision":"block","reason":…}` made it carry on with the message. | **No** for a custom channel: "If you pass it in non-interactive mode with `-p` … Claude Code ignores the flag and the channel doesn't register." | Yes, but only after the run has ended. With `--max-budget-usd` and similar flags, a still-running session "sends nothing and exits with status 1". | Not documented |
| **Reliability** | High. Uses hooks the team already depends on (`event-log.sh`, `stop-gate.sh`). A message lands at the agent's next tool call or stop. A Stop hook waited 70 s for an answer and the run continued. | Events "only arrive while the session is open" and are not acknowledged | `--agent` on resume is not documented. Tools, `--settings` and `--add-dir` "must be passed again". Two resumes at once can lose messages. | Depends on a connection to Anthropic |
| **Safety** | Local files only. No new network surface beyond the page's own server. | Needs a local MCP server; the docs warn that a page in a browser can reach a 127.0.0.1 handler | Local, but spawns a process with the run's permissions | All traffic goes through the Anthropic API, and the transcript is stored there. Not local-only. |
| **Preview status** | Hooks are a stable, documented feature | **Research preview:** "The --channels flag syntax and protocol contract may change" | Stable | Stable, but needs a Pro/Max/Team/Enterprise login; "API keys are not supported" |
| **Fit** | Good: works for headless and desktop runs, for the lead and for one agent (hooks see `agent_id`) | Poor: doesn't run in headless, which is 36 of 37 runs | Fallback only: to answer a run that already ended | Comparison only: not local, not for headless |

## Stopping a run

Your default was "an interrupt signal (SIGINT, so the current turn finishes)". The evidence says SIGINT **does not** let the turn finish:

- **Probe:** a headless run was in the middle of `sleep 20` when it got SIGINT at 8 seconds. The tool call was cut off, and the process exited 1 second later.
  - Result: `"subtype":"error_during_execution"`, `"terminal_reason":"aborted_tools"`, no answer.
  - SessionEnd fired with reason `other`, so `run.json` was closed.
- **Docs agree:** "To end the turn instead, send SIGINT." SIGTERM "leaves the turn that was in progress unfinished" and exits with 143.

**Recommendation:** two kinds of stop, both confirmed by the owner first.

Approved by the owner on 2026-12-13: both buttons, and "Stop now" asks for confirmation first.

1. **"Stop after this step"** is the default. It is a `stop_request` delivered through the inbox. The lead finishes its current step, records where it got to, and ends. This is how to get "the current turn finishes".
2. **"Stop now"** sends SIGINT to the run's recorded process. Use it when the team isn't responding. The page says plainly what it does: "This interrupts what the team is doing right now. Work in progress may be left unfinished."

The process to signal comes from `run.json`: `pid`, `pid_started` and `pid_command`, recorded by the SessionStart hook (`dashboard/CONTRACT.md`). In a probe, a hook's `$PPID` was the `claude -p` process. That is observed, not documented.

## Recommendation

**(1), the inbox file plus hooks, as you proposed.** Use (3) only as the fallback for answering a run that has already ended. For stopping, use the two-step stop above instead of SIGINT alone.

The inbox gets one improvement over "the lead checks between tasks": when the lead stops to ask, the Stop hook keeps the run open and waits for the answer. The run then carries on by itself, as it did in the probe, instead of ending and needing a resume.

## Open questions

1. **The longest a Stop hook may wait:** answered from the docs in phase 3. Command hooks default to 600 s, `timeout` changes it, and no maximum is documented; a hook that times out is cancelled and its output dropped. `deliver.sh` waits up to 1500 s under an 1800 s timeout, and the page says "Still waiting for you. The run pauses at <time>". The docs also cap stop-hook continuations at eight in a row.
2. **The desktop app, and interactive terminals:** still open. Whether a hook's `$PPID` is the session's own process in the desktop app is not documented. For an interactive terminal the docs describe only Ctrl+C (the first press interrupts, a second exits), so SIGINT there may interrupt the turn rather than end the session. Stop now refuses any process whose command isn't `claude`.
3. **Long subagent calls:** a message reaches the lead only after its current call returns. While the lead waits on a builder, the lead's own hooks don't fire, so the hand-off is at the next step. A message to that builder (phase 4) goes through the builder's own hooks, which do fire. Answered in "Messages to one agent" below.

## Messages to one agent (phase 4)

What the docs say, from https://code.claude.com/docs/en/hooks.md and sub-agents.md, on 2.1.346:
- **Tool events in subagents:** "When a subagent calls a tool, tool events such as PreToolUse and PostToolUse fire the same configured hooks as in the main conversation." The input carries `agent_id` and `agent_type`.
- **`additionalContext`:** it "inserts it into the conversation at the point where the hook fired". The docs don't say outright whether that means the subagent's conversation.
- **SubagentStop:** it receives "stop_hook_active, agent_id, agent_type, agent_transcript_path, and last_assistant_message". `last_assistant_message` "contains the text content of the subagent's final response". The exception is a subagent that ends with a handback, where it holds the closing text instead.
- **Worktrees:** `CLAUDE_PROJECT_DIR` "still points at the directory the session started in". The docs don't cover a subagent's worktree specifically.

The probe, on 2026-12-13, in a scratch repository. A PostToolUse hook added one note to each subagent's first tool call. Two agents ran, one plain and one with `isolation: worktree`. It cost $0.17 for three runs.
- **Where the note lands:** in the subagent's own conversation, not the lead's, for both agents.
- **Worktree paths:** for the worktree agent, the hook's `CLAUDE_PROJECT_DIR` was the main checkout and its `cwd` was `.claude/worktrees/agent-<id>`.
- **Without an instruction:** both agents saw the note and refused it as untrusted text in a tool result.
- **With an instruction:** each agent's prompt said messages starting "Message m-… from the owner" come from the delivery hook and should be followed. On Sonnet, both followed it and named the message id in their final report. On Haiku, both still refused.
- **The final report:** `last_assistant_message` at SubagentStop held it, with the message id.

The contract that follows from this is in `dashboard/MESSAGES.md`, "Free-form messages (phase 4)".
