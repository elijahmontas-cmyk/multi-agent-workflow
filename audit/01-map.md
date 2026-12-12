# 01 — Map of the multi-agent team

Read-only map, written 2026-12-12 on Elijah's Mac mini from `main` at `8fd078c`. Claude Code `2.1.345` (`claude --version`). Docs checked against https://code.claude.com/docs/llms.txt and the pages it links: sub-agents, agent-teams, hooks, settings, claude-directory, memory and tools-reference.

Paths are relative to the repo root unless they start with `~`. A line marked **(inferred)** is my reading, not something I read directly in a file, transcript or API response.

## Summary

The team is a coding workflow for this repository. One request, such as "add clamp(n, min, max) with tests", is turned into a written contract, split into tasks, built on git worktree branches and reviewed against the contract. It has four agent definitions in `.claude/agents/`: orchestrator, architect, implementer and reviewer. They sit on two levels: the orchestrator is the lead (level 1) and the other three are its workers (level 2). A person, or another Claude session, starts the lead with `claude --agent orchestrator`, and that makes level 0. Only headless mode (`claude -p`) has run on this Mac. Teams mode (named teammates and messages) is documented but has never been tested (`BUILD_NOTES.md:85`). What the team produces is an unmerged branch per task, plus a spec, handoffs and review files under `orchestration/`. Nothing the team built has reached `main`. The 11 merged PRs were written in project threads (inferred from their `claude/` branch names), not by this team, and Elijah merged each one.

## Hierarchy

```mermaid
flowchart TD
  P["Level 0: Elijah, or a Claude session that runs claude -p"] -->|"claude -p '...' --agent orchestrator"| O["Level 1: orchestrator (main session, opus)"]
  O -->|"Agent subagent_type architect, foreground, no name"| A["Level 2: architect (opus)"]
  A -->|writes| S[("orchestration/spec.md")]
  O -->|"Agent subagent_type implementer, isolation worktree, no name, up to 2 at once"| I["Level 2: implementer (sonnet), one per task attempt"]
  I -->|"commits in"| W[(".claude/worktrees/agent-*  branch worktree-agent-*")]
  I -->|writes| H[("orchestration/handoffs/Tn.md inside the worktree")]
  O -->|"copies the handoff, then Agent subagent_type reviewer"| R["Level 2: reviewer (sonnet)"]
  R -->|writes| V[("orchestration/reviews/Tn.json")]
  O -->|"reads the review; fail and attempt < 3 means a new implementer"| I
  O -->|"final report: branches to merge"| P
```

In teams mode (not tested), the architect and the reviewer would be named teammates, the orchestrator would talk to them with SendMessage, and the TeammateIdle and TaskCompleted hooks would run (`.claude/agents/orchestrator.md:23-28`, `orchestration/README.md:21-30`). Implementers are always plain subagents (`orchestrator.md:56`).

## Agent table

| Name | Level | Called by | How it starts | Model | Tools | Input | Output, and where it goes | File |
|---|---|---|---|---|---|---|---|---|
| orchestrator | 1 | A person or a Claude session | Main-session agent through `--agent orchestrator`, interactive or `claude -p` (`orchestration/README.md:73-89`) | `opus` (`orchestrator.md:4`). It ran as claude-opus-5-5 (run4 result, see the trace) | `Read, Grep, Glob, Write, Agent, Bash, SendMessage, TaskCreate, TaskGet, TaskList, TaskUpdate` (`orchestrator.md:5`). Grep and Glob are dropped because Bash is listed. The task tools and SendMessage are missing in headless runs (see "Ignored configuration") | The user's goal as the prompt, plus `CLAUDE.md` and the files it reads (`orchestrator.md:34`) | `orchestration/task-graph.json`, copies of handoffs, and a final report to the caller listing the branches to merge (`orchestrator.md:80`) | `.claude/agents/orchestrator.md` |
| architect | 2 | orchestrator | Subagent in headless mode (Agent, no `name`, `run_in_background: false`). A named teammate in teams mode (`orchestrator.md:39`) | `opus` (`architect.md:4`), ran as claude-opus-5-5 (subagent meta) | `Read, Grep, Glob, Write, SendMessage` (`architect.md:5`). No Bash, so Grep and Glob stay. It used both in the run (hook log) | The goal, plus the orchestrator's added constraints (quoted in the trace) | `orchestration/spec.md` with `Status: READY`, and a summary under 500 tokens (`architect.md:51`) | `.claude/agents/architect.md` |
| implementer | 2 | orchestrator | Subagent with `isolation: "worktree"` on the Agent call, no name, foreground. One per task attempt, at most 2 at once (`orchestrator.md:54-58`) | `sonnet` (`implementer.md:4`), ran as claude-sonnet-5-5 (subagent meta) | `Read, Grep, Glob, Edit, Write, Bash` (`implementer.md:6`). Grep and Glob are dropped, so it searched with `find` in Bash (hook log) | task_id, attempt, owned_files, spec sections, base branch, the spec's absolute path, and on a retry the failing log (`implementer.md:9`, `orchestrator.md:57`) | A commit on `worktree-agent-<id>`, a handoff at `orchestration/handoffs/<id>.md` inside the worktree, and a fixed-format report (`implementer.md:36-46`) | `.claude/agents/implementer.md` |
| reviewer | 2 | orchestrator | Subagent per review in headless mode. One named teammate `reviewer` in teams mode (`orchestrator.md:65-66`) | `sonnet` (`reviewer.md:4`), ran as claude-sonnet-5-5 (subagent meta) | `Read, Grep, Glob, Bash, Write, SendMessage`, with `disallowedTools: Edit` (`reviewer.md:5-6`). Bash goes through `reviewer-bash-guard.sh` (`reviewer.md:7-12` and `.claude/settings.json:31-41`) | task_id, attempt, worktree, branch, base branch, handoff path and spec sections (`reviewer.md:15`) | `orchestration/reviews/<id>.json` in a fixed shape (`reviewer.md:33-43`), and a pass or fail line with a summary | `.claude/agents/reviewer.md` |

There are no skills, commands, workflow scripts, GitHub Actions or `AGENTS.md` in the repo. No agent starts any other way.

## Inventory

### Instructions
- `CLAUDE.md:1-8`: four rules (contract first, owned_files, 3 retries, 500-token summaries). It links to `orchestration/README.md` with a Markdown link, not an `@` import, so the README isn't loaded into context automatically (memory docs, "Import additional files"). The orchestrator reads it on its own (`orchestrator.md:34`).
- Not found: `CLAUDE.local.md`, `AGENTS.md`, `.claude/rules/` in the repo or its parent folder. `~/.claude/CLAUDE.md`, `~/.claude/AGENTS.md` and `~/.claude/rules/` don't exist either. No nested `CLAUDE.md` files.
- Docs the agents read: `orchestration/README.md` (130 lines), `orchestration/handoff-template.md` (29 lines) and `orchestration/task-graph.json` (the `schema` entry plus an empty `tasks` list). `BUILD_NOTES.md` (94 lines) is a history of runs 1 to 5, and no agent is told to read it.

### Agents
Four files, all listed in the table: `.claude/agents/{orchestrator,architect,implementer,reviewer}.md`. Every frontmatter field they use (`name`, `description`, `model`, `tools`, `disallowedTools`, `isolation`, `hooks`) is a field the sub-agents docs support. There are no user-level agents (`~/.claude/agents/` doesn't exist).

### Skills, commands, workflows
- Repo: none (`.claude/skills/`, `.claude/commands/` and `.claude/workflows/` don't exist).
- User level, loaded into every session including this team's (inferred, from "skills load from user settings"; nothing in the agent files limits skills):
  - `~/.claude/skills/claude-code-skill-optimizer/SKILL.md`: its frontmatter says `name: packing-list` (line 2), so it doesn't match its folder name.
  - `~/.claude/skills/job-market-scout/SKILL.md`.
  - `~/.claude/skills/notion-dashboard-architect/`: an empty folder with no `SKILL.md`.
  - `~/.claude/skills/synced/…`: Anthropic skills synced by the desktop app (docx, pdf, pptx, xlsx and others).
  - The plugin `notion-workspace-plugin@notion-plugin-marketplace` is enabled (`~/.claude/settings.json:2-4`) and has commands and skills under `~/.claude/plugins/cache/notion-plugin-marketplace/notion-workspace-plugin/0.1.0/`. Desktop-synced plugins sit under `~/.claude/plugins/synced/`.
  - None of these relate to the coding workflow. They are out of scope for the team, but listed because they load.

### Enforcement
- `.claude/settings.json:2-4`: `env.CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS = "1"`.
- `.claude/settings.json:6-18` allow: `git status/diff/log/worktree/add/commit`, `.claude/hooks/verify.sh`, `npm run lint`, `npx tsc`, `npm test`, `npm run check-workflow`.
- `.claude/settings.json:19-28` deny: `rm -rf`, `git push`, `git reset --hard`, `curl`, `wget`, and Read of `.env`, `.env.*` and `secrets/**`.
- `.claude/settings.json:31-41`: a PreToolUse hook on Bash runs `reviewer-bash-guard.sh --if-reviewer` for every agent. It only checks calls whose `agent_type` is `reviewer` (`reviewer-bash-guard.sh:37-45`).
- `.claude/settings.json:42-61`: TeammateIdle and TaskCompleted run `verify.sh` on the main checkout.
- `.claude/agents/reviewer.md:7-12`: a frontmatter PreToolUse hook runs the same guard with no flag.
- `.claude/hooks/verify.sh` (93 lines): runs install when needed, then lint, typecheck and test, and exits 2 with `verify failed at <step>`.
- `.claude/hooks/verify-commands.sh:9-11`: `npm run lint`, `npx tsc --noEmit`, `npm test`.
- `.claude/hooks/reviewer-bash-guard.sh` (104 lines): allows one command per call from an allowlist (lines 91-102), and blocks shell metacharacters (lines 74-77), `--output` (79-81) and `find` actions that run or write (83-89).
- `src/` (the `check-workflow` checker, 705 lines) and `test/` (668 lines, 62 tests): enforcement that runs only when someone calls it, not a hook. The orchestrator calls it (`orchestrator.md:48,78`).
- User level: `~/.claude/settings.json` (theme, plugin, push notifications; no permissions or hooks). `~/.claude/settings.local.json` has 72 allow rules, `defaultMode: "bypassPermissions"` (line 77) and `skipDangerousModePermissionPrompt: true` (line 79). See "Ignored configuration" for why it doesn't apply to this repo.
- No `.claude/settings.local.json` in the repo. No managed settings found (not looked for beyond `~/.claude`).

### Connections
- No `.mcp.json` in the repo. The enabled Notion plugin brings an HTTP MCP server, `https://mcp.notion.com/mcp` (`~/.claude/plugins/marketplaces/notion-plugin-marketplace/.mcp.json`). The four agents list explicit `tools` without MCP tools, so they can't call it (inferred from the `tools` field rules).
- Environment variables: the repo sets `CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS=1`. Today's headless runs ran under `env -i` with only `HOME`, `USER`, `PATH`, `TERM` and `LANG` (the launch command in `~/.claude/projects/-Users-<user>-Claude-Code-Agent-Team/bf78d36b-….jsonl`), so no other `CLAUDE_*` variables reached them. `~/.zshrc`, `~/.zprofile` and `~/.bash_profile` set no `CLAUDE_` or `ANTHROPIC_` variables.

### GitHub
`gh` isn't installed on the Mac. The repo is public, so I read it through the unauthenticated REST API instead.
- `.github/` doesn't exist: no workflows, CODEOWNERS, or PR or issue templates. `GET /actions/workflows` returns `total_count: 0`.
- Branch rules on `main`: `GET /branches/main` says `protected: false`, and `GET /rules/branches/main` and `GET /rulesets` both return `[]`. The classic protection endpoint needs authentication (401), but `protected: false` already answers it.
- PRs 1 to 11: all merged, all opened and merged by `elijahmontas-cmyk`, from `claude/…` branches. Every PR has 0 reviews, 0 inline comments and 0 conversation comments.
- Remote branches still present: `claude/hook-tests`, `claude/project-thread-{06pndt,hrcq7c,nk8u6k,tckwsf}` and `claude/verify-commands` (`git branch -a`).

## Trace of one real task

The most recent full run: headless run 4 of the session in `~/.claude/projects/-Users-<user>-Claude-Code-Agent-Team-multi-agent-workflow/da5e0e50-c288-45e6-bdef-0f48fea83568.jsonl`, on 2026-12-12 from 13:43:53 to 13:46:27 (your time, UTC−5). Its subagent transcripts are in that session's `subagents/` folder.

1. **Request.** A Claude session working in the parent folder (`~/.claude/projects/-Users-<user>-Claude-Code-Agent-Team/bf78d36b-….jsonl`, at 18:43:52 UTC) ran:
   `env -i HOME=… PATH=… "<claude>" -p "Read orchestration/README.md and run the workflow for: add a pure function clamp(n, min, max) in src/clamp.ts … Keep it to a single task." --agent orchestrator --permission-mode acceptEdits --settings $S/extra-settings.json --output-format stream-json --verbose`
   `extra-settings.json` adds a PreToolUse hook on every tool that logs the hook input to `hook-inputs.jsonl` in that session's scratchpad. It's a test harness, not part of the repo.
2. **Start.** The orchestrator read the README and `task-graph.json`, found no `spec.md`, and ran `git status` (transcript lines 31-43).
3. **Contract.** It called Agent with `subagent_type: "architect"` and `run_in_background: false`, and no name (line 59). The architect used Glob, Read, Grep and Write (hook log), wrote `orchestration/spec.md` with `Status: READY` and nine criteria, AC-1 to AC-9, and returned after 61 s (line 70).
4. **Plan.** The orchestrator wrote T1 into `task-graph.json` and ran `npm run check-workflow`, which printed `check-workflow: ok (spec READY, 1 task(s), 0 review(s))` (lines 85-88).
5. **Dispatch.** It set T1 to `in_progress` (line 94) and started the implementer (line 96). This is the delegation message, quoted exactly:

   > Task T1, attempt 1: "Add clamp function and node:test tests".
   >
   > - owned_files: src/clamp.ts, test/clamp.test.ts (edit only these, plus your handoff).
   > - Base branch: main.
   > - Spec (not committed, so read it from the main checkout by absolute path): <home>/Claude Code Agent Team/multi-agent-workflow/orchestration/spec.md
   > - Relevant sections: Interfaces, Data shapes, Acceptance criteria AC-1 through AC-9, Task split "### T1", Risks (note the -0 rule: use < and > comparisons, not Math.min/Math.max).
   > - Use the exact test names given in the acceptance criteria.
   > - Run `.claude/hooks/verify.sh` in your worktree to check lint, typecheck and tests. Commit on your worktree branch with a message starting "T1: ". Fill in the handoff from orchestration/handoff-template.md inside your worktree.
   > - If you need any file outside owned_files, stop and say so instead of editing it.
   >
   > Report your worktree path, branch, commit hash and handoff path.
   >
   > Return a summary under 500 tokens. Point to files by path; don't paste file contents.

   Agent call input: `{"subagent_type":"implementer","isolation":"worktree","run_in_background":false,…}`.
6. **Build.** The implementer ran these, in order (hook log): `git status`, `find . -path ./node_modules -prune …`, Write ×2, `.claude/hooks/verify.sh`, `git add src/clamp.ts test/clamp.test.ts`, `git commit -m "T1: …"`, Write (the handoff), `git log -1 --oneline`. It reported `commit: 74e6f9f`, `verify passed … 3 of 3 steps ran` on branch `worktree-agent-a5d3932935f5d25b7` (line 109), 23 s after it started.
7. **Handoff.** The orchestrator read the handoff from the worktree, wrote a copy to `orchestration/handoffs/T1.md` and set T1 to `review` (lines 114-121).
8. **Review.** It started the reviewer (line 132). The reviewer ran `git diff --name-only main...<branch>`, `git diff main...<branch>` and `.claude/hooks/verify.sh "<worktree>"`, then wrote `orchestration/reviews/T1.json`:
   `{"task_id":"T1","result":"pass","attempt":1,"failing_log":"","findings":[],"checked_against":"Interfaces; Data shapes; Task split T1; Acceptance criteria AC-1 to AC-9; Risks"}` (line 141).
   The hook log has `agent_type: "reviewer"` on each of its Bash calls, so the guard's `--if-reviewer` check applied. All three commands were on the allowlist.
9. **Result.** The orchestrator set T1 to `completed` and ran `check-workflow` twice more, both `ok` (lines 145-163). Its final report (line 168) gave the branch, worktree, review and handoff, the behaviour the architect chose (NaN `n` returns NaN, `-0` is kept), and "Next steps for you: Merge `worktree-agent-a5d3932935f5d25b7` into `main`".
10. **Cost and time.** 154 s in all. About $0.66 on opus and $0.14 on sonnet (`run4.jsonl` result line, in the test session's scratchpad `/private/tmp/claude-501/s/978674825289/scratchpad/`).
11. **What happened to the output.** At 18:47:35 UTC the launching session ran `git worktree remove --force …`, `git branch -D worktree-agent-a5d3932935f5d25b7` and deleted `orchestration/spec.md`, `handoffs/` and `reviews/` (`bf78d36b-….jsonl`). The clamp code never reached `main`. This was a test run of the workflow, not delivered work (inferred from that cleanup and from `BUILD_NOTES.md:5`).

Other transcripts in the same folder: three earlier clamp runs (`77992411`, `aa2a79f3`, `ab4c380c`). In `77992411` and `aa2a79f3` the architect was a named, background subagent, which PRs 9 and 11 later fixed. There are also guard probes (`70c96e94`, `04d3cb0b`, `f41c0ea5`, `b77c753e`, `0c499188`) and write probes for `.claude/` (`d9501622`, `cb71e24a`, `e3086cb3`, `f3f06ca3`, `32444334`). Runs 1 to 4 in `BUILD_NOTES.md` happened in a cloud container (`/root/…`, `/tmp/claude-0/…`, lines 19-22), and those transcripts aren't on this Mac.

## What the team produces, and where people approve it

- **Produces:** code changes in this TypeScript repo, one branch and worktree per task, plus `spec.md`, `task-graph.json`, handoffs and reviews in `orchestration/`. Every goal so far has been a small test library: slugify/truncate (`BUILD_NOTES.md:14`), pluralize/truncate (`BUILD_NOTES.md:90`) and clamp (transcripts). Who it is for isn't written down in the repo. Elijah says it's for a subscriber website for his credit-building company, and later a content and marketing system (see "Your answers").
- **Approval points today:**
  1. Elijah merges a task branch. The orchestrator can't merge and says so in its report (`orchestrator.md:52,80`).
  2. After 3 failed attempts the orchestrator stops and asks the user (`orchestrator.md:74`, `CLAUDE.md:7`).
  3. An unclear goal: the architect leaves the spec at `DRAFT` and asks, and the orchestrator asks the user (`architect.md:46`, `orchestrator.md:40`). In headless runs that question becomes the final `-p` output (inferred). The earlier cloud runs disabled AskUserQuestion (`BUILD_NOTES.md:21`).
  4. For changes to the workflow itself, Elijah merges each PR on GitHub, with no review recorded (PRs 1 to 11).
  5. Interactive permission prompts, in teams mode only. Headless `acceptEdits` refuses anything not allowed, instead of asking (inferred from the README's trust note at `orchestration/README.md:124`).
- **No person reviews the spec** before implementers start. Only the architect sets `READY` (`orchestrator.md:14`).

## Your answers to my questions

Answered by Elijah in the project chat on 2026-12-12 at 2:35 PM. His words are quoted as he wrote them.

1. **What does the team produce, and who is it for?** "at this moment just general development. i am building a website for subscribers for my credit building company. i also want to make a system for content and marketing. as time goes on i will use this team to build, maintain, support, and secure."
   So the intended outputs are code for a subscriber website, and later a content and marketing system. The intended users are the company's subscribers, and Elijah as the owner. None of this work has gone through the team yet: every run so far was a test goal (see the trace).
2. **Which outputs are slop, and which are good?** "no slop as of yet i just build this agentic team."
   There are no examples either way. The only outputs that exist are the deleted test runs and the workflow PRs 1 to 11.
3. **What must never happen?** "not sure i want this team to be efficient and make decisions on its own for sure."
   He named no new hard rules. The rules in force are the ones the repo already sets: no push (`settings.json:21`), no edits outside owned_files (`implementer.md:15`), no merge by the orchestrator (`orchestrator.md:52`), and no merge by Claude (project instructions). He also stated a goal that pulls the other way: the team should be efficient and make its own decisions.
4. **Which parts do you already suspect?** "no suspect"

## Evidence the audit can use

| Evidence | Where | State |
|---|---|---|
| Lint, typecheck, test | `npm run lint`, `npx tsc --noEmit`, `npm test` (`verify-commands.sh:9-11`) | All pass on `8fd078c`: eslint clean, tsc exit 0, 62/62 tests |
| Workflow checker | `npm run check-workflow` (`src/cli.ts`, `src/workflow.ts:33`) | Passes on an empty `orchestration/`. In run 5 it flagged 12 deliberately broken copies (`BUILD_NOTES.md:92`) |
| Hook tests | `test/hooks.test.ts` (210 lines) | Part of `npm test` |
| Session transcripts | `~/.claude/projects/-Users-<user>-Claude-Code-Agent-Team-multi-agent-workflow/` (15 sessions, 4 with `subagents/`) | Present |
| Per-call hook log for the last run | `/private/tmp/claude-501/s/978674825289/scratchpad/hook-inputs.jsonl`, plus `run1-4.jsonl` stream output | Present, but in a temp folder that a reboot or cleanup can wipe |
| The coordinating session | `~/.claude/projects/-Users-<user>-Claude-Code-Agent-Team/bf78d36b-….jsonl` | Present |
| Run history and findings F1-F7 | `BUILD_NOTES.md:39-94` | Present |
| PRs 1 to 11 | GitHub | Merged, no review comments |
| A patch file | `../orchestration-outside-dot-claude.patch` (outside the repo, 21 KB) | Present, not read |

**Looked for and not found:** CI workflows; CODEOWNERS; PR and issue templates; branch protection or rulesets on `main`; PR reviews or review comments; a written quality standard for output (the closest are `architect.md:39-47`, the review verdict rule at `reviewer.md:29`, and the 500-token limit); example outputs kept in the repo (every spec, handoff and review was deleted after its run, and `orchestration/` holds only the template and an empty graph); transcripts from runs 1 to 3 and run 5 (they ran in cloud containers); any teams-mode run.

## Configuration Claude Code ignores or can't load

| Config | Where | Why |
|---|---|---|
| `Grep`, `Glob` in `tools` | `orchestrator.md:5`, `implementer.md:6`, `reviewer.md:5` | On macOS, Claude Code leaves Grep and Glob out when an agent's `tools` includes Bash (tools-reference, "Glob tool behavior"). The hook log shows the implementer searching with `find`. The architect has no Bash, so it keeps them and used them |
| `TaskCreate`, `TaskGet`, `TaskList`, `TaskUpdate`, `SendMessage` | `orchestrator.md:5`, `architect.md:5`, `reviewer.md:5` | Not available in headless runs (`orchestration/README.md:120`, `orchestrator.md:19`). The run's hook log has no call to any of them |
| `TeammateIdle`, `TaskCompleted` hooks | `.claude/settings.json:42-61` | They never fire headless: `-p` starts no teammates (agent-teams docs: "Claude doesn't spawn teammates" in non-interactive mode), and nothing is marked done in a task list (`README.md:129`) |
| `CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS=1` | `.claude/settings.json:3` | Has no effect under `-p`, for the same reason. It applies only to interactive sessions |
| Reviewer frontmatter `hooks` | `reviewer.md:7-12` | Applied when the reviewer is a subagent. Not applied when it is a teammate: the agent-teams docs list `tools`, `model`, `disallowedTools`, `effort`, `autoCompactWindow`, the body and `mcpServers`, but not `hooks`. `settings.json:31-41` covers that case |
| `isolation: worktree` | `implementer.md:5` | Not applied to a teammate (it isn't in the list above). The orchestrator passes `isolation` on the call and never names implementers (`orchestrator.md:56`) |
| The `orchestration/README.md` link | `CLAUDE.md:3` | A Markdown link, not an `@` import, so it isn't auto-loaded. Agents read the README only when their instructions say to |
| `~/.claude/settings.local.json`, including `bypassPermissions` | lines 1-80 | The docs define `settings.local.json` as project-local (`.claude/settings.local.json`). `~/.claude/settings.local.json` therefore applies only to sessions whose project root is your home folder, not to this repo (inferred from the settings docs, "Where settings live" table and line 40) |
| `~/.claude/skills/notion-dashboard-architect/` | — | An empty folder with no `SKILL.md`, so nothing loads |
| `~/.claude/skills/claude-code-skill-optimizer/SKILL.md` | line 2 | Loads under the name `packing-list`, not its folder name (inferred: the `name` field wins) |
| `~/.claude/skills/.trash/`, `~/.claude/plugins/.trash/` | — | Deleted items. Not loaded (inferred) |
| `BUILD_NOTES.md`, `orchestration/handoff-template.md`, `orchestration/task-graph.json` | repo | Not Claude Code configuration. Agents read them only because their instructions say to |
| `../orchestration-outside-dot-claude.patch` | parent folder | Not configuration. Out of scope |
