---
name: audit-team
description: Re-run the agent team audit against audit/STANDARD.md and write a dated report of what changed since the last scorecard. Started by the owner only.
disable-model-invocation: true
---

# Audit the agent team

Judge every check in `audit/STANDARD.md` again, then report only what changed since the last audit. The first full audit is `audit/02-findings.md`; follow its method.

## 0. Open the run

This work belongs to the audit lane, not to a product. Record it as its own run, so the event log keeps its events apart:

```
.claude/hooks/run-record.sh start --source interactive --project audit --goal "/audit-team"
```

If it says another run is still open, stop and ask the owner whether to end that run first. Don't end it yourself.

## 1. Baseline

- The baseline is the newest `audit/reports/*-scorecard.json`.
- If there is none, the baseline is the scorecard in section 2 of `audit/02-findings.md`. Its drift snapshot comes from `8fd078c`, the commit that audit judged:
  `.claude/skills/audit-team/snapshot.sh 8fd078c`
- Take today's snapshot from the default branch, freshly fetched:
  `git fetch origin main && .claude/skills/audit-team/snapshot.sh origin/main`
- Judge `origin/main`, not a feature branch. If the checkout is on another branch, read files with `git show origin/main:<path>`.

## 2. Gather the evidence once

Write the command evidence the reviewers need to `audit/reports/work/<date>/evidence.md`, with each command next to its output. Leave out anything that holds a secret, an email address or a home folder path.

- `npm run lint`, `npx tsc --noEmit`, `npm test`, `npm run check-workflow`.
- `ls -l .claude/hooks`, and one run of each hook that shows it blocks.
- `gh api repos/<owner>/<repo>/rulesets` and `gh api repos/<owner>/<repo>/branches/main/protection`. If `gh` is not available, write that, and leave the section 8 checks it affects as UNKNOWN.
- The samples for section 11 are the 10 newest run outputs, taken from `evals/runs/` (local, gitignored), `evals/results.jsonl`, `audit/evals/runs/` and `orchestration/`.

## 3. Judge, with read-only reviewers

Start five reviewers in parallel. Use the built-in `Explore` subagent. It has no Edit, Write or NotebookEdit tool and starts without CLAUDE.md, so each reviewer starts from a clean context. It still has Bash, so the brief below forbids any command that changes a file. One reviewer per group:

- sections 1 to 5
- sections 6 and 7
- section 8
- sections 9 and 10
- section 11

Give every reviewer the same brief:

- **Objective:** judge each check in its sections as PASS, FAIL, UNKNOWN or N/A. A check passes only with evidence.
- **Evidence:** cite the file and line, or a command and its output from the evidence file. For a claim that something is absent, give the search that was run and what it returned.
- **Docs:** before judging any Claude Code feature (frontmatter fields, hook events, settings, skills, agent teams), confirm it in the current docs, starting from https://code.claude.com/docs/llms.txt. Cite the page. If the docs do not settle it, answer UNKNOWN.
- **Out of scope:** fixing anything, writing any file, and any command that changes a file, a branch or a setting.
- **Return:** JSON only, one entry per check, as `{"id","verdict","evidence","doc"}`, under 500 tokens per section.

## 4. Try to disprove every FAIL

Start one more fresh `Explore` subagent that has not seen the reviewers' reasoning. Give it only each FAIL's check text and cited evidence, and ask it to disprove each one from the repo, the evidence file and the docs. For each FAIL, it answers one of:

- **upheld**
- **narrowed**, saying what part is wrong
- **disproved**, with evidence

Then apply its answers:

- A disproved FAIL becomes PASS or UNKNOWN, whichever the evidence supports.
- A narrowed FAIL keeps only the part that stands.

## 5. Compare and write the report

1. Write `audit/reports/<YYYY-MM-DD>-scorecard.json`. It holds today's snapshot, every check's final verdict with its evidence, and each disprover's answer. It is the baseline for the next audit.
2. Write `audit/reports/<YYYY-MM-DD>-audit.md`. It lists only what changed since the baseline, under these headings:
   - **New failures:** checks that were PASS, UNKNOWN or N/A and are now FAIL. Give the evidence and the disprover's answer for each.
   - **Fixed:** checks that were FAIL and are now PASS, with evidence.
   - **Other verdict changes:** for example PASS to UNKNOWN.
   - **Drift,** found by comparing the two snapshots:
     - agents added or removed
     - an instruction file or agent prompt that grew by more than 10 lines
     - a hook, deny rule or CI workflow that was removed or changed
     - a `maxTurns` that was removed
     - fewer test calls, or a test file that was removed
     - a skill that lost `disable-model-invocation`

     Name the file and the numbers for each.
   - **Not judged:** checks left UNKNOWN, and what would settle each.
3. If nothing changed, the report says so in one line.
4. Do not restate unchanged checks.
5. Delete `audit/reports/work/<date>/` only if the owner agrees. Otherwise list it at the end of the report.

## 6. Finish

- Commit the report and the scorecard on a new `claude/audit-<date>` branch cut from the up-to-date default branch, and open a ready-for-review pull request.
- Do not change any other file.
- Never merge.
- End the run: `.claude/hooks/run-record.sh end`.
- Reply with:
  - the count of new failures and fixed items
  - the report path
  - the pull request link
