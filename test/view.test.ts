// The watch page's view (src/dashboard/view.ts): the six statuses, the five-second summary, the
// big numbers, the daily cap, the Needs-you inbox and its risk rule, run names and the activity
// feed. Saved runs come from test/fixtures/dashboard-repo; interactive runs are written to temp
// folders.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadRuns, type Locations } from "../src/dashboard/load.ts";
import { buildView, DAILY_CAP, plainTitle, riskFor, shortName, statusWord } from "../src/dashboard/view.ts";

const fixture = fileURLToPath(new URL("./fixtures/dashboard-repo", import.meta.url));
const saved: Locations = { repo: fixture, evalRuns: join(fixture, "no-eval-runs") };
// The saved runs started between 04:42Z and 15:43Z on 2026-12-13. "Today" is the UTC date here,
// so the test doesn't depend on the machine's time zone.
const utcDay = (iso: string) => iso.slice(0, 10);
const NOW = new Date("2026-12-13T16:00:00Z");
const evalView = () => buildView(loadRuns(saved), { source: "eval", now: NOW, dayOf: utcDay });

test("risk is fixed by action type; an agent may raise it, never lower it", () => {
  assert.equal(riskFor("read"), "low");
  assert.equal(riskFor("change_code"), "medium");
  for (const a of ["delete", "push", "spend"]) assert.equal(riskFor(a), "high", a);
  assert.equal(riskFor("something new"), "high", "an unknown action counts as high");
  assert.equal(riskFor(""), "high");
  assert.equal(riskFor("read", "high"), "high", "raised");
  assert.equal(riskFor("read", "medium"), "medium", "raised");
  assert.equal(riskFor("push", "low"), "high", "never lowered");
  assert.equal(riskFor("change_code", "low"), "medium", "never lowered");
  assert.equal(riskFor("read", "urgent"), "low", "an unknown level is ignored");
});

test("every status has its own word; there are exactly six", () => {
  const words = (["not_started", "working", "passed", "failed", "needs_you", "stopped"] as const).map(statusWord);
  assert.deepEqual(words, ["Not started", "Working", "Passed", "Failed", "Needs you", "Stopped"]);
});

test("run names are short and plain", () => {
  assert.equal(shortName("add a pure function clamp(n, min, max) in src/clamp.ts that returns n", "x"), "Add clamp");
  assert.match(shortName("", "20261213T213238Z-11673d"), /^Earlier run, goal not recorded, started Dec 1[34], \d{1,2}:32 (AM|PM)$/, "no goal: named by its start, not its id");
  assert.equal(shortName("", "x"), "Run x");
  assert.equal(plainTitle("Add clamp function and node:test tests"), "Add clamp function");
  assert.equal(plainTitle("Add slugify helper, and test it"), "Add slugify helper");
});

test("practice runs: statuses, names and reasons on the 9 saved runs", () => {
  const v = evalView();
  assert.equal(v.source, "eval");
  assert.deepEqual(v.counts, { interactive: 0, eval: 9 });
  const rows = v.runs.map((r) => [r.name, r.status, r.broken]);
  assert.deepEqual(rows, [
    ["Add validateSignup (run 1)", "failed", false],
    ["Add formatMoney", "stopped", false],
    ["Add clamp (run 2)", "passed", false],
    ["Add validateSignup (run 2)", "passed", false],
    ["Add utilization", "passed", false],
    ["Add two pure string helpers", "passed", false],
    ["Add pluralize", "passed", false],
    ["Add clamp, re-export it from the index", "passed", false],
    ["Add clamp (run 1)", "passed", false],
  ]);
  assert.match(v.runs[0].reason, /^the planner hit an error and stopped, twice/);
  assert.equal(v.runs[1].reason, "stopped to ask 5 questions (this practice expects that)");
  // Billed cost from results.jsonl, so not an estimate.
  assert.ok(Math.abs((v.runs[2].cost?.usd ?? 0) - 1.0001858) < 1e-9);
  assert.deepEqual([v.runs[2].cost?.estimated, v.runs[2].turns], [false, 23]);
});

test("practice runs never need you: their questions are kept for reference, with no alert", () => {
  const v = evalView();
  assert.equal(v.inbox.length, 0);
  assert.equal(v.stats.waiting, 0);
  assert.equal(v.summary.waiting.line, "Nothing needs you.");
  assert.ok(v.runs.every((r) => r.status !== "needs_you"));
  assert.deepEqual(v.alerts, []);
  assert.equal(v.reference.length, 1);
  const [ref] = v.reference;
  assert.equal(ref.practice, true);
  assert.equal(ref.risk, "medium", "planning questions change code");
  assert.equal(ref.questions.length, 5);
  assert.match(ref.questions[0].text, /^Q1, input unit/);
});

test("the summary: nothing broken now (the slept run was redone and passed), nobody working", () => {
  const { summary } = evalView();
  assert.deepEqual([summary.broken.status, summary.broken.line], ["passed", "Nothing is broken."]);
  assert.match(summary.broken.sentence, /^One run broke earlier; a later run of the same work passed\.$/);
  assert.match(summary.broken.more, /validateSignup/);
  assert.equal(summary.working.line, "Nobody is working.");
  assert.match(summary.working.sentence, /Add clamp \(run 2\)/);
});

test("big numbers: runs today, pass rate of finished runs, cost today against the $25 cap", () => {
  const { stats } = evalView();
  assert.deepEqual(
    [stats.runs_today, stats.runs_earlier, stats.passed_today, stats.finished_today, stats.failed_today],
    [9, 0, 7, 9, 1],
  );
  assert.equal(stats.daily_cap, DAILY_CAP);
  assert.equal(DAILY_CAP, 25);
  assert.ok(stats.cost_today && Math.abs(stats.cost_today.usd - 12.6) < 0.05, String(stats.cost_today?.usd));
  assert.equal(stats.cap_warning, false);
  assert.equal(stats.waiting, 0);
});

test("the map shows the latest run's team, project to run to task to agent", () => {
  const v = evalView();
  assert.equal(v.selected, "20261213T154315Z-2f2260");
  const map = v.runs.find((r) => r.id === v.selected)?.map ?? [];
  assert.deepEqual(
    map.map((n) => [n.col, n.label, n.status]),
    [
      [0, "Subscriber website", "passed"],
      [1, "Add clamp (run 2)", "passed"],
      [3, "Team lead", "passed"],
      [3, "Planner", "passed"],
      [2, "Add clamp function", "passed"],
      [3, "Builder", "passed"],
      [3, "Reviewer", "passed"],
    ],
  );
  const task = v.details[map[4].id];
  assert.deepEqual(task.review, { attempt: 1, of: 3, text: "passed" });
});

test("the slept run's planner shows as failed, not passed", () => {
  const v = evalView();
  const slept = v.runs.find((r) => r.id === "20261213T070348Z-7b680d");
  const planners = (slept?.map ?? []).filter((n) => n.label === "Planner");
  assert.equal(planners.length, 2);
  assert.ok(planners.some((n) => n.status === "failed"), JSON.stringify(planners.map((n) => n.status)));
});

test("activity is newest first, in plain sentences", () => {
  const { activity } = evalView();
  for (let i = 1; i < activity.length; i++) assert.ok(activity[i - 1].ts >= activity[i].ts, `item ${i}`);
  assert.match(activity[0].text, /^Add clamp \(run 2\): the run ended: passed, \$1\.00 of its \$5 cap\.$/);
  for (const a of activity) assert.doesNotMatch(a.text, /SubagentStop|PreToolUse|agent_id|orchestrator/, a.text);
});

// ---------- your own (interactive) runs ----------

const line = (e: Record<string, unknown>) =>
  JSON.stringify({ ts: "", run_id: "", project: "", source: "interactive", event: "", session_id: "s", agent_id: "", agent_type: "", task_id: "", tool_name: "", tool_use_id: "", detail: "", cwd: "/x", last_message: "", ...e }) + "\n";

/** A temp repo with one open interactive run, its tasks, log events and messages. */
function liveRepo(opts: { tasks?: Record<string, unknown>[]; events?: Record<string, unknown>[]; messages?: Record<string, unknown>[]; ended?: string; spec?: string; usage?: Record<string, unknown>[] }): Locations {
  const dir = mkdtempSync(join(tmpdir(), "view-"));
  const orch = join(dir, "orchestration");
  mkdirSync(join(orch, "logs"), { recursive: true });
  mkdirSync(join(orch, "messages"));
  const runId = "20261213T150000Z-abcdef";
  writeFileSync(join(orch, "run.json"), JSON.stringify({ run_id: runId, project: "subscriber-website", goal: "add a pure function trim(s) in src/trim.ts", source: "interactive", started_at: "2026-12-13T15:00:00Z", ended_at: opts.ended ?? "" }));
  writeFileSync(join(orch, "task-graph.json"), JSON.stringify({ schema: {}, tasks: opts.tasks ?? [] }));
  if (opts.spec) writeFileSync(join(orch, "spec.md"), opts.spec);
  const events = opts.events ?? [{ ts: "2026-12-13T15:00:01Z", event: "SessionStart", agent_type: "orchestrator" }];
  writeFileSync(join(orch, "logs", `${runId}.jsonl`), events.map(line).join("") + (opts.usage ?? []).map((u) => JSON.stringify(u) + "\n").join(""));
  writeFileSync(join(orch, "messages", `${runId}.jsonl`), (opts.messages ?? []).map((m) => JSON.stringify(m) + "\n").join(""));
  return { repo: dir, evalRuns: join(dir, "none") };
}
const view = (loc: Locations, now = NOW) => buildView(loadRuns(loc), { source: "interactive", now, dayOf: utcDay });

const task = { task_id: "T1", title: "Add trim and node:test tests", status: "in_progress", attempts: 1, agent_id: "b1", branch: "worktree-agent-b1", worktree_path: "/w", owned_files: ["src/trim.ts"], depends_on: [], last_review: "" };
const question = (id: string, body: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
  v: 1, id, ts: "2026-12-13T15:05:00Z", type: "question", from: { role: "agent", agent_type: "implementer" }, task_id: "T1", task_state: { status: "in_progress", attempts: 1, spec: "READY" }, body, ...extra,
});

test("a working run: the summary says who is doing what", () => {
  const v = view(liveRepo({ tasks: [task], events: [
    { ts: "2026-12-13T15:00:01Z", event: "SessionStart", agent_type: "orchestrator" },
    { ts: "2026-12-13T15:01:00Z", event: "SubagentStart", agent_id: "b1", agent_type: "implementer" },
  ] }));
  assert.equal(v.runs[0].status, "working");
  assert.equal(v.summary.working.status, "working");
  assert.match(v.summary.working.line, /working/i);
  assert.equal(v.runs[0].name, "Add trim");
});

test("a question from your own run needs you: inbox, waiting count, alert, and the risk rule", () => {
  const loc = liveRepo({ tasks: [task], spec: "Status: READY\n", messages: [
    question("m1", { summary: "Delete the old trim helper?", action: "delete", why: "It duplicates the new one.", what_changes: "src/old-trim.ts is removed.", undo: "Restore it from git." }),
    question("m2", { summary: "Read the style guide first?", action: "read", risk: "high" }),
    question("m3", { summary: "Push the branch?", action: "push", risk: "low" }),
  ] });
  const v = view(loc);
  assert.equal(v.runs[0].status, "needs_you");
  assert.equal(v.stats.waiting, 3);
  assert.equal(v.summary.waiting.status, "needs_you");
  const byTitle = Object.fromEntries(v.inbox.map((i) => [i.title, i]));
  const del = byTitle["Delete the old trim helper?"];
  assert.deepEqual([del.risk, del.why, del.what_changes, del.undo, del.who], ["high", "It duplicates the new one.", "src/old-trim.ts is removed.", "Restore it from git.", "Builder"]);
  assert.equal(byTitle["Read the style guide first?"].risk, "high", "an agent raised it");
  assert.equal(byTitle["Push the branch?"].risk, "high", "an agent can't lower it");
  assert.ok(v.alerts.some((a) => a.kind === "needs_you"));
});

test("a request stops waiting once it is answered, or once its task moved on", () => {
  const replied = view(liveRepo({ tasks: [task], messages: [
    question("m1", { summary: "Which name?", action: "change_code", revision: 1, body_hash: "h1" }),
    { v: 1, id: "r1", ts: "2026-12-13T15:06:00Z", type: "reply", from: { role: "owner" }, thread: "m1", task_id: "T1", task_state: { status: "in_progress", attempts: 1, spec: "READY" }, refers_to: { id: "m1", revision: 1, body_hash: "h1" }, body: { decision: "reply", text: "trim" } },
  ] }));
  assert.equal(replied.inbox.length, 0);
  const moved = view(liveRepo({ tasks: [{ ...task, attempts: 2 }], messages: [question("m1", { summary: "Which name?", action: "change_code" })] }));
  assert.equal(moved.inbox.length, 0, "asked on attempt 1, the task is on attempt 2 now");
  const newer = view(liveRepo({ tasks: [task], messages: [question("m1", { summary: "Which name?", action: "change_code" }, { v: 2 })] }));
  assert.equal(newer.inbox.length, 0, "a message format this page doesn't know is skipped");
});

test("a run that broke is broken now, with an alert; a blocked task needs you", () => {
  const broken = view(liveRepo({ tasks: [{ ...task, status: "pending" }], ended: "2026-12-13T15:30:00Z", events: [
    { ts: "2026-12-13T15:00:01Z", event: "SessionStart", agent_type: "orchestrator" },
    { ts: "2026-12-13T15:01:00Z", event: "SubagentStart", agent_id: "p1", agent_type: "architect" },
    { ts: "2026-12-13T15:02:00Z", event: "StopFailure", agent_id: "p1", agent_type: "architect" },
  ] }));
  assert.equal(broken.runs[0].status, "failed");
  assert.equal(broken.runs[0].broken, true);
  assert.equal(broken.summary.broken.status, "failed");
  assert.ok(broken.alerts.some((a) => a.kind === "broken"));
  assert.ok(broken.inbox.some((i) => i.id.startsWith("broken:")));

  const blocked = view(liveRepo({ tasks: [{ ...task, status: "blocked", attempts: 3 }], ended: "2026-12-13T15:30:00Z" }));
  assert.equal(blocked.runs[0].status, "needs_you");
  assert.ok(blocked.inbox.length >= 1);
});

test("your own run that ended with its plan still asking questions needs you", () => {
  const spec = "Status: DRAFT\n\n- Q1 Which file?\n- Q2 Which name?\n";
  const v = view(liveRepo({ spec, ended: "2026-12-13T15:30:00Z" }));
  assert.equal(v.runs[0].status, "needs_you");
  // While the run is open, its questions arrive as messages; the plan alone doesn't flag it.
  assert.equal(view(liveRepo({ spec })).runs[0].status, "working");
});

test("the daily cap: cost today counts every run today, and warns from 80% of $25", () => {
  const usage = (usd: number) => [{ ts: "2026-12-13T15:20:00Z", event: "RunUsage", agent_id: "", agent_type: "orchestrator", responses: 1, turns: 3, cost_usd: usd, lead_cost_usd: usd, unpriced: [] }];
  // The saved practice runs today cost about $12.60, so $7 more is under $20 and $8 more is over.
  const loc = (usd: number) => ({ ...liveRepo({ ended: "2026-12-13T15:30:00Z", usage: usage(usd) }), evalRuns: join(fixture, "no-eval-runs") });
  const withSaved = (usd: number) => {
    const l = loc(usd);
    const runs = [...loadRuns(l), ...loadRuns(saved)];
    return buildView(runs, { source: "interactive", now: NOW, dayOf: utcDay });
  };
  const under = withSaved(7);
  assert.equal(under.stats.cap_warning, false, String(under.stats.cost_today?.usd));
  assert.ok(!under.alerts.some((a) => a.kind === "cap"));
  const over = withSaved(8);
  assert.equal(over.stats.cap_warning, true, String(over.stats.cost_today?.usd));
  assert.ok(over.stats.cost_today?.estimated, "part of it is estimated from the logs");
  assert.ok(over.alerts.some((a) => a.kind === "cap"));
  // Tomorrow, today's spend no longer counts.
  const tomorrow = buildView([...loadRuns(loc(8)), ...loadRuns(saved)], { source: "interactive", now: new Date("2026-12-14T09:00:00Z"), dayOf: utcDay });
  assert.equal(tomorrow.stats.cap_warning, false);
});

test("mid-run, before the lead's first Stop, the cost is the finished agents' sum, marked partial", () => {
  const agent = { ts: "2026-12-13T15:10:00Z", event: "AgentUsage", agent_id: "p1", agent_type: "architect", responses: 3, turns: 4, cost_usd: 0.32, unpriced: [] };
  const v = view(liveRepo({ usage: [agent] }));
  assert.deepEqual(v.runs[0].cost, { usd: 0.32, estimated: true, partial: true });
  const unpriced = view(liveRepo({ usage: [agent, { ...agent, agent_id: "b1", cost_usd: null, unpriced: ["claude-new"] }] }));
  assert.equal(unpriced.runs[0].cost, null, "one agent without a price: not recorded, not a smaller number");
});
