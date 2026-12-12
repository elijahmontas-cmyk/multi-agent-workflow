# 02 — Findings: the agent team against standard v1

Audit of `main` at `8fd078c` on 2026-12-12, against [STANDARD.md](STANDARD.md), using the map in [01-map.md](01-map.md). Claude Code 2.1.345 on macOS. Read-only: nothing outside `audit/` was changed.

How it was done. Five read-only reviewers ran in parallel with clean contexts, one per group (sections 1 to 5, 6 and 7, 8, 9 and 10, 11 with the slop traces). Each got the same written brief (objective, evidence sources, verdict rules, finding format) and was told to confirm every Claude Code feature in the docs at https://code.claude.com/docs/llms.txt before judging it. Then two fresh subagents that had not seen the reviewers' reasoning got the 45 FAIL claims, with only the claim and its cited evidence, and tried to disprove each one from the repo, transcripts and docs. None of the 45 was disproved outright. 13 were weakened, and the wrong parts are removed below (listed at the end of section 3). So 0 findings were dropped whole and 13 were narrowed.

Evidence paths. Transcripts are in `~/.claude/projects/-Users-<user>-Claude-Code-Agent-Team-multi-agent-workflow/` (written below as `T/`). Run streams and the hook log are in `/private/tmp/claude-501/s/978674825289/scratchpad/` (written as `S/`), which a reboot can wipe; copy it if you want to keep the evidence.

## 1. Verdict

Slop gets through because the last word on "done" is a pass file that one model writes about its own review, and nothing re-checks it: no completion hook fires in the headless mode the team actually runs in, the review file holds no evidence, and `main` has no protection or CI, so a person merging is the only gate. Nobody has written down what good output is, and there is no set of real tasks to measure the team against, so every prompt change ships on one toy run. Most hard rules (who may write which file, test integrity, retry and turn limits) are sentences in prompts, which the team mostly follows today but nothing enforces.

## 2. Scorecard

| Section | PASS | FAIL | UNKNOWN | N/A |
|---|---|---|---|---|
| 1. Definition of good | 1 | 3 | 0 | 0 |
| 2. Structure | 2 | 5 | 0 | 0 |
| 3. Agent definitions | 4 | 4 | 0 | 0 |
| 4. Handoffs | 4 | 3 | 0 | 0 |
| 5. Instructions and context | 4 | 2 | 0 | 0 |
| 6. Verification | 4 | 4 | 0 | 0 |
| 7. Enforcement | 2 | 4 | 0 | 0 |
| 8. GitHub | 2 | 5 | 0 | 1 |
| 9. Limits and failure handling | 0 | 5 | 0 | 0 |
| 10. Evals and learning | 0 | 6 | 0 | 0 |
| 11. Slop signals (30 outputs sampled) | 1 | 2 | 1 | 0 |
| Total | 24 | 43 | 1 | 1 |

Per-check verdicts:
- PASS: 1.3, 2.2, 2.4, 3.1, 3.3, 3.6, 3.7, 4.1, 4.2, 4.3, 4.5, 5.1, 5.3, 5.4, 5.5, 6.1, 6.2, 6.4, 6.8, 7.3, 7.5, 8.5, 8.8, 11 code.
- FAIL: 1.1, 1.2, 1.4, 2.1, 2.3, 2.5, 2.6, 2.7, 3.2, 3.4, 3.5, 3.8, 4.4, 4.6, 4.7, 5.2, 5.6, 6.3, 6.5, 6.6, 6.7, 7.1, 7.2, 7.4, 7.6, 8.1, 8.2, 8.3, 8.6, 8.7, 9.1 to 9.5, 10.1 to 10.6, 11 writing, 11 research.
- UNKNOWN: 11 "voice does not match the approved examples" (no approved examples exist).
- N/A: 8.4 (no GitHub workflow runs Claude: `/actions/workflows` returns `total_count: 0`).

Caveat on all of it: every output the team has produced is a test run of a toy function (`clamp`, `slugify`, `pluralize`). No subscriber-site work has gone through it yet.

## 3. Top findings, ranked

Ranked by how often it happens times how bad the result is.

### F1. "Completed" rests on the reviewer's own pass file, and no gate re-checks it
- Checks: 7.2, 9.5, 4.4, 2.7
- Severity: P0
- Evidence:
  - No Stop or SubagentStop hook in `.claude/settings.json` or any agent frontmatter. The hooks docs (https://code.claude.com/docs/en/hooks) list both, and exit 2 blocks.
  - The only completion gates are TaskCompleted and TeammateIdle (`settings.json:42-61`). Every recorded run is headless, with no task tools in the init tool list (`S/run1-4.jsonl` init: `Read, Write, Task, Bash, SendMessage`), so they never fired. `orchestration/README.md:129` says so. Even when it fires, it checks the main checkout, not the task's worktree.
  - A task becomes `completed` because `orchestration/reviews/Tn.json` says `pass` (`orchestrator.md:70-72`). The orchestrator's Bash can't run verify.sh (`orchestrator.md:13`).
  - The pass file holds no evidence. Real run 4: `{"task_id":"T1","result":"pass","attempt":1,"failing_log":"","findings":[],"checked_against":"..."}` (`T/da5e0e50…` line 141). No commit hash ties it to the branch head, and nothing records what was not checked.
  - `check-workflow` validates shape and consistency only. `src/` makes no git calls (only a field-presence check at `src/taskGraph.ts:115`), so it never re-runs verify.sh or compares the branch to the review.
  - `verify.sh` also exits 0 when steps are skipped ("N of 3 steps ran", `verify.sh:88-93`). That is latent today because all three commands are set.
- How it causes slop: if the reviewer skips or misreads verify.sh, or passes the wrong commit, the task is reported "ready to merge" and nothing downstream notices. The reviewer is a single sonnet run.
- Fix:
  1. Add required `commit` and `verify_output` fields to the review shape.
  2. Add `check-workflow --final`: for each completed task, run verify.sh in its `worktree_path`, check the branch head equals the reviewed commit, and exit 1 otherwise.
  3. Run it from a Stop hook on the orchestrator (frontmatter, or settings.json gated on `agent_type`). Add a frontmatter Stop hook on the implementer that runs verify.sh in its worktree.
- Fix type: check plus gate
- Effort: M

### F2. `main` has no protection, no CI, and agents push as the owner
- Checks: 8.1, 8.2, 8.3, 8.6
- Severity: P0
- Evidence:
  - `GET /branches/main`: `"protected": false`, `required_status_checks.enforcement_level: "off"`. `GET /rules/branches/main`: `[]`. `GET /actions/workflows`: `{"total_count":0}`. No `.github/`, no CODEOWNERS.
  - `d39c5ab` and `0abacf6` were committed by Claude straight onto main before PR 1 (`git log --graph`; `BUILD_NOTES.md:28` "committed and pushed earlier as `0abacf6`").
  - Every PR (1 to 11) was opened from the owner's own account, so GitHub can't tell agent from person, and a required review couldn't be met by the owner on his own account's PRs.
  - The push block is `Bash(git push *)` (`settings.json:21`). The permissions docs say it doesn't match `git -C . push …` and isn't a security boundary.
  - PRs that changed `.claude/` (1, 5, 6, 8, 9, 10, 11) merged with no review. PRs 9 and 10 said "Not live-tested" and merged before their confirming run.
- How it causes slop: wherever an agent has credentials (cloud threads do), unreviewed, unchecked code can reach main, and its commits look like the owner's.
- Fix:
  1. A ruleset on main: require a PR, require status checks, block force-push and deletion, no bypass actors.
  2. One CI workflow on `pull_request` running `npm ci && npm run lint && npx tsc --noEmit && npm test && npm run check-workflow`, set as required.
  3. CODEOWNERS for `/.claude/`, `/CLAUDE.md`, `/orchestration/`, `/.github/`.
  4. Give agents their own GitHub identity (the Claude GitHub App or a machine user) so your approval can be required.
- Fix type: GitHub setting (plus a CI check)
- Effort: S for 1 to 3, M for 4

### F3. Write scopes are prose: the reviewer can rewrite the code it reviews, and any agent can rewrite CLAUDE.md
- Checks: 7.1, 3.4, 6.3, 7.4
- Severity: P1
- Evidence:
  - `reviewer.md:5-6`: tools include `Write`. Only `Edit` is disallowed. Both reviewer hooks match `Bash` only (`reviewer.md:9`, `settings.json:33`). The hook log shows the reviewer making Write calls.
  - `.claude/worktrees/` is an explicit exception to protected paths (https://code.claude.com/docs/en/permission-modes, "Protected paths"), so under acceptEdits a Write into worktree code is auto-approved.
  - "Write only that file" (`architect.md:8`), "Write only inside `orchestration/`" (`orchestrator.md:12`), "Write nothing else, anywhere" (`reviewer.md:33`) and owned_files (`implementer.md:15`, `CLAUDE.md:6`) are sentences only. `git add *` and `git commit *` are allowed for every agent (`settings.json:11-12`).
  - `CLAUDE.md`, `orchestration/README.md` and `handoff-template.md` aren't protected paths and have no deny rule. `.claude/` itself is protected by Claude Code (write probes `T/d9501622…:31` and others: "which is a sensitive file").
- How it causes slop: a reviewer that "fixes" a file and passes it has reviewed its own work, and the uncommitted fix differs from the branch. An agent that edits CLAUDE.md or the README changes the rules for every later run with no review.
- Fix: one PreToolUse hook on `Write|Edit`, keyed on `agent_type`, with an allowed-path table. Architect: `orchestration/spec.md`. Reviewer: `orchestration/reviews/*`. Orchestrator: `orchestration/*`. Implementer: its task's owned_files plus its handoff (read from `task-graph.json`). Deny `CLAUDE.md` and `orchestration/*.md` for all agents. Add the hook to `reviewer.md` frontmatter too, as the Bash guard is.
- Fix type: gate
- Effort: M

### F4. An implementer can weaken its own tests to pass a retry
- Check: 6.7
- Severity: P1
- Evidence:
  - The test file is in the implementer's owned_files (run 4 brief: "owned_files: src/clamp.ts, test/clamp.test.ts", `T/da5e0e50…` line 96).
  - On a retry it receives the exact failing log (`orchestrator.md:73`). Loosening an assertion is the shortest way to pass.
  - The only protection is the reviewer reading the diff (`reviewer.md:23,25`). Nothing checks that assertions tied to acceptance criteria still exist.
  - Narrowed by the challenge: editing `spec.md` itself is unlikely, because it sits outside the implementer's worktree and acceptEdits only auto-approves the working directory (permissions docs). That is inferred from the docs and untested.
- How it causes slop: a retry can turn a failing test into a passing one by deleting or weakening it, and the reviewer judges against the weakened test.
- Fix: the architect names each criterion's test (it already does). `check-workflow` then requires each named `test("<name>"` to exist in the branch's test file, and flags a fail-then-pass retry whose diff removes or changes an `assert` line inside a named test. Store a sha256 of `spec.md` at dispatch and fail if it changes.
- Fix type: check
- Effort: M

### F5. Nobody has written down what good means
- Checks: 1.2, 1.1, 1.4, 6.5
- Severity: P1
- Evidence:
  - No quality bar or slop definition anywhere (search for "slop" and "quality bar" outside `audit/` finds nothing). The nearest are per-task rules: `architect.md:39-47`, and the verdict rule at `reviewer.md:29`.
  - What the team produces is described (`orchestration/README.md:3,8-16`). Who it is for isn't: the subscriber website for your credit-building company appears only in `01-map.md`.
  - No example specs, handoffs or reviews are kept. Every run's artifacts were deleted after the run.
  - The reviewer has concrete criteria from the spec but no examples, and can only answer `pass` or `fail` (`reviewer.md:29,36`; `src/review.ts:13,58`). It has no "cannot verify" outcome.
- How it causes slop: "pass" means only that verify passed, the files stayed in scope, and the architect's own criteria were met. Weak tests, over-built code or wrong criteria aren't defined as failures. That matters more once the work is a real website holding subscriber data.
- Fix:
  1. Add `QUALITY_BAR.md` with yes/no criteria per output (spec, code plus tests, review, final report), including what counts as slop. Point `reviewer.md` at it.
  2. Keep 2 or 3 real reviewed specs and reviews in `orchestration/examples/`.
  3. Allow a `cannot verify:` finding that goes to you, not to a retry.
  4. One line in the README on who the team builds for.
- Fix type: check (rubric) plus instruction
- Effort: M

### F6. No eval set, so prompt changes ship on one toy run
- Checks: 10.1, 10.2, 10.3, 10.4
- Severity: P1
- Evidence:
  - There is no eval directory or graded task list. `test/` (62 tests) tests the checker and hooks, not what the agents produce.
  - `BUILD_NOTES.md` records 5 runs on 3 different toy goals with no stored grades. Its 24-check acceptance script lived in a cloud scratchpad and is gone (`BUILD_NOTES.md:60,79`).
  - PRs 8 to 11 changed agent prompts, each confirmed by one clamp run. Those runs' results live only in temp and session storage (`S/run1-4.jsonl`, `T/`), not in the repo.
  - The reviewer's verdicts have never been compared with a person's. The only cross-check was Claude's own script, on pass cases only (`BUILD_NOTES.md:60,70`).
  - Escapes were mostly fixed by rewording: the early "I'll wait" result took two instruction-only PRs (9 and 11, `orchestrator.md:28`), and F4 placeholder reports were fixed in `implementer.md:34`. Neither got a check or an eval case. PRs 6 and 10 are the exceptions that added checks.
- How it causes slop: a prompt edit or a model change can quietly make output worse, and you find out on real work.
- Fix:
  1. `evals/` with 10 or more small real tasks, seeded from clamp, slugify, pluralize and then the subscriber-site backlog, each with an acceptance script written or approved by you.
  2. A runner that launches each task with caps, runs its acceptance script on the branch, and appends pass/fail, cost and model to a committed `evals/results.jsonl`.
  3. Require a before/after line in any PR that touches `.claude/agents/`.
  4. For the first 10 real tasks, you mark each review agree or disagree, including a few deliberately bad branches.
- Fix type: check
- Effort: M to L

### F7. Unattended runs have no cap on turns, spend or time
- Checks: 9.1, 3.8, 9.3
- Severity: P1
- Evidence:
  - No agent sets `maxTurns` (a supported frontmatter field, https://code.claude.com/docs/en/sub-agents; it returns output "marked as partial").
  - The documented headless command (`orchestration/README.md:88`) and all four real launches (in the coordinating session `bf78d36b…`) have no `--max-turns`, `--max-budget-usd` (https://code.claude.com/docs/en/cli-reference) or timeout.
  - Two loops have no count: "If it fails, fix and run it again" (`implementer.md:26`), and a scope-change restart, which "doesn't count as a failed review" (`orchestrator.md:63`).
  - You want the team to "make decisions on its own" (`01-map.md`, answer 3), which needs a backstop.
- How it causes slop: a stuck loop keeps spending and can widen a task's contract with every scope change, and the run never ends in a clear "partial" that someone looks at.
- Fix: add `--max-turns 60 --max-budget-usd 5` to the README command (today's runs used 6 to 33 turns and $0.46 to $0.94). Set `maxTurns` on implementer and reviewer (about 30). Allow at most 3 verify runs per implementer and 1 scope change per task, then ask you.
- Fix type: gate
- Effort: S

### F8. The fixed sequence lives in an 80-line prompt, not in code
- Check: 2.5
- Severity: P1
- Evidence:
  - `orchestrator.md:30-80` spells out the same steps every run: the READY gate, mirror writes, dispatch, the handoff copy, review, and the 3-attempt counter.
  - `check-workflow` only finds mistakes after they happen.
  - The background-architect bug took two PRs (9 and 11) of rewording to fix.
- How it causes slop: retry counts, routing and gates depend on the lead following every step on every run. A skipped step is caught late or not at all, and each fix is another sentence.
- Fix: move the sequence into a script. Options are a saved workflow (`.claude/workflows/`), or a small Node script that calls `claude -p --agent <name>` per step with caps and counts attempts in code. Keep the four agent definitions. The lead's judgment is then needed only for planning.
- Fix type: remove (the lead's turn logic) plus gate
- Effort: L

### F9. Blocked reports guess at causes, and the blocked path has gaps
- Checks: 11 research/analysis, 9.2
- Severity: P1
- Evidence:
  - Run 1's orchestrator stopped correctly, but told you the cause was "this session isn't interactive and wasn't started with `--permission-mode acceptEdits`" (`T/77992411…` line 85). The run's init line shows `permissionMode: "acceptEdits"` (`S/run1.jsonl`).
  - It recommended a `Write(./.claude/orchestration/**)` allow rule, which the docs say doesn't lift protected-path prompts. The real cause, `.claude/` being a protected path, was found by the coordinating session, not the team, and became PR 8.
  - `orchestrator.md:62-74` routes `needs-scope-change` and pass/fail, but an implementer's `result: blocked` (`implementer.md:23,26,27,39`) falls through to review.
  - The reviewer has no blocked outcome ("Anything else is `fail`", `reviewer.md:29`), so an environment fault uses up a code attempt.
- How it causes slop: the moment you most need an accurate report (a stop) is where the team gave a confident wrong cause and a fix that doesn't work.
- Fix: in the orchestrator's stop path, quote the error verbatim, name what was checked, and label any cause not shown by output as a guess. Send an implementer's `blocked` to you without counting an attempt. Let the reviewer reply `blocked` without writing a review when a required command is refused.
- Fix type: instruction (no harness signal tells these cases apart)
- Effort: S

### F10. Specs reach implementers with known errors, and nobody reviews the spec
- Checks: 11 writing, 4.5 (partial)
- Severity: P2
- Evidence:
  - Run 4's architect wrote a READY spec saying "I could not see the config file" (`T/da5e0e50…/subagents/agent-a5d2196605b97a95e.jsonl` line 46). It then found `eslint.config.js` (line 51) and returned "One line in 'Risks' is wrong" (line 56) without fixing it, though it has Write.
  - The same spec told tests to match `/^clamp: /`. With `assert.throws`, that pattern is tested against `"RangeError: clamp: …"`, so following it literally fails. The implementer quietly used `/^RangeError: clamp: /`, and its handoff credited the spec for it.
  - The orchestrator dispatched anyway and mentioned the error only in its final report (line 168). No person reviews a spec before implementers start (`orchestrator.md:14`).
- How it causes slop: the spec is the single contract for implementer and reviewer. A known-false line and a misleading test pattern reached both.
- Fix: in `architect.md`, re-read `spec.md` before returning and fix any line found wrong. In the orchestrator, send a spec back to the architect when its summary admits an error. Optional: a gate that waits for your OK on specs above a size you choose.
- Fix type: instruction (plus an optional gate)
- Effort: S

### F11. Review findings and claims are not checked mechanically
- Checks: 6.6, 4.4 / 4.7 (reviewer return), 11 code/writing
- Severity: P2
- Evidence:
  - A fail review's `failing_log` goes straight to the next implementer, with no filter against the request or the spec's scope (`orchestrator.md:73`). The fail path has never run on this Mac: all 3 local reviews passed on attempt 1.
  - In run 3, the handoff said "one test per AC with the names the spec lists", and the reviewer repeated "AC-2 to AC-7 … one test for each" (`T/ab4c380c…/subagents/agent-a9e9e87248eb9189b.jsonl:49`, `agent-ae822f8a1d4ff03ac.jsonl:40`). AC-2 had four tests. Narrowed by the challenge: AC-1 and AC-8 were checked by lint/typecheck per the spec, so the code was not wrong, only the claim.
  - The reviewer's return gives a verdict and evidence but no limits or doubts (`T/da5e0e50…` line 136).
- How it causes slop: the reviewer repeats the implementer's summary instead of checking it. Out-of-scope findings would force retries and drift.
- Fix: in `check-workflow`, require each finding in a fail review to name an AC id, the owned_files check, or a verify failure. Check named tests exist (F4). Add `not_checked` to the review shape.
- Fix type: check
- Effort: S

### F12. Every goal gets the full fan-out, never compared with one agent
- Checks: 2.1, 2.3, 2.6, 4.6, 3.5, 9.4
- Severity: P2
- Evidence:
  - Run 4 was one roughly 10-line function. Lead (opus), then architect (opus), then implementer (sonnet), then reviewer (sonnet), strictly in sequence (`T/da5e0e50…` lines 59, 96, 132). It took 154 s and cost $0.797, of which opus was $0.655 (`S/run4.jsonl` result).
  - From token counts, about $0.38 was the orchestrator, $0.27 the architect, $0.08 the implementer and $0.06 the reviewer. That split is inferred from standard price ratios, not billed.
  - No file says why the architect is separate from the lead. No rule says when a task is too small to fan out (`orchestrator.md:16` only caps the count, and `architect.md:43` "Prefer small tasks" pushes toward more). No one-agent baseline exists, and no agent sets `effort`.
  - The separate reviewer is justified by 6.2. The architect split for one-step work is what's in question.
- How it causes slop: each fresh agent loses context (that is where run 4's wrong Risks line came from), and cost grows with no measured gain.
- Fix: run the same eval tasks (F6) with one sonnet agent plus verify.sh plus the separate reviewer, and record cost and grade. If it's as good, add a rule: one task, or under N files, means no architect. Try `model: sonnet` for the orchestrator.
- Fix type: remove plus check
- Effort: M

### F13. Untested teams-mode scaffolding and hooks that have never fired
- Checks: 2.7, 7.6, 10.5
- Severity: P2
- Evidence:
  - Teams mode is the first option under "How to run" (`orchestration/README.md:73-77`) but has never been run (`BUILD_NOTES.md:85`). No transcript has a SendMessage or Task* call.
  - verify.sh has never fired as a TaskCompleted or TeammateIdle hook.
  - The reviewer's frontmatter guard (`reviewer.md:7-12`, no flag) has never been seen firing on its own. Every block in the probes is attributed to the settings.json `--if-reviewer` registration (`T/b77c753e…:35-38`, `T/0c499188…:35-39`).
  - `test/hooks.test.ts` tests the scripts, not the wiring.
  - Narrowed by the challenge: teams mode is documented as supported, not obsolete, and TaskCompleted isn't teams-only in the docs.
- How it causes slop: a gate that has never fired may be miswired, and teams-mode branches in the prompts compete with the headless path that actually runs.
- Fix: either run one interactive teams session with a failing test to see TaskCompleted block, plus one subagent probe with the settings hook removed, or remove the teams-mode branches, the two completion hooks and the unused tools until you need them.
- Fix type: remove or check
- Effort: S

Minor, folded:
- 3.2: descriptions say what each agent does, not when to use it, so an ordinary session in the repo could auto-delegate to `implementer` or `reviewer` with no spec. Add "Use only when dispatched by the orchestrator". Instruction, S.
- 5.2: the four core rules are repeated in `CLAUDE.md:5-8`, `orchestrator.md:14-17,73-74` and the README. Copies have drifted before (`BUILD_NOTES.md:71`, F7). Keep each rule in one place. Remove, S.
- 5.6: about 24 unrelated plugins, ~55 skills and two needs-auth MCP servers (Notion, exa) load into every run, and their notices reach the lead's context (`T/da5e0e50…` lines 21, 49). Launch with `--strict-mcp-config` and `--setting-sources project,local`. It's untested whether that also stops desktop-synced plugins. Gate, S.
- 8.7: PR 7 states no reason. PR 6 bundles a checker rule with an architect change that its squash title dropped. PR 5 is 1,150 lines over 21 files. Add a PR template with What, Why, Evidence and Not tested. Check, S.
- 11 writing: `BUILD_NOTES.md:20,83,84` are stale ("stays empty", the TODO to set check commands, the push of an already-merged branch). Delete them. Remove, S.
- 10.6: models are aliases (`opus`, `sonnet`). Transcripts record the model, but the repo doesn't, and there is no re-test step on a model change. Record the model in eval results (F6). Check, S.

Narrowed by the challenge (the wrong parts are already removed above):
- 1.1: outputs are described, only the audience is missing.
- 1.4: applies to prose outputs only, since code is graded by verify.sh.
- 2.3: the separate reviewer is justified.
- 2.7: run 5 was not `-p`, but teams didn't form there either.
- 4.4 and 4.7: the architect and implementer returns do carry status and risks; the gap is in the review.
- 5.2: it's repetition, not a contradiction.
- 6.7: spec edits are unlikely.
- 8.7: PR 6 does state why.
- 9.5: the CLI's `success` subtype is run status that nothing reads; the real gap is the unchecked review.
- 10.2: run outputs exist in temp storage, not deleted.
- 10.5: teams mode isn't stale.
- 10.6: transcripts record the model.
- Run-3 test mapping: only the AC-2 claim was wrong.

## 4. Slop traces

You named no slop examples, so these are the three weakest of the 30 outputs sampled.

### Trace 1: run 1's blocked report (worst)
- Produced by: the orchestrator (opus), `T/77992411…` line 85.
- Brief: "Read .claude/orchestration/README.md and run the workflow for: add a pure function clamp(n, min, max) … Keep it to a single task." (line 6)
- Output: a confident false cause ("wasn't started with `--permission-mode acceptEdits`") and a fix that doesn't work (a Write allow rule).
- Checks that ran: none on this output. The stop came before planning, so neither check-workflow nor the reviewer ran, and nothing in the workflow reviews the orchestrator's own claims.
- Earliest point it should have been stopped: the orchestrator itself, which had its own permission mode in its init line. After that, only a person or the level-0 session. The coordinating session caught it and found the real cause. Fix: F9.

### Trace 2: run 4's READY spec
- Produced by: the architect (opus), `T/da5e0e50…/subagents/agent-a5d2196605b97a95e.jsonl` line 46.
- Brief (line 1, in part): "Follow the spec format the workflow checker expects … Decide and state behaviour for edge cases … Set the first line to `Status: READY` when complete, or list open questions if you cannot."
- Output: a false line about ESLint, and a test regex that fails if followed literally.
- Checks that ran: `npm run check-workflow` printed ok (it checks structure, not truth). The reviewer checked code against the spec, not the spec itself.
- Earliest point it should have been stopped: the architect at line 51, when it found `eslint.config.js` and still had Write. Next was the orchestrator, which read "One line in Risks is wrong" and dispatched anyway. Fix: F10.

### Trace 3: run 3's handoff and review claims
- Produced by: the implementer (sonnet, `T/ab4c380c…/subagents/agent-a9e9e87248eb9189b.jsonl:49`), repeated by the reviewer (sonnet, `agent-ae822f8a1d4ff03ac.jsonl:40`).
- Briefs:
  - Implementer: "Test names must match the ones listed in the acceptance criteria."
  - Reviewer: "Run `.claude/hooks/verify.sh <worktree path>`, check every criterion, and write the result …"
- Output: "one test per AC", which was wrong for AC-2.
- Checks that ran: verify.sh (twice, passed), check-workflow (ok). The reviewer read the files but skipped the full `git diff` that `reviewer.md` step 3 requires.
- Earliest point it should have been stopped: the reviewer at step 5, with the test file open. No wrong code shipped. Fix: F11 and F4 make this a mechanical check.

## 5. Level verdicts

| Level | Verdict | Reason |
|---|---|---|
| 0: you, or the launching session | Keep | The only approval point (merging), and the only level that caught a wrong cause (trace 1). It needs F2's ruleset and CI so its approval is enforced, not just customary. |
| 1: orchestrator | Merge into code | It routes a fixed sequence that is the same every run (F8), and it is the costliest agent (about $0.38 of $0.80). Keep a model only for planning the task split. Until the script exists, keep it on sonnet with F1's Stop hook. |
| 2: architect | Keep for multi-task goals; merge for single-task goals | There's no stated reason for a separate agent. On a one-task goal it adds about $0.27 and a handoff, and its spec carried the run's only factual error. Writing a contract once for parallel implementers is a real reason when there are several tasks. |
| 2: implementer | Keep | Real reasons: worktree isolation for parallel tasks, and keeping noisy build work out of the lead's context. It is the cheapest agent. Restrict its writes to owned_files (F3). |
| 2: reviewer | Keep | It's the independent review the standard requires (6.2). It runs a fresh context per task and exercises the code with verify.sh. Remove its Write freedom (F3) and make its pass file carry evidence (F1). |

## 6. What works and should be left alone

- `verify.sh` and `verify-commands.sh`: one place for lint, typecheck and test, auto-install in fresh worktrees, exit 2 with "verify failed at <step>". Every implementer and reviewer in the transcripts ran it (6.1, 6.4).
- The reviewer's Bash guard: it allows one command per call, blocks metacharacters, `find -delete`, `-exec` and `--output`, is tested (`test/hooks.test.ts`), and was seen blocking live (7.3, 7.5).
- `check-workflow` (62 tests): owned_files overlap, contract-first, the 3-attempt limit, the 2-implementer limit and review shape (1.3, 2.4).
- Briefs: real briefs carry the objective, files by absolute path, decisions with reasons (for example "note the -0 rule: use < and > comparisons"), and where to write. Summaries point to files instead of pasting them (4.1 to 4.3).
- One worktree per implementer, and one writer per artifact (2.4).
- The retry loop is capped at 3, then you are asked (9.3 for that loop).
- Agent prompts are plain, with no persona padding, IMPORTANT stacks or "be thorough" leftovers (3.6, 3.7).
- The code itself: all four clamp implementations were small, scoped, with no dead code, TODOs or invented APIs, and the run-4 tests would catch a `Math.min/Math.max` version (11 code).
- Honest PR descriptions with "Not covered" and "Not live-tested" sections, and the headless fixes in PRs 8 to 11, confirmed by live runs.

## 7. Unknowns, and what would resolve them

- How teams mode behaves (6.2 for one long-lived reviewer, 7.2, 7.6). You'd need to run one interactive `claude --agent orchestrator` session with agent teams on.
- Whether the reviewer's frontmatter guard fires on its own. Resolved by one probe run with the settings.json registration removed.
- Who clicked merge on PRs 6 to 11, and the verbatim PR bodies. GitHub's unauthenticated API rate-limited us. Provide `gh` or a read token. Even then, `merged_by` would show the same account the agents use.
- Who pushed `d39c5ab` and `0abacf6`. Needs your memory or an authenticated `/events` call.
- The cloud runs 1 to 5 in `BUILD_NOTES.md`. Their transcripts aren't on this Mac, so their claims (including the 24-check script and the 11/11 → 7/7 test counts) can't be re-checked.
- Slop on real work. Everything sampled was a toy function, so rates on website code could differ. The "voice vs approved examples" check is UNKNOWN because no approved examples exist.
- Whether `--setting-sources project,local` also stops desktop-synced plugins from loading. One `-p` run would show it in the init line.
- To act on the fixes, you'd need to provide:
  - real tasks and acceptance criteria for the eval set;
  - your agree/disagree judgment on about 10 review files;
  - the turn and spend caps you accept per run;
  - whether agents get their own GitHub identity, and admin access to set the ruleset.
