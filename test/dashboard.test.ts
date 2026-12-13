import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { appendFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildGraph, type Graph, type GraphNode } from "../src/dashboard/graph.ts";
import { defaultLocations, loadRuns, type Locations } from "../src/dashboard/load.ts";
import { startDashboard } from "../src/dashboard/server.ts";
import type { View } from "../src/dashboard/view.ts";

// test/fixtures/dashboard-repo holds the tracking files of the 9 eval runs saved on 2026-12-13
// (run.json, task-graph.json, spec.md, reviews/ and logs/ of each evals/runs/<stamp>-<task>/,
// copied unchanged), and those runs' lines from evals/results.jsonl. transcripts/ holds the same
// runs' Claude Code transcripts cut down to line types, message ids, models and token usage.
const fixture = fileURLToPath(new URL("./fixtures/dashboard-repo", import.meta.url));
const saved: Locations = { repo: fixture, evalRuns: join(fixture, "no-eval-runs") };

const byKind = (g: Graph, kind: GraphNode["kind"]) => g.nodes.filter((n) => n.kind === kind);
const node = (g: Graph, id: string) => {
  const n = g.nodes.find((x) => x.id === id);
  assert.ok(n, `no node ${id}`);
  return n;
};
const field = (n: GraphNode, label: string) => n.fields.find(([k]) => k === label)?.[1];
const childrenOf = (g: Graph, id: string) => g.nodes.filter((n) => n.parent === id);

const RUNS = {
  clamp: "20261213T044226Z-cd136d",
  clampIndex: "20261213T044622Z-370513",
  money: "20261213T045029Z-a00da0",
  pluralize: "20261213T045252Z-06fd93",
  slugify: "20261213T045707Z-2e7f19",
  utilization: "20261213T055532Z-6d0eeb",
  signupSlept: "20261213T070348Z-7b680d",
  signupRerun: "20261213T151702Z-7f07a6",
  clampAgain: "20261213T154315Z-2f2260",
};

test("today's 9 saved eval runs load, newest first, each with its log and result line", () => {
  const runs = loadRuns(saved);
  assert.deepEqual(
    runs.map((r) => r.run.run_id),
    [RUNS.clampAgain, RUNS.signupRerun, RUNS.signupSlept, RUNS.utilization, RUNS.slugify, RUNS.pluralize, RUNS.money, RUNS.clampIndex, RUNS.clamp],
  );
  for (const r of runs) {
    assert.equal(r.where, "eval-saved");
    assert.equal(r.run.source, "eval");
    assert.equal(r.run.project, "subscriber-website");
    assert.notEqual(r.run.ended_at, "", `${r.run.run_id} ended`);
    assert.ok(r.events.length > 50, `${r.run.run_id}: ${r.events.length} events`);
    assert.ok(r.result, `${r.run.run_id} has its results.jsonl line`);
  }
  assert.equal(runs.reduce((n, r) => n + r.events.length, 0), 1036);
});

test("the eval graph: one project, 9 runs, 8 tasks, each task with its implementer and reviewer", () => {
  const g = buildGraph(loadRuns(saved), { source: "eval" });
  assert.deepEqual(
    byKind(g, "project").map((p) => [p.label, p.lane, p.status, p.sublabel]),
    [["subscriber-website", "product", "passed", "9 runs · passed"]],
  );
  assert.equal(byKind(g, "run").length, 9);
  assert.ok(byKind(g, "run").every((r) => r.parent === "project:product:subscriber-website"));
  const tasks = byKind(g, "task");
  assert.equal(tasks.length, 8);
  for (const t of tasks) {
    assert.equal(t.status, "passed", t.id);
    assert.match(t.sublabel, /^passed · attempt 1 · review pass$/, t.id);
    assert.equal(field(t, "Attempts"), "1");
    assert.match(field(t, "Review") ?? "", /^pass \(attempt 1\), 0 finding\(s\)$/);
    const agents = childrenOf(g, t.id);
    assert.deepEqual(
      agents.map((a) => [field(a, "Agent"), a.status]),
      [["implementer", "passed"], ["reviewer", "passed"]],
      t.id,
    );
  }
  // Every run has its lead and at least one architect, hanging under the run.
  for (const r of byKind(g, "run")) {
    const own = childrenOf(g, r.id).filter((n) => n.kind === "agent").map((n) => n.label.split(" ")[0]);
    assert.equal(own[0], "orchestrator", r.id);
    assert.ok(own.includes("architect"), r.id);
  }
});

test("run statuses: passed, money graded by owner (not a fail), the slept run failed", () => {
  const g = buildGraph(loadRuns(saved), { source: "eval" });
  const st = (id: string) => node(g, `run:${id}`).status;
  for (const id of [RUNS.clamp, RUNS.clampIndex, RUNS.pluralize, RUNS.slugify, RUNS.utilization, RUNS.signupRerun, RUNS.clampAgain]) assert.equal(st(id), "passed", id);
  assert.equal(st(RUNS.money), "blocked");
  assert.match(node(g, `run:${RUNS.money}`).sublabel, /^graded by owner · \$0\.69/);
  assert.equal(field(node(g, `run:${RUNS.money}`), "Status"), "blocked (graded by owner)");
  assert.equal(st(RUNS.signupSlept), "failed");
  // Both architects of the slept run show, and no task was ever planned.
  const slept = childrenOf(g, `run:${RUNS.signupSlept}`);
  assert.deepEqual(slept.map((n) => n.label.split(" ")[0]), ["orchestrator", "architect", "architect"]);
});

test("details: goal, cost and turns on the run; agent id, branch and recent events on the implementer", () => {
  const g = buildGraph(loadRuns(saved), { source: "eval", recent: 5 });
  const run = node(g, `run:${RUNS.slugify}`);
  assert.match(field(run, "Goal") ?? "", /^add two pure string helpers/);
  assert.equal(field(run, "Cost"), "$1.68");
  assert.equal(field(run, "Turns"), "32");
  assert.equal(field(run, "Ended"), "2026-12-13T05:55:10Z");
  assert.equal(run.events.length, 5);

  const t1 = node(g, `task:${RUNS.slugify}:T1`);
  assert.equal(field(t1, "Agent id"), "aa6558d8f1fb24bc7");
  assert.equal(field(t1, "Branch"), "worktree-agent-aa6558d8f1fb24bc7");
  const impl = node(g, `agent:${RUNS.slugify}:aa6558d8f1fb24bc7`);
  assert.equal(impl.parent, t1.id);
  assert.equal(field(impl, "Branch"), "worktree-agent-aa6558d8f1fb24bc7");
  assert.equal(field(impl, "Worktree"), "<copy>/.claude/worktrees/agent-aa6558d8f1fb24bc7");
  assert.equal(field(impl, "Cost"), "not recorded");
  assert.equal(field(impl, "Tool calls"), "11");
  assert.equal(impl.events.length, 5);
  assert.equal(impl.events.at(-1)?.event, "SubagentStop");
  const ts = impl.events.map((e) => e.ts);
  assert.deepEqual(ts, [...ts].sort(), "events oldest first");
  assert.ok(t1.events.length > 0, "the task's own events (logged with task_id T1)");
});

test("the interactive view is the default source and shows no eval runs", () => {
  const runs = loadRuns(saved);
  assert.deepEqual(buildGraph(runs, { source: "interactive" }).nodes, []);
});

// Synthetic runs for the cases today's saved runs don't cover.

function repo(): string {
  const dir = mkdtempSync(join(tmpdir(), "dash-"));
  mkdirSync(join(dir, "orchestration", "logs"), { recursive: true });
  return dir;
}

const line = (e: Record<string, string>) => JSON.stringify({ ts: "", run_id: "", project: "", source: "interactive", event: "", session_id: "s", agent_id: "", agent_type: "", task_id: "", tool_name: "", tool_use_id: "", detail: "", cwd: "/x", ...e }) + "\n";

function writeRun(orch: string, run: Record<string, string>, tasks: Record<string, unknown>[], events: Record<string, string>[]): void {
  writeFileSync(join(orch, "run.json"), JSON.stringify({ goal: "", started_at: "2026-12-13T10:00:00Z", ended_at: "", ...run }));
  writeFileSync(join(orch, "task-graph.json"), JSON.stringify({ schema: {}, tasks }));
  mkdirSync(join(orch, "logs"), { recursive: true });
  writeFileSync(join(orch, "logs", `${run.run_id}.jsonl`), events.map(line).join(""));
}

const liveTask = { task_id: "T1", title: "Add x", status: "in_progress", attempts: 2, agent_id: "b2", branch: "worktree-agent-b2", worktree_path: "/w/b2", owned_files: ["src/x.ts"], depends_on: [], last_review: "orchestration/reviews/T1.json" };

test("a live run: running run, task and implementer; the retried implementer failed; the old review shows", () => {
  const dir = repo();
  const orch = join(dir, "orchestration");
  mkdirSync(join(orch, "reviews"));
  writeFileSync(join(orch, "reviews", "T1.json"), JSON.stringify({ task_id: "T1", attempt: 1, result: "fail", findings: [{}, {}] }));
  writeRun(orch, { run_id: "20261213T100000Z-aaaaaa", project: "content-marketing", goal: "Write the launch post.", source: "interactive" }, [liveTask], [
    { ts: "2026-12-13T10:00:01.000Z", event: "SessionStart", agent_type: "orchestrator" },
    { ts: "2026-12-13T10:00:02.000Z", event: "SubagentStart", agent_id: "b1", agent_type: "implementer" },
    { ts: "2026-12-13T10:00:03.000Z", event: "PreToolUse", agent_id: "b1", agent_type: "implementer", task_id: "T1", tool_name: "Write", detail: "/w/b1/src/x.ts" },
    { ts: "2026-12-13T10:00:04.000Z", event: "SubagentStop", agent_id: "b1", agent_type: "implementer", task_id: "T1" },
    { ts: "2026-12-13T10:00:05.000Z", event: "SubagentStart", agent_id: "r1", agent_type: "reviewer", task_id: "T1" },
    { ts: "2026-12-13T10:00:06.000Z", event: "SubagentStop", agent_id: "r1", agent_type: "reviewer", task_id: "T1" },
    { ts: "2026-12-13T10:00:07.000Z", event: "SubagentStart", agent_id: "b2", agent_type: "implementer" },
    { ts: "2026-12-13T10:00:08.000Z", event: "PreToolUse", agent_id: "b2", agent_type: "implementer", task_id: "T1", tool_name: "Bash", detail: "git status" },
  ]);
  const g = buildGraph(loadRuns({ repo: dir, evalRuns: join(dir, "none") }), { source: "interactive" });
  const id = "20261213T100000Z-aaaaaa";
  assert.equal(node(g, "project:product:content-marketing").status, "running");
  assert.equal(node(g, `run:${id}`).status, "running");
  assert.equal(field(node(g, `run:${id}`), "Ended"), "still running");
  const task = node(g, `task:${id}:T1`);
  assert.equal(task.status, "running");
  assert.equal(task.sublabel, "running · attempt 2 · review fail");
  assert.equal(field(task, "Review"), "fail (attempt 1), 2 finding(s)");
  assert.equal(node(g, `agent:${id}:b2`).status, "running");
  assert.equal(node(g, `agent:${id}:b1`).status, "failed", "the first implementer was retried");
  assert.equal(node(g, `agent:${id}:b1`).parent, task.id);
  assert.equal(node(g, `agent:${id}:r1`).status, "failed");
  assert.equal(node(g, `agent:${id}:lead`).status, "running");
});

test("audit runs get their own lane, and an earlier interactive run is rebuilt from its log", () => {
  const dir = repo();
  const orch = join(dir, "orchestration");
  writeRun(orch, { run_id: "20261213T110000Z-bbbbbb", project: "audit", goal: "/audit-team", source: "interactive", ended_at: "2026-12-13T11:30:00Z" }, [], [
    { ts: "2026-12-13T11:00:01.000Z", event: "UserPromptSubmit" },
  ]);
  writeFileSync(
    join(orch, "logs", "20261213T090000Z-cccccc.jsonl"),
    line({ ts: "2026-12-13T09:00:01.000Z", event: "SessionStart", project: "subscriber-website", agent_type: "orchestrator" }) +
      line({ ts: "2026-12-13T09:00:02.000Z", event: "PreToolUse", project: "subscriber-website", agent_id: "c1", agent_type: "implementer", task_id: "T3", tool_name: "Edit" }) +
      "{cut off mid-wri",
  );
  writeFileSync(join(orch, "logs", "no-run.jsonl"), line({ ts: "2026-12-13T08:00:00.000Z", event: "Stop" }));

  const g = buildGraph(loadRuns({ repo: dir, evalRuns: join(dir, "none") }), { source: "interactive" });
  assert.deepEqual(
    byKind(g, "project").map((p) => [p.id, p.lane]),
    [["project:audit:audit", "audit"], ["project:product:subscriber-website", "product"]],
  );
  assert.ok(g.nodes.filter((n) => n.lane === "audit").every((n) => n.id.includes("bbbbbb") || n.id === "project:audit:audit"));
  assert.equal(node(g, "run:20261213T110000Z-bbbbbb").status, "blocked", "an ended run with no tasks");
  const earlier = node(g, "run:20261213T090000Z-cccccc");
  assert.equal(earlier.status, "finished");
  assert.equal(field(earlier, "Goal"), "not recorded (only the log is left)");
  assert.equal(node(g, "task:20261213T090000Z-cccccc:T3").sublabel, "status unknown");
  assert.equal(node(g, "agent:20261213T090000Z-cccccc:c1").parent, "task:20261213T090000Z-cccccc:T3");
  assert.equal(g.nodes.filter((n) => n.kind === "run").length, 2, "no-run.jsonl is not a run");
  assert.deepEqual(buildGraph(loadRuns({ repo: dir, evalRuns: join(dir, "none") }), { source: "eval" }).nodes, []);
});

test("an eval run in the team copy shows live, and its saved copy wins once run.sh moves it", () => {
  const dir = repo();
  const evalRuns = join(dir, "eval-runs");
  const live = join(evalRuns, "team-copy", "orchestration");
  mkdirSync(live, { recursive: true });
  const run = { run_id: "20261213T120000Z-dddddd", project: "subscriber-website", goal: "add clamp", source: "eval" };
  writeRun(live, run, [], [{ ts: "2026-12-13T12:00:01.000Z", event: "SessionStart", agent_type: "orchestrator", source: "eval" }]);
  const loc = { repo: dir, evalRuns };
  assert.equal(node(buildGraph(loadRuns(loc), { source: "eval" }), `run:${run.run_id}`).status, "running");

  const savedDir = join(dir, "evals", "runs", "20261213T120000Z-clamp");
  mkdirSync(savedDir, { recursive: true });
  writeRun(savedDir, { ...run, ended_at: "2026-12-13T12:05:00Z" }, [], []);
  const runs = loadRuns(loc);
  assert.equal(runs.length, 1);
  assert.equal(runs[0].where, "eval-saved");
  assert.equal(defaultLocations("/a/repo", {}).evalRuns, "/a/eval-runs");
  assert.equal(defaultLocations("/a/repo", { EVAL_RUNS_DIR: "/b/runs" }).evalRuns, "/b/runs");
});

test("a review path that leaves the run folder is not read", () => {
  const dir = repo();
  const orch = join(dir, "orchestration");
  writeFileSync(join(dir, "secret.json"), JSON.stringify({ result: "pass" }));
  writeRun(orch, { run_id: "20261213T130000Z-eeeeee", project: "subscriber-website", source: "interactive" }, [{ ...liveTask, last_review: "../secret.json" }], []);
  assert.deepEqual(loadRuns({ repo: dir, evalRuns: join(dir, "none") })[0].reviews, {});
});

// The server.

function get(url: string, opts: { method?: string; host?: string; origin?: string } = {}): Promise<{ status: number; headers: Record<string, unknown>; body: string }> {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const headers: Record<string, string> = {};
    if (opts.host) headers.host = opts.host;
    if (opts.origin) headers.origin = opts.origin;
    const req = request({ hostname: u.hostname, port: u.port, path: u.pathname + u.search, method: opts.method ?? "GET", headers }, (res) => {
      let body = "";
      res.on("data", (c: Buffer) => (body += c.toString()));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }));
    });
    req.on("error", reject);
    req.end();
  });
}

function snapshot(dir: string): string {
  const h = createHash("sha256");
  const walk = (d: string) => {
    for (const n of readdirSync(d).sort()) {
      const p = join(d, n);
      const s = statSync(p);
      h.update(`${p}:${s.mtimeMs}:${s.size}\n`);
      if (s.isDirectory()) walk(p);
      else h.update(readFileSync(p));
    }
  };
  walk(dir);
  return h.digest("hex");
}

test("the server serves the page and the graph on localhost, read-only, and refuses other hosts and methods", async () => {
  const before = snapshot(fixture);
  const d = await startDashboard({ ...saved, port: 0 });
  try {
    assert.match(d.url, /^http:\/\/127\.0\.0\.1:\d+\/$/);
    const addr = d.server.address();
    assert.ok(addr && typeof addr === "object" && addr.address === "127.0.0.1", "bound to loopback only");

    const page = await get(d.url);
    assert.equal(page.status, 200);
    assert.match(page.body, /<script src="\/app.js"><\/script>/);
    assert.match(String(page.headers["content-security-policy"]), /default-src 'self'/);
    assert.equal(page.headers["access-control-allow-origin"], undefined);
    assert.equal((await get(`${d.url}app.js`)).status, 200);

    const graph = JSON.parse((await get(`${d.url}api/graph?source=eval`)).body) as Graph;
    assert.equal(graph.nodes.filter((n) => n.kind === "run").length, 9);

    const v = JSON.parse((await get(`${d.url}api/view?source=eval`)).body) as View;
    assert.equal(v.runs.length, 9);
    assert.equal((JSON.parse((await get(`${d.url}api/view`)).body) as View).source, "interactive", "your runs are the default");

    // Data requests carrying another site's Origin are refused; the page's own origin is fine.
    const own = d.url.replace(/\/$/, "");
    assert.equal((await get(`${d.url}api/view`, { origin: "https://evil.example" })).status, 403);
    assert.equal((await get(`${d.url}api/stream`, { origin: "http://127.0.0.1:1" })).status, 403);
    assert.equal((await get(`${d.url}api/view`, { origin: own })).status, 200);
    assert.equal((await get(`${d.url}api/view`, { host: `evil.example:${new URL(d.url).port}` })).status, 403);
    assert.deepEqual((JSON.parse((await get(`${d.url}api/graph`)).body) as Graph).source, "interactive", "interactive is the default");

    assert.equal((await get(`${d.url}api/graph`, { method: "POST" })).status, 405);
    assert.equal((await get(`${d.url}api/graph`, { method: "DELETE" })).status, 405);
    assert.equal((await get(`${d.url}api/graph`, { host: "evil.example:80" })).status, 403);
    assert.equal((await get(`${d.url}../package.json`)).status, 404);
    assert.equal((await get(`${d.url}CONTRACT.md`)).status, 404);
  } finally {
    await d.close();
  }
  assert.equal(snapshot(fixture), before, "the dashboard wrote nothing");
  await assert.rejects(startDashboard({ ...saved, host: "0.0.0.0", port: 0 }), /localhost-only/);
});

test("the stream pushes a new view when the run's log grows", async () => {
  const dir = repo();
  const orch = join(dir, "orchestration");
  const runId = "20261213T140000Z-ffffff";
  writeRun(orch, { run_id: runId, project: "subscriber-website", goal: "g", source: "interactive" }, [], [
    { ts: "2026-12-13T14:00:01.000Z", event: "SessionStart", agent_type: "orchestrator" },
  ]);
  const d = await startDashboard({ repo: dir, evalRuns: join(dir, "none"), port: 0, intervalMs: 50 });
  try {
    const views: View[] = await new Promise((resolve, reject) => {
      const got: View[] = [];
      const u = new URL(`${d.url}api/stream?source=interactive`);
      const req = request({ hostname: u.hostname, port: u.port, path: u.pathname + u.search }, (res) => {
        let buf = "";
        res.on("data", (c: Buffer) => {
          buf += c.toString();
          let i;
          while ((i = buf.indexOf("\n\n")) >= 0) {
            const msg = buf.slice(0, i);
            buf = buf.slice(i + 2);
            if (!msg.startsWith("event: view")) continue;
            const data = msg.split("\n").find((l) => l.startsWith("data: "));
            if (!data) continue;
            got.push(JSON.parse(data.slice(6)) as View);
            if (got.length === 1) {
              appendFileSync(join(orch, "logs", `${runId}.jsonl`), line({ ts: "2026-12-13T14:00:02.000Z", event: "SubagentStart", agent_id: "z9", agent_type: "architect" }));
            } else {
              req.destroy();
              resolve(got);
            }
          }
        });
      });
      req.on("error", (e) => (got.length >= 2 ? resolve(got) : reject(e)));
      req.end();
      setTimeout(() => reject(new Error("no update within 5s")), 5000).unref();
    });
    assert.equal(views[0].details[`agent:${runId}:z9`], undefined);
    assert.equal(views[1].details[`agent:${runId}:z9`]?.status, "working");
    assert.equal(views[1].summary.working.status, "working");
  } finally {
    await d.close();
  }
});
