# Dashboard standards

The dashboard is the owner's window into the agent team and, later, the way the owner talks to it. The owner is not a programmer. Every change to the dashboard is checked against this page before review. A change that breaks a rule here is not done.

## 1. Say it the owner's way

- Write what happened, why, and what to do, in plain sentences. No internal terms on the main page.
  - Not this: `task validate-signup, status blocked, attempts 3, review fail`
  - This: **"Stuck. Needs you. The 'validate signup' task failed review 3 times. Open it to see why and tell the team what to do."**
- Use these words for the team and its work:

  | Internal term | Say |
  |---|---|
  | orchestrator, lead | Team lead |
  | architect | Planner |
  | implementer | Builder |
  | reviewer | Reviewer |
  | run | Run (one piece of work from start to finish) |
  | task | Task |
  | spec, `Status: DRAFT` / `READY` | Plan; "the plan is waiting for answers" / "the plan is ready" |
  | eval run | Practice run |
  | interactive run | Your run |
  | audit run (`/audit-team`, `/slop-report`) | Health check |
  | attempt | Try, shown as "try 2 of 3" |
  | review `pass` / `fail` | "passed review" / "failed review" |
  | `--max-budget-usd 5`, `--max-turns 80` | "$1.20 of the $5 limit", "23 of 80 steps" |

- Task and run names come from their titles in plain case ("validate signup", "Add clamp"), not ids.
- Branch names, agent ids, run ids, file paths and raw log lines appear only behind a **Technical details** control. They are never the only way something is identified.
- Numbers carry units and limits: "$0.69 of $5", "8 of 80 steps", "try 1 of 3", "2 minutes ago".
- Times are local time, and relative when recent ("2 minutes ago", then "10:46 AM").

## 2. Status: six states, never color alone

Every node, row, card and badge shows status as an **icon, a word and a color, all three**. The colors are the Okabe-Ito colorblind-safe palette, and a color means the same thing everywhere on the page.

| State | Word | Icon | Color | Meaning |
|---|---|---|---|---|
| not started | Not started | ○ | grey `#999999`, drawn as an outline only | Planned, nobody has begun it |
| working | Working | ▶ | blue `#0072B2` | Someone on the team is on it right now |
| passed | Passed | ✓ | bluish green `#009E73` | Done, and the check for it passed |
| failed | Failed | ✕ | vermillion `#D55E00` | It went wrong: failed review, crashed, or ran out of budget |
| needs you | Needs you | ! | yellow `#F0E442`, with a black border on the map | Nothing moves until the owner answers or decides |
| stopped | Stopped | ■ | black `#000000` | Ended on purpose before finishing (the owner stopped it, or the run ended with work not started) |

- How each state is decided from the tracking files is in `dashboard/CONTRACT.md`.
- **Broken** means failed for a reason other than a review (a crash, an error, a lost connection, a budget or step limit). It is a failed state with that reason shown in words.
- The palette was checked in a color-blindness simulation (Machado et al. 2009 matrices, full severity). The closest pairs are:
  - Not started / Passed under deuteranopia (ΔE 12), which is why Not started is drawn as an outline only;
  - Working / Passed under tritanopia (ΔE 17).
  - Failed / Needs you under deuteranopia (ΔE 34). With orange `#E69F00` for Needs you it was ΔE 18, and a fresh reviewer with normal vision still mixed up the two, so Needs you uses yellow.

  The icon and word still tell every pair apart, which is why color is never used alone. Reddish purple `#CC79A7` was tried for Stopped and dropped: under deuteranopia it was almost the grey of Not started (ΔE 7).
- Badge text meets WCAG AA (4.5:1): white text on Working and Stopped, and black text on the others (black on the yellow is 15.9:1). Map nodes show the color as a status dot and a left edge, with the word next to it.
- **Dark theme.** The six colors stay the same. Against the dark card (`#171C23`) each has at least 3:1 contrast, except black Stopped (1.2:1), so in the dark theme Stopped keeps its black fill and gets a light border (`#E8E8E8`, 14:1).

## 3. The page, top to bottom

**Feel: calm and polished.** Few words visible at once, generous spacing, big numbers. Detail is one click away, never in the way. Cards have rounded corners, a light border and plenty of padding.

1. **Five-second summary**: three cards, the largest text on the page. Each answers one question:
   - Is anything broken?
   - Is anything waiting on me?
   - What is each agent doing right now?

   Each card is **one bold line plus at most one short sentence**. Everything else sits behind **More**. An all-clear says so in words ("Nothing is broken.").
2. **Today in numbers**: a row of four big numbers under the summary, each with one small line under it:
   - **Runs today**;
   - **Passed today**, as a percentage, with "3 of 4 runs" under it;
   - **Cost today** against the **$25 daily cap**, with a bar. It counts every run started today, your own and practice runs together, because the cap is for the whole team. At 80% ($20) the page warns (see "Daily cap" below);
   - **Waiting on you**, the count of open Needs-you items.
3. **Needs you**, an approval queue. One compact card per request, showing:
   - who asks and about which run;
   - the ask in one line;
   - when it was asked;
   - a **risk badge**;
   - a **Review** button.

   **Review** opens a side panel with the full request: the exact action, why, what changes, how to undo, every question with the team's suggestion, and the answer buttons (phase 3). Related items stay grouped in one card (all of one planner's questions for a run). When nothing waits, the card says "You're all caught up."
4. **Team map**: a flat 2D map in layers, project → run → task → agent, read left to right. It shows **only the current run, or the most recent one** if nothing is running. It never needs rotating or zooming to make sense. Picking another run in the list shows that run's map instead.
5. **Runs by status**: every run in one table, grouped by status (needs you, failed, stopped, working, passed) and newest first within each group. Columns: run (with a one-line reason), status, started, cost with a bar against the $5 cap, and turns against 80.
6. **Activity**: newest first, one plain sentence per event, saying what happened and why ("The reviewer passed 'Add clamp' on the first try.").
7. **Details**: clicking anything shows:
   - its goal;
   - what it is doing now;
   - its last result;
   - its review result with the try ("try 1 of 3");
   - its cost against the $5 limit and its steps against the 80-step limit.

   **Technical details** stays closed until clicked.

### Risk badges

A risk badge says how much a wrong answer could hurt. It is a word with one to three bars, drawn in neutral ink, never a status color, so it can't be confused with a status.

| Risk | Bars | When |
|---|---|---|
| Low | ▮▯▯ | Wording, names, or information only. Nothing the subscriber sees changes. |
| Medium | ▮▮▯ | Changes what subscribers see or how data is handled, and is easy to change until a builder starts. |
| High | ▮▮▮ | Hard to undo, or touches money, accounts, security or deletion, or spends past a cap. |

**Decided (2026-12-13): a fixed rule by action type.** Each request names its action, and the action sets the level:

| Action | Risk |
|---|---|
| Reading (`read`) | Low |
| Changing code (`change_code`) | Medium |
| Anything that deletes, pushes or spends (`delete`, `push`, `spend`) | High |

An agent may raise the level in its request (`body.risk`), never lower it: the page shows the higher of the two. A request with no action, or one the page doesn't know, counts as high. The fields are in `dashboard/MESSAGES.md`.

### Daily cap

**Decided (2026-12-13): $25 per day.** "Cost today" is shown against it, and from 80% ($20) the page warns: a yellow banner under the header, and an alert like the ones in section 5. Each run also stays capped at $5 (`--max-budget-usd 5`).

The page uses Claude Code's own cost for a run when it has one (practice runs, from `evals/results.jsonl`). For your own runs it adds up the cost from the team's logs (`.claude/hooks/usage.sh`), which can read a little low, so that part is marked "≈ estimated". The page only shows and warns; it doesn't stop a run at the daily cap.

### Themes

Light is the default, and dark is a switch in the header. The page remembers the choice. Both themes use the same status colors and words (section 2).

### Later, not in phase 2

Phone-friendly views of the inbox and of a single run.

## 4. Live, and honest about it

- Updates arrive live (server-sent events). The page shows "Last updated" with a time.
- If the connection drops, a clear banner says so ("Lost connection to the team. Retrying… what you see may be out of date."). It disappears when the connection is back.
- When something isn't recorded, the page says "not recorded", never a blank or a zero. It never guesses a value and shows it as fact.

## 5. Alerts

- Alert only for **Needs you**, **Broken**, and the **daily cap** reaching 80% (added by the owner on 2026-12-13). Nothing else makes a sound, a badge count or a notification.
- An alert names the thing and the next step ("The planner has 5 questions about 'formatMoney'. Answer them to let the run continue.").

## 6. What it shows, and in which order

- **Your runs** (interactive) are the default view. **Practice runs** (evals) are behind a toggle. **Health checks** (audit runs) are in their own lane, apart from product work.
- **Practice runs never need you.** A practice run that stops to ask (like the money practice, which tests that the team asks rather than guesses) shows as **Stopped**, with its questions in the inbox under "For reference". It never sets the summary to "needs you" and never alerts. A fresh reviewer read the opposite design as an urgent request it could not act on.
- Teams mode is ignored.

## 7. Talking to the team (phase 3 on)

- The page never runs a shell command built from what the owner types.
- The page writes only by appending to the one inbox path in `dashboard/MESSAGES.md`. Nothing on disk is edited or deleted from the page.
- Every decision is recorded, with a time, before the team acts on it. The record is append-only.
- A request that has moved on (its task changed) shows as **expired** and can't be answered.
- A request that changed after the owner approved it needs a new approval.
- Stopping a run asks for confirmation first, then shows plainly what happened.
- Safety details: `docs/dashboard-safety.md`.

## 8. Accessibility and layout

- Works with keyboard only: every node, item and control can be reached with Tab and opened with Enter.
- Readable at 1280×800 without horizontal scrolling of the summary or inbox.
- Body text at least 14 px; the summary at least 20 px.
- Untrusted text (from agents, logs, files) is shown as text, never as HTML.

## 9. Proof required for every dashboard change

- `npm run lint`, `npx tsc --noEmit` and `npm test` pass.
- Tests build the page's data from the saved eval runs in `test/fixtures/dashboard-repo/`.
- Screenshots of the changed views, taken from real data.
- **Fresh-reviewer check:** the screenshot alone goes to a reviewer with no project context, who lists what they can't understand. Each item is fixed, or answered in the PR, before the owner sees it.
- For changes to live behavior: one live run with screenshots taken while it runs.

## Open questions

None. The daily cap and the risk rule were decided on 2026-12-13 (section 3).
