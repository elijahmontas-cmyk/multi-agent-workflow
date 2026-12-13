# Live dashboard

A local web page for the agent team. In five seconds it answers: is anything broken, is anything waiting on me, and what is each agent doing. Under that:
- four numbers: runs today, pass rate, cost today against the $25 daily cap, and items waiting on you;
- a team map of the current or latest run: project → run → task → agent;
- a list of runs by status, and health checks (audit runs);
- the **Needs you** queue, each request with a risk badge and a panel where you answer it: approve the team's choice, pick another, reply in your own words, or decline;
- **Stop after this step** and **Stop now** in the details of your open run, each confirmed first;
- **Message the team lead**, in the details of your open run: a free-form message that arrives at the lead's next step;
- **Message this agent**, in the details of an agent working now in your open run: it arrives at that agent's next step, and the agent's final report says what it did;
- **History** (`/history`, linked from Your messages and decisions): every answer, message and stop you sent in your own runs, newest first, with the question each answer answered, its states and times, and what was done. Read-only;
- **Your messages and decisions**, your answers, stops and messages, each with when it was sent, delivered, read and acted on;
- the details of whatever you click, and an activity feed.

```bash
npm run dashboard            # http://127.0.0.1:4317/
npm run dashboard -- --port 4400 --repo <checkout> --eval-runs <dir>
npm run dashboard -- --watch-only   # no answering or stopping
```

- Start it in the checkout whose runs you want to watch. It reads that checkout's `orchestration/` (your runs and audit runs) and `evals/` (finished practice runs), and `<eval-runs>/team-copy/orchestration/` (the practice run in progress).
- **Your runs** is the default; **Practice runs** shows eval runs. Practice runs never need you and never alert.
- Six statuses, each with an icon, a word and a color: Not started, Working, Passed, Failed, Needs you, Stopped. Light and dark themes (`?theme=dark`).
- Live: the server reads the files every second and pushes the page a new view over server-sent events when something changed. The header shows when it last checked; a banner says so if the connection drops.
- Alerts (tab title count, a toast, and a system notification if you allowed them) only for Needs you, Broken, and cost today reaching 80% of the daily cap.
- Localhost-only: it listens on 127.0.0.1 and refuses requests whose Host isn't localhost or whose Origin is another site. Its only writes are answers and stops, as POSTs that need this page's secret token, appended through `.claude/hooks/message.sh`; the safety rules and their tests are in [docs/dashboard-safety.md](../docs/dashboard-safety.md). Only your own open run can be answered or stopped; practice runs are watch-only. No build step and no dependencies beyond Node.

What it reads, field by field, and how each status is decided: [CONTRACT.md](CONTRACT.md). The design rules: [docs/dashboard-standards.md](../docs/dashboard-standards.md).

Code: `src/dashboard/load.ts` (reads the files), `src/dashboard/view.ts` (builds the page's view, no I/O), `src/dashboard/graph.ts` (the older node graph, still at `/api/graph`), `src/dashboard/server.ts` (the server), `src/dashboard/talkback.ts` (answers and stops), `src/dashboard/messages.ts` (request states), `dashboard/public/` (the page), `.claude/hooks/usage.sh` (cost and turns), `dashboard/prices.json` (prices). `.claude/hooks/message.sh` and `.claude/hooks/deliver.sh` (the message log and its delivery). Tests: `test/dashboard.test.ts`, `test/view.test.ts`, `test/usage.test.ts` and `test/talkback.test.ts`, on the saved eval runs in `test/fixtures/dashboard-repo/`.
