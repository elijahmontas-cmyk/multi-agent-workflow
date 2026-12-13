// npm run dashboard [-- --port <n>] [--repo <dir>] [--eval-runs <dir>] [--watch-only]
// Serves the live dashboard on http://127.0.0.1:<port>/ (default 4317), reading the run tracking
// files of the repo it is started in. From it you can answer the team's questions and stop your
// own runs (docs/dashboard-safety.md); --watch-only turns that off. Stop it with Ctrl-C.

import { parseArgs } from "node:util";
import { defaultLocations } from "./load.ts";
import { startDashboard } from "./server.ts";

const { values } = parseArgs({
  options: {
    port: { type: "string", default: "4317" },
    repo: { type: "string", default: process.cwd() },
    "eval-runs": { type: "string" },
    "watch-only": { type: "boolean", default: false },
  },
});

const loc = defaultLocations(values.repo, values["eval-runs"] ? { ...process.env, EVAL_RUNS_DIR: values["eval-runs"] } : process.env);
const port = Number(values.port);
if (!Number.isInteger(port) || port < 0 || port > 65535) {
  console.error(`bad --port: ${values.port}`);
  process.exit(1);
}

startDashboard({ ...loc, port, watchOnly: values["watch-only"] }).then(
  (d) => {
    console.log(`dashboard: ${d.url}${values["watch-only"] ? " (watch-only)" : ""}`);
    console.log(`reading ${loc.repo}/orchestration, ${loc.repo}/evals and ${loc.evalRuns}/team-copy/orchestration`);
  },
  (err: unknown) => {
    console.error(`dashboard: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  },
);
