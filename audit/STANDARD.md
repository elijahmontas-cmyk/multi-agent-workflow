# Agent team standard (version 1)

A check passes only with evidence.

## 1. Definition of good
1.1 The repo states what the team produces and who it is for.
1.2 A written quality bar exists (for example QUALITY_BAR.md): what done means and what counts as slop for each kind of output.
1.3 Every kind of output has at least one check that returns pass or fail: a test, build, lint, schema, link check, source check, or a rubric of yes/no criteria.
1.4 For subjective work, the repo holds real examples of good and bad output.

## 2. Structure
2.1 Every agent and every level exists for a stated reason: independent parallel work, keeping noisy work out of the caller's context, narrower tools, or independent review. A job title is not a reason.
2.2 No level only relays or rewords instructions.
2.3 Work that depends on shared context or runs step by step stays with one agent.
2.4 One writer per file or artifact at a time. Parallel writers own separate files or separate worktrees.
2.5 Orchestration that is the same on every run lives in code (a skill's steps, a workflow script, CI), not in an orchestrator's turn-by-turn judgment.
2.6 Depth and agent count are backed by results or cost data, and a simpler setup (one agent with skills) has been compared.
2.7 The design does not depend on features missing where it runs. Agent teams are experimental and do not form in headless or GitHub Action runs.

## 3. Agent definitions
3.1 Frontmatter is valid and uses only fields Claude Code recognizes. Unknown fields are ignored silently.
3.2 Each description says when to use the agent, is short, and does not overlap another agent's.
3.3 Each agent has one job.
3.4 Tools are the minimum for the job. Reviewers and researchers cannot edit. Only agents that must delegate can spawn agents.
3.5 Model and effort fit the job. Simple mechanical work does not run on the most expensive setting.
3.6 The prompt body holds what the agent cannot discover itself: goal, constraints, definition of done, output format. No persona padding, no tour of the file layout, no generic advice.
3.7 No leftovers from older models: stacked capitals and IMPORTANT, "think hard", "be thorough", "don't be lazy", "keep going until done", or repeated self-check instructions.
3.8 Agents that run unattended have a turn limit or another stop.

## 4. Handoffs
4.1 Every brief states the objective, what done looks like, what is out of scope, the files or context needed, the output format, and where to write results.
4.2 Briefs carry the reasons and the decisions already made, because the receiver starts fresh: it does not see the caller's conversation, loaded skills, or files already read.
4.3 Substantial work is written to files and passed by path, not retold through each level.
4.4 Every return states status (done, partial, blocked), evidence, open doubts, and what was not done.
4.5 The caller checks what comes back before building on it and resolves conflicts between results explicitly.
4.6 Rules say how much delegation a task deserves, so small tasks do not fan out.
4.7 Real briefs found in the transcripts meet 4.1 to 4.4.

## 5. Instructions and context
5.1 CLAUDE.md or AGENTS.md is under about 200 lines and holds only what cannot be read from the repo: commands that verify work, gotchas, decisions.
5.2 Instructions do not contradict or repeat each other across CLAUDE.md, rules, skills, and agent prompts.
5.3 Nothing points to files, commands, or agents that do not exist.
5.4 Procedures live in skills, and path-specific rules live in .claude/rules/, so they load only when needed.
5.5 Every config file sits where Claude Code actually reads it.
5.6 Unused agents, skills, MCP servers, and plugins are removed.

## 6. Verification
6.1 Every producing agent has a check to run and reports the command and its output, not a claim.
6.2 Work is reviewed by an agent that did not produce it, starts with a fresh context, and reviews against the spec or quality bar.
6.3 The reviewer cannot edit (enforced by its tools) and is told what to check and what to skip, so it does not generate noise.
6.4 The reviewer exercises the output where it can (runs it, opens it, checks sources) instead of only reading it.
6.5 The reviewer has concrete criteria and examples, and may answer "cannot verify".
6.6 Review findings are filtered against the original request before anyone acts on them.
6.7 Tests, specs, and examples cannot be weakened to get a pass: they are protected, or changes to them are flagged.
6.8 Facts, numbers, quotes, links, and package names in outputs trace to a source that was actually checked.

## 7. Enforcement
7.1 Rules with no exceptions are hooks, permission rules, or CI checks, not sentences in a prompt.
7.2 A Stop or SubagentStop hook (plus TaskCompleted or TeammateIdle for agent teams) runs the project checks and blocks completion when they fail.
7.3 Hooks used as guarantees are command, http, or mcp_tool hooks. Prompt and agent hooks ask a model, so they are not guarantees.
7.4 Secrets, generated files, and the agent configuration itself are protected by deny rules or PreToolUse hooks.
7.5 The enforced set is small, and each gate has a reason.
7.6 Every hook fires: its script exists, is executable, and has been triggered on purpose at least once.

## 8. GitHub
8.1 The default branch requires a pull request and passing checks, and only a person can approve and merge. The agent's identity cannot bypass this.
8.2 CI runs the same checks as the local gates on every pull request, including agent-authored ones.
8.3 Agents never merge or deploy their own work.
8.4 Workflows that run Claude grant minimal permissions, read credentials from GitHub Secrets, allow-list tools, and set turn limits, timeouts, and concurrency.
8.5 Untrusted text (issues, pull request bodies, comments, forks, bots) cannot steer an agent that holds write access or secrets.
8.6 Changes to .claude/, hooks, workflows, and instruction files require human review through CODEOWNERS or a ruleset.
8.7 Pull requests are small and single-purpose, and each description states what changed, why, and the evidence that it works.
8.8 No agent combines private data, untrusted content, and a way to send data out.

## 9. Limits and failure handling
9.1 Unattended runs have caps on turns, spend, and time.
9.2 Agents have a defined way to stop and report "blocked" to a person instead of guessing.
9.3 Review and retry loops have limits.
9.4 Cost per agent is known, and each agent earns its cost.
9.5 A failed or partial sub-result is never treated as success.

## 10. Evals and learning
10.1 A small set of real tasks (10 to 20) exists, with pass/fail grading tied to the quality bar.
10.2 The set runs before and after any change to agents or prompts, and results are kept.
10.3 Any model-based grader or reviewer has been compared with a person's judgment on a sample.
10.4 Every slop escape becomes a new eval case plus a fix at the strongest layer available: check first, then gate, then instruction.
10.5 Transcripts and outputs are read on a schedule, and stale rules are deleted as well as added.
10.6 The setup is re-tested when the model changes, and scaffolding that no longer helps is removed.

## 11. Slop signals in real outputs (sample at least 10 recent outputs)
Code: work nobody asked for; needless abstraction or options; duplicated logic; dead code; handling for cases that cannot happen; comments that narrate the obvious; tests that assert nothing or mirror the implementation; skipped or loosened tests; values hard-coded to pass a test; placeholders and TODOs; APIs or packages that do not exist; very large pull requests; "done" with no evidence.
Writing: claims that would fit any business; inflated or promotional wording; filler openings and summary endings; formula structures such as groups of three and "not just X but Y"; the same sentence shapes repeated across pieces; facts or numbers with no source; stacked hedges; heavy bold, emoji, or title-case headings; a voice that does not match the approved examples; no detail taken from the source material.
Research and analysis: claims without sources; weak sources; no stated uncertainty; gaps in coverage left unmentioned.
