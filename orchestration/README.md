# Multi-agent workflow

The team builds code for a credit-building company: a website for its subscribers first, then a content and marketing system. What done means, and what counts as slop, is in [QUALITY_BAR.md](QUALITY_BAR.md).

One lead plans and routes the work. An architect writes the contract. Implementers build tasks in separate git worktrees. A reviewer checks each task.

## Flow

```
user -> orchestrator (lead) -> architect -> spec.md

orchestrator -> implementer A (worktree) | implementer B (worktree)   (parallel if owned_files do not overlap)

implementers -> handoffs -> reviewer -> review.json

fail -> orchestrator -> new implementer with exact log (max 3) -> then ask user

pass -> task completed -> TaskCompleted hook runs verify.sh
```

## Agents

| Agent | Runs as | Model | Writes |
|---|---|---|---|
| orchestrator | the main session, as lead (`--agent orchestrator`) | opus | `orchestration/` only |
| architect | named teammate `architect` (a subagent when headless) | opus | `spec.md` only |
| reviewer | named teammate `reviewer` (a subagent when headless) | sonnet | `reviews/<task_id>.json` only |
| implementer | a subagent with worktree isolation, one per task, no name | sonnet | its task's owned_files, plus its handoff inside its worktree |

- Teammates start in the lead's permission mode, not the `permissionMode` in their agent file. Limits live in `.claude/settings.json` permission rules and in hooks.
- The orchestrator spawns implementers with `isolation: "worktree"` on the Agent call and no `name`. A named Agent call starts a teammate even when the agent file sets `isolation`.
- Headless runs (`claude -p`) start no teammates. Every named agent runs as a plain subagent and returns its report to the lead, which then works without messages.

## Files

```
CLAUDE.md                                  rules summary, points here
.claude/settings.json                      agent teams on, permissions, reviewer guard, TeammateIdle + TaskCompleted hooks
.claude/hooks/verify-commands.sh           the lint, typecheck and test commands (an empty one is skipped)
.claude/hooks/verify.sh                    installs deps if needed, runs them in order; exit 2 with "verify failed at <step>" on failure
.claude/hooks/reviewer-bash-guard.sh       PreToolUse guard for the reviewer's Bash calls
.claude/hooks/write-scope.sh               PreToolUse guard: each agent writes only its own artifacts, and not with shell commands
.claude/hooks/stop-gate.sh                 Stop/SubagentStop gate: orchestrator runs check-workflow --final, implementer runs verify.sh
.claude/agents/{orchestrator,architect,implementer,reviewer}.md
orchestration/spec.md              the contract (written by the architect)
orchestration/task-graph.json      mirror and log of the task list (written by the orchestrator)
orchestration/handoff-template.md  what every implementer fills in
orchestration/handoffs/<id>.md     handoffs, copied here from the worktrees by the orchestrator
orchestration/reviews/<id>.json    review results (written by the reviewer)
src/                                       the workflow checker (npm run check-workflow), tests in test/
test/hooks.test.ts                         runs the shell hooks against temp folders
```

## Task states

The built-in task list is the source of truth. It has three states: pending, in progress and completed. A pending task whose dependencies aren't completed shows as blocked there.

`task-graph.json` mirrors it with five: `pending | in_progress | blocked | review | completed`. **`blocked` and `review` are log states only.** The built-in list shows them as pending or in progress. Here `blocked` means 3 failed attempts and waiting on you, and `review` means waiting on the reviewer.

## Before the first run

1. Make this a git repository with at least one commit, and commit `.claude/` and `CLAUDE.md`. Worktrees branch from the default branch, so an uncommitted `.claude/` is missing from every implementer's worktree.
2. Set `LINT_CMD`, `TYPECHECK_CMD` and `TEST_CMD` in `.claude/hooks/verify-commands.sh`. Add each one to `permissions.allow` in `.claude/settings.json` as `"Bash(<command> *)"`.
3. Install `jq`. The reviewer guard blocks the reviewer's every command without it.
4. Nothing to do for dependencies in fresh worktrees. When the target has a `package.json`, verify.sh runs `npm ci` (or `npm install` with no lock file) before lint, but only when `node_modules` is missing or `package.json`/`package-lock.json` changed since its last install. Agents don't run npm themselves, so no extra allow rule is needed. The first run in each worktree needs registry access. Override with `INSTALL_CMD` in verify-commands.sh, or set it to `""` to skip the step.

### Settings beyond the base spec

`.claude/settings.json` also has these:

- `"Bash(git add *)"` and `"Bash(git commit *)"` in `permissions.allow`. Implementers commit on their worktree branch so the reviewer can run `git diff <base>...<branch>`. Push stays denied.
- `"Bash(gh pr merge *)"`, `"Bash(gh * pr merge *)"` and `"Bash(gh api *merge*)"` in `permissions.deny`, next to `git push`: the owner merges. Agent sessions act on GitHub with the owner's account, and the ruleset on main requires no approval, so an agent's merge would look like the owner's and nothing else would stop it (audit check 8.1). `gh api *merge*` covers the REST merge endpoint and the GraphQL `mergePullRequest` mutation; it also refuses read-only API calls whose text holds "merge", so read merge history with `git log`. Like every Bash rule, these match the command text, so they block the direct routes, not a script or `sh -c` that merges.
- `"Bash(.claude/hooks/verify.sh *)"` in `permissions.allow`, so implementers and the reviewer can run verify.sh without a prompt, which headless runs need. Call it exactly as `.claude/hooks/verify.sh`.
- A `PreToolUse` hook on `Bash` that runs `reviewer-bash-guard.sh --if-reviewer`. It checks only calls whose `agent_type` is `reviewer` and lets every other agent through. It covers the reviewer as a teammate, since the docs don't say frontmatter hooks apply to teammates. When the reviewer runs as a subagent, its frontmatter hook runs the same guard too.

## How to run

Interactive, with teammates:

```bash
claude --agent orchestrator
```

Interactive, with teammates in tmux panes:

```bash
claude --agent orchestrator --teammate-mode tmux
```

Headless (no teammates, agents run as subagents):

```bash
claude -p "Read orchestration/README.md and run the workflow for: <goal>" --agent orchestrator --permission-mode acceptEdits --max-turns 80 --max-budget-usd 5
```

The caps stop a stuck run. Runs so far used 6 to 33 turns and $0.46 to $0.94 for a one-task goal; raise them for larger goals. Each agent also has a `maxTurns` in its frontmatter (architect 30, implementer 40, reviewer 25). A subagent that hits it returns a result marked partial, which the orchestrator treats as a failed attempt.

## Checking the artifacts

`npm run check-workflow` reads `orchestration/` and prints every place the artifacts break the rules, then exits 1. With no problems it prints `check-workflow: ok` and exits 0. Pass a repo root to check another checkout: `npm run check-workflow -- <path>`. The orchestrator runs it after planning and before its final report (`Bash(npm run check-workflow *)` is allowed for that).

`npm run check-workflow -- --final [--base <branch>]` is the end-of-run gate. On top of the checks below, it requires every task to be completed or blocked (tasks waiting on a blocked one may stay pending), and for each completed task it checks the real branch: the head is the commit the review names, the diff against the base stays inside owned_files (plus the handoff), no test assertion is removed and no test is skipped (`.skip`, `.only`, `.todo` or a skip or todo option), the worktree has no uncommitted changes other than the handoff, and verify.sh passes in the task's worktree. The base defaults to the branch checked out in the main checkout. The Stop hook runs it when the orchestrator finishes.

It checks:

- `spec.md`: the status line. A READY spec also needs every section filled in, `AC-n` criteria that each task covers, `### Tn:` tasks with `owned_files`, `depends_on` and `covers`, no unknown ids, and no dependency cycles.
- Overlapping owned_files (same path, or a directory and a path inside it) in two tasks where neither depends on the other, directly or through a chain. In both `spec.md` and `task-graph.json`.
- `task-graph.json`: field types and states from the `schema` entry; attempts 0 to 3; `blocked` only after 3 attempts; `review` and `completed` need a branch, worktree and handoff; a task can't start before its dependencies are completed; tasks match the spec's owned_files and keep its dependencies (extra ones are fine).
- Contract first: a task past `pending` needs a READY `spec.md`.
- Team size: at most 2 tasks `in_progress` at once, the implementer limit in `orchestrator.md`.
- `reviews/<id>.json`: exactly the shape in `reviewer.md`, a task_id that matches the file name, and `failing_log` empty on pass and filled on fail. A pass needs the reviewed `commit` and a `verify_output` that starts "verify passed in" with no skipped steps. Every finding names an AC or QB id, owned_files or verify, or starts "cannot verify:". A `completed` task needs a pass review for its current attempt; a `blocked` one needs a fail review for attempt 3.

The code is in `src/` (one module per artifact, plus `workflow.ts` for the cross-checks) and the tests in `test/`.

## Permissions and hooks

- Deny beats allow. Rules are checked deny, then ask, then allow, and an allow rule can't make an exception to a deny rule.
- A compound command needs every part allowed. `git status && git push` is denied because of its second part.
- `Bash(git status *)` also matches bare `git status`.
- `Read(./.env)` deny rules also cover Bash commands Claude Code can analyse, like `cat .env`. They don't cover a command that reads files without naming them, like `grep -r`.
- Three gates hold in every mode, headless included:
  - `write-scope.sh` (PreToolUse on Write, Edit, MultiEdit, NotebookEdit and Bash) lets the architect write only `spec.md`, the reviewer only its review, the orchestrator only `task-graph.json` and handoff copies, and an implementer only inside its own worktree, never `CLAUDE.md`, `.claude/` or the workflow records there. In Bash it refuses commands that write files (redirects, `sed -i`, `cp`, `rm` and the like), except the implementer's copy of the handoff template; that reads the command text, so `--final`'s uncommitted-changes check is the backstop. Sessions with no workflow `agent_type` aren't checked.
  - `stop-gate.sh` (Stop, SubagentStop) blocks the orchestrator from finishing while `check-workflow --final` fails, and an implementer while verify.sh fails in its worktree. Each gets one push back; when `stop_hook_active` is set it may stop, so an agent that is truly blocked can still report.
  - The reviewer's Bash guard, above.
- `TeammateIdle` and `TaskCompleted` ignore matchers. When verify.sh exits 2, the teammate keeps working, or the task stays open, with the log as feedback.

## Known limits

- Agent teams are experimental, and so is `--teammate-mode`, which doesn't appear in `claude --help`.
- No nested teams: teammates can't spawn teammates.
- The artifacts live in `orchestration/` at the repo root, not under `.claude/`. Claude Code treats every file under `.claude/` as sensitive: writes there ask for permission even in `acceptEdits` mode and even with a matching `Write(...)` allow rule, so a headless run can't write them at all.
- The lead can't be swapped: the main session is the lead for its whole life. One team per session.
- Headless runs have no teammates, and no task-list tools either. There, `task-graph.json` is the only record.
- In a headless run, a named or background Agent call returns before the agent finishes, and `-p` prints that early reply as a result. The orchestrator spawns every agent without a name and with `run_in_background: false` set explicitly when it has no task tools. Leaving the flag unset still let the architect start in the background in a live run.
- A chained Bash command such as `cat a && ls b` runs without a prompt only when every part is allowed, so the agents run one command per call.
- On native macOS, Linux and WSL builds, Claude Code leaves the Grep and Glob tools out of any agent that has Bash. The orchestrator, implementer and reviewer then search with `grep` and `find` in Bash, which the reviewer guard allows as single commands (no `find -exec`, `-delete` or other actions that run or write). The architect has no Bash, so it keeps Grep and Glob.
- A headless run in a folder you haven't trusted ignores the project's `permissions.allow` rules, so agents can't commit or run tests. Open `claude` in the folder interactively once and accept the trust prompt before the first headless run.
- `/resume` and `/rewind` don't bring back in-process teammates.
- Implementer worktrees branch from the default branch. A task that depends on another only sees that work once it is merged. The orchestrator can't merge, so it asks you.
- Worktrees don't contain `spec.md`, because it isn't committed. The orchestrator gives each implementer its absolute path in the main checkout.
- Worktrees live in `.claude/worktrees/`, which `.gitignore` excludes. `node --test` skips dot-folders. If your test runner doesn't, exclude `.claude/worktrees/`, or a run in the main checkout (such as the TaskCompleted hook) also runs the worktrees' tests.
- The TaskCompleted hook runs verify.sh on the main checkout, not the task's worktree. The per-task check is the reviewer's `verify.sh <worktree>` run. In headless runs there are no task tools, so the hook never fires and the reviewer's run is the only check.
- TeammateIdle runs verify.sh on the main checkout whenever a teammate goes idle. If the main checkout is failing, the architect and reviewer can't fix it and get sent back to work each time. Watch for that loop once tests are configured.
