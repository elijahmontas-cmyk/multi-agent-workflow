# Live dashboard

A local, watch-only web page for the agent team. In five seconds it answers: is anything broken, is anything waiting on me, and what is each agent doing. Under that:
- four numbers: runs today, pass rate, cost today against the $25 daily cap, and items waiting on you;
- a team map of the current or latest run: project → run → task → agent;
- a list of runs by status, and health checks (audit runs);
- the **Needs you** queue, each request with a risk badge and a Review panel (read-only until phase 3);
- the details of whatever you click, and an activity feed.

```bash
npm run dashboard            # http://127.0.0.1:4317/
npm run dashboard -- --port 4400 --repo <checkout> --eval-runs <dir>
```

- Start it in the checkout whose runs you want to watch. It reads that checkout's `orchestration/` (your runs and audit runs) and `evals/` (finished practice runs), and `<eval-runs>/team-copy/orchestration/` (the practice run in progress).
- **Your runs** is the default; **Practice runs** shows eval runs. Practice runs never need you and never alert.
- Six statuses, each with an icon, a word and a color: Not started, Working, Passed, Failed, Needs you, Stopped. Light and dark themes (`?theme=dark`).
- Live: the server reads the files every second and pushes the page a new view over server-sent events when something changed. The header shows when it last checked; a banner says so if the connection drops.
- Alerts (tab title count, a toast, and a system notification if you allowed them) only for Needs you, Broken, and cost today reaching 80% of the daily cap.
- Read-only and localhost-only: it listens on 127.0.0.1, answers only GET for a fixed set of paths, refuses requests whose Host isn't localhost or whose Origin is another site, and writes nothing. No build step and no dependencies beyond Node.

What it reads, field by field, and how each status is decided: [CONTRACT.md](CONTRACT.md). The design rules: [docs/dashboard-standards.md](../docs/dashboard-standards.md).

Code: `src/dashboard/load.ts` (reads the files), `src/dashboard/view.ts` (builds the page's view, no I/O), `src/dashboard/graph.ts` (the older node graph, still at `/api/graph`), `src/dashboard/server.ts` (the server), `dashboard/public/` (the page), `.claude/hooks/usage.sh` (cost and turns), `dashboard/prices.json` (prices). Tests: `test/dashboard.test.ts`, `test/view.test.ts` and `test/usage.test.ts`, on the saved eval runs in `test/fixtures/dashboard-repo/`.
