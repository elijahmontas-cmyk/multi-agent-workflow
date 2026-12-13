# Live dashboard

A local web page that shows the agent team's runs as a live node graph: project → run → task → agent, colored by status. Click a node for its details: the goal, agent id, branch, review, cost and turns where recorded, and its most recent log events.

```bash
npm run dashboard            # http://127.0.0.1:4317/
npm run dashboard -- --port 4400 --repo <checkout> --eval-runs <dir>
```

- Start it in the checkout whose runs you want to watch. It reads that checkout's `orchestration/` (interactive and audit runs) and `evals/` (finished eval runs), and `<eval-runs>/team-copy/orchestration/` (the eval run in progress).
- **Runs** switches between interactive runs (the default) and eval runs. Audit runs (`/audit-team`, `/slop-report`) are drawn in their own lane.
- The page updates by itself: the server reads the files again every second and pushes a new graph when something changed.
- It is read-only and localhost-only: it listens on 127.0.0.1, answers only GET for a fixed set of paths, refuses requests whose Host isn't localhost, and writes nothing. No build step and no dependencies beyond Node.

What it reads, field by field, and how each status is decided: [CONTRACT.md](CONTRACT.md).

Code: `src/dashboard/load.ts` (reads the files), `src/dashboard/graph.ts` (builds the graph, no I/O), `src/dashboard/server.ts` (the server), `dashboard/public/` (the page). Tests: `test/dashboard.test.ts`, on today's saved eval runs in `test/fixtures/dashboard-repo/`.
