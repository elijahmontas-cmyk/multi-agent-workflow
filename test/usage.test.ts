// usage.sh (cost and turns per agent and per run) and the process id run-record.sh records.
// The transcripts in test/fixtures/dashboard-repo/transcripts/ are the 9 saved eval runs' Claude
// Code transcripts, cut down to line types, message ids, models and token usage.

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const hooksDir = fileURLToPath(new URL("../.claude/hooks/", import.meta.url));
const pricesFile = fileURLToPath(new URL("../dashboard/prices.json", import.meta.url));
const fixture = fileURLToPath(new URL("./fixtures/dashboard-repo", import.meta.url));
const transcripts = join(fixture, "transcripts");
const hasJq = spawnSync("jq", ["--version"]).status === 0;
const skip = !hasJq && "jq is not installed";

interface Result {
  run_id: string;
  cost_usd: number;
  turns: number;
}
const results = new Map(
  readFileSync(join(fixture, "evals", "results.jsonl"), "utf8")
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l) as Result)
    .map((r) => [r.run_id, r]),
);

/** A temp project with dashboard/prices.json and an open run. */
function project(runId: string, ended = ""): string {
  const dir = mkdtempSync(join(tmpdir(), "wf-usage-"));
  mkdirSync(join(dir, "orchestration", "logs"), { recursive: true });
  mkdirSync(join(dir, "dashboard"));
  copyFileSync(pricesFile, join(dir, "dashboard", "prices.json"));
  writeFileSync(join(dir, "orchestration", "run.json"), JSON.stringify({ run_id: runId, project: "subscriber-website", goal: "g", source: "eval", started_at: "", ended_at: ended }));
  return dir;
}

function usage(dir: string, input: Record<string, unknown>) {
  const r = spawnSync("bash", [join(hooksDir, "usage.sh")], {
    input: JSON.stringify({ session_id: "s1", cwd: dir, ...input }),
    encoding: "utf8",
    env: { ...process.env, CLAUDE_PROJECT_DIR: dir },
  });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

const lines = (dir: string, runId: string) => {
  const f = join(dir, "orchestration", "logs", `${runId}.jsonl`);
  return existsSync(f) ? readFileSync(f, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l) as Record<string, unknown>) : [];
};

/** Replays one saved run: SubagentStop for each subagent transcript, then Stop for the lead. */
function replay(runId: string) {
  const dir = project(runId);
  const folder = join(transcripts, runId);
  for (const f of readdirSync(folder).filter((n) => n.startsWith("agent-"))) {
    const r = usage(dir, { hook_event_name: "SubagentStop", agent_id: f.slice(6, -6), agent_type: "implementer", agent_transcript_path: join(folder, f) });
    assert.equal(r.status, 0);
    assert.equal(r.stdout, "", "usage.sh prints nothing");
  }
  assert.equal(usage(dir, { hook_event_name: "Stop", agent_type: "orchestrator", transcript_path: join(folder, "lead.jsonl") }).status, 0);
  return lines(dir, runId);
}

// The six runs that finished normally. In the other three, Claude Code billed a little more than
// the transcripts record (see dashboard/CONTRACT.md, "Cost and turns").
const CLEAN = ["20261213T044226Z-cd136d", "20261213T044622Z-370513", "20261213T045029Z-a00da0", "20261213T045252Z-06fd93", "20261213T151702Z-7f07a6", "20261213T154315Z-2f2260"];

test("usage.sh: turns equal the num_turns Claude Code reported, on all 9 saved runs", { skip }, () => {
  const runs = readdirSync(transcripts);
  assert.equal(runs.length, 9);
  for (const runId of runs) {
    const out = replay(runId);
    const run = out.at(-1);
    assert.equal(run?.event, "RunUsage", runId);
    assert.equal(run?.turns, results.get(runId)?.turns, `${runId}: turns`);
    assert.equal(out.filter((l) => l.event === "AgentUsage").length, readdirSync(join(transcripts, runId)).length - 1, `${runId}: one AgentUsage per subagent`);
  }
});

test("usage.sh: cost from the transcripts and the price table matches Claude Code's own cost", { skip }, () => {
  for (const runId of readdirSync(transcripts)) {
    const run = replay(runId).at(-1) as { cost_usd: number; lead_cost_usd: number; agents_cost_usd: number; unpriced: string[] };
    const billed = results.get(runId)?.cost_usd ?? NaN;
    assert.deepEqual(run.unpriced, [], runId);
    assert.ok(Math.abs(run.cost_usd - (run.lead_cost_usd + run.agents_cost_usd)) < 1e-9, `${runId}: lead + agents`);
    // Never more than the bill: the page may say "about", never overstate.
    assert.ok(run.cost_usd <= billed * 1.0001, `${runId}: ${run.cost_usd} > billed ${billed}`);
    if (CLEAN.includes(runId)) assert.ok(Math.abs(run.cost_usd - billed) / billed < 0.01, `${runId}: ${run.cost_usd} vs billed ${billed}`);
  }
});

test("usage.sh: a model missing from the price table makes the cost not recorded, never $0", { skip }, () => {
  const dir = project("20261213T000000Z-aaaaaa");
  const t = join(dir, "t.jsonl");
  writeFileSync(
    t,
    [
      '{"type":"user"}',
      '{"type":"assistant","message":{"id":"m1","model":"claude-opus-5-5","usage":{"input_tokens":10,"output_tokens":10}}}',
      '{"type":"assistant","message":{"id":"m2","model":"claude-new-model","usage":{"input_tokens":10,"output_tokens":10}}}',
      "not json, cut off mid-wri",
    ].join("\n"),
  );
  usage(dir, { hook_event_name: "SubagentStop", agent_id: "x1", agent_type: "reviewer", agent_transcript_path: t });
  const [line] = lines(dir, "20261213T000000Z-aaaaaa");
  assert.equal(line.cost_usd, null);
  assert.deepEqual(line.unpriced, ["claude-new-model"]);
  assert.equal(line.responses, 2);
  assert.equal(line.turns, 1);
});

test("usage.sh: one response over several lines counts once; 1-hour cache writes use their own price", { skip }, () => {
  const dir = project("20261213T000000Z-bbbbbb");
  const t = join(dir, "t.jsonl");
  const u = '"usage":{"input_tokens":0,"output_tokens":1000000,"cache_read_input_tokens":0,"cache_creation_input_tokens":2000000,"cache_creation":{"ephemeral_5m_input_tokens":1000000,"ephemeral_1h_input_tokens":1000000}}';
  writeFileSync(t, [`{"type":"assistant","message":{"id":"m1","model":"claude-sonnet-5-5",${u}}}`, `{"type":"assistant","message":{"id":"m1","model":"claude-sonnet-5-5",${u}}}`].join("\n"));
  usage(dir, { hook_event_name: "SubagentStop", agent_id: "x1", agent_type: "reviewer", agent_transcript_path: t });
  const [line] = lines(dir, "20261213T000000Z-bbbbbb");
  // Sonnet 5.5: $10 output + $2.50 (5-minute write) + $4 (1-hour write), per million tokens.
  assert.equal(line.cost_usd, 16.5);
  assert.equal(line.responses, 1);
});

test("usage.sh: nothing is logged without an open run, except at SessionEnd for the run this session used", { skip }, () => {
  const runId = "20261213T000000Z-cccccc";
  const lead = join(transcripts, "20261213T154315Z-2f2260", "lead.jsonl");
  const closed = project(runId, "2026-12-13T00:10:00Z");
  usage(closed, { hook_event_name: "Stop", transcript_path: lead });
  usage(closed, { hook_event_name: "SessionEnd", transcript_path: lead });
  assert.deepEqual(lines(closed, runId), [], "a closed run this session never logged to");

  writeFileSync(join(closed, "orchestration", "logs", `${runId}.jsonl`), JSON.stringify({ event: "SessionStart", session_id: "s1" }) + "\n");
  usage(closed, { hook_event_name: "SessionEnd", transcript_path: lead });
  assert.equal(lines(closed, runId).at(-1)?.event, "RunUsage", "SessionEnd still records the run it just closed");

  const none = mkdtempSync(join(tmpdir(), "wf-usage-"));
  assert.equal(usage(none, { hook_event_name: "Stop", transcript_path: lead }).status, 0);
  assert.equal(existsSync(join(none, "orchestration")), false);
  assert.equal(usage(none, { hook_event_name: "PreToolUse" }).status, 0);
});

test("the price table names its source and date, with every price for each model", () => {
  const p = JSON.parse(readFileSync(pricesFile, "utf8")) as { source: string; checked: string; models: Record<string, Record<string, unknown>> };
  assert.match(p.source, /^https:\/\/platform\.claude\.com\/docs\/en\/about-claude\/pricing$/);
  assert.match(p.checked, /^\d{4}-\d{2}-\d{2}$/);
  for (const [model, row] of Object.entries(p.models))
    for (const k of ["input", "cache_write_5m", "cache_write_1h", "cache_read", "output"]) assert.equal(typeof row[k], "number", `${model}.${k}`);
});

test("run-record --hook records the Claude Code process at SessionStart, for a new run and a kept one", { skip }, () => {
  for (const keep of [false, true]) {
    const dir = mkdtempSync(join(tmpdir(), "wf-pid-"));
    mkdirSync(join(dir, "orchestration"));
    const run = (args: string[], input = "") =>
      spawnSync("bash", [join(hooksDir, "run-record.sh"), ...args], { input, encoding: "utf8", env: { ...process.env, CLAUDE_PROJECT_DIR: dir } });
    if (keep) run(["start", "--source", "eval", "--project", "subscriber-website"]);
    assert.equal(run(["--hook"], JSON.stringify({ hook_event_name: "SessionStart", agent_type: "orchestrator", cwd: dir })).status, 0);
    const rec = JSON.parse(readFileSync(join(dir, "orchestration", "run.json"), "utf8")) as Record<string, unknown>;
    // The hook's parent here is this test process (bash is not a shell wrapper it skips past).
    assert.equal(rec.pid, process.pid, `keep=${keep}`);
    // ps names the process differently by platform ("node" on macOS, "MainThread" on Linux).
    assert.equal(rec.pid_command, spawnSync("ps", ["-o", "comm=", "-p", String(process.pid)], { encoding: "utf8" }).stdout.trim());
    assert.ok(String(rec.pid_started).length > 10);
    if (keep) assert.equal(rec.source, "eval", "the eval run is kept");
  }
});
