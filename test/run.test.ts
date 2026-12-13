import { test } from "node:test";
import assert from "node:assert/strict";
import { checkRun, PROJECTS } from "../src/run.ts";
import { run } from "./helpers.ts";

const messages = (data: unknown, final = false) => checkRun(data, "run.json", final).map((i) => i.message);

test("a run.json as run-record.sh writes it has no issues, open or ended", () => {
  assert.deepEqual(messages(run()), []);
  assert.deepEqual(messages(run({ ended_at: "2026-12-13T01:20:00Z" }), true), []);
  for (const project of PROJECTS) assert.deepEqual(messages(run({ project }), true), [], project);
});

test("the projects are the two product areas and the audit lane", () => {
  assert.deepEqual([...PROJECTS], ["subscriber-website", "content-marketing", "audit"]);
});

test("run.json fields must be strings and the file an object", () => {
  assert.match(messages([])[0], /must be an object/);
  assert.ok(messages(run({ ended_at: null })).includes("ended_at must be a string"));
  assert.ok(messages({ run_id: "20261213T010227Z-0a1b2c" }).includes("project must be a string"));
});

test("source, project and run_id must have the values run-record.sh uses", () => {
  assert.ok(messages(run({ source: "teams" })).some((m) => m.startsWith("source must be one of interactive, eval")));
  assert.ok(messages(run({ project: "marketing" })).some((m) => m.includes('project "marketing" must be one of')));
  assert.ok(messages(run({ run_id: "run-1" })).some((m) => m.includes("is not <yyyymmddThhmmssZ>-<6 hex>")));
});

test("an open interactive run may have no project yet, but the final gate needs project and goal", () => {
  const fresh = run({ project: "", goal: "", source: "interactive" });
  assert.deepEqual(messages(fresh), []);
  const final = messages(fresh, true);
  assert.ok(final.some((m) => m.startsWith("project is not set")), final.join("; "));
  assert.ok(final.some((m) => m.startsWith("goal is not set")), final.join("; "));
});

test("the process fields run-record.sh adds at SessionStart are optional, and checked when present", () => {
  assert.deepEqual(messages(run({ pid: 4242, pid_started: "Sun Dec 13 15:43:14 2026", pid_command: "claude" })), []);
  assert.ok(messages(run({ pid: "4242" })).includes("pid must be a positive whole number"));
  assert.ok(messages(run({ pid: 0 })).includes("pid must be a positive whole number"));
  assert.ok(messages(run({ pid: 1, pid_command: 3 })).includes("pid_command must be a string"));
});
