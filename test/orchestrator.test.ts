import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { checkReview } from "../src/review.ts";
import { review } from "./helpers.ts";

const orchestrator = readFileSync(join(import.meta.dirname, "../.claude/agents/orchestrator.md"), "utf8");
const retryFilter = orchestrator.split("\n").find((l) => l.includes("before a retry, drop any finding")) ?? "";

// One finding per basis that src/review.ts accepts, with the words the orchestrator's filter uses for it.
const bases: [string, string][] = [
  ["AC id", "AC-1: returns 11 for clamp(12, 0, 10)."],
  ["QB id", "QB-C3: the NaN test was removed in this attempt."],
  ["owned_files", "owned_files: src/index.ts changed but is not owned."],
  ["verify", "verify failed at test."],
];

test("the orchestrator's retry filter keeps every finding a review may hold", () => {
  assert.ok(retryFilter, "orchestrator.md has no retry filter line");
  for (const [words, issue] of bases) {
    const data = review({ result: "fail", failing_log: "x", findings: [{ file: "src/a.ts", line: 1, issue }] });
    assert.deepEqual(checkReview(data, "reviews/T1.json", "T1").issues, [], `review.ts rejects "${issue}"`);
    assert.ok(retryFilter.includes(words), `the retry filter would drop a finding like "${issue}": it doesn't name ${words}`);
  }
});

const implementer = readFileSync(join(import.meta.dirname, "../.claude/agents/implementer.md"), "utf8");
const frontmatter = (md: string) => md.split("---")[1];

test("the orchestrator doesn't depend on the built-in task tools", () => {
  const tools = /^tools: (.*)$/m.exec(frontmatter(orchestrator))?.[1] ?? "";
  for (const t of ["TaskCreate", "TaskGet", "TaskList", "TaskUpdate"]) assert.ok(!tools.includes(t), `orchestrator.md tools list ${t}`);
  assert.ok(!/TaskCreate|TaskUpdate|TaskCompleted hook then/.test(orchestrator.split("---").slice(2).join("---")), "orchestrator.md still has a task-tool step");
  assert.match(orchestrator, /`orchestration\/task-graph\.json` is the record of every task/);
});

test("the orchestrator records a task's start before the implementer runs, and names the task in the Agent call", () => {
  const dispatch = orchestrator.slice(orchestrator.indexOf("### 3. Dispatch"), orchestrator.indexOf("### 4. Review"));
  const setFirst = dispatch.indexOf("Before you spawn it, set the task");
  const spawn = dispatch.indexOf("Spawn an implementer");
  assert.ok(setFirst > 0 && setFirst < spawn, "in_progress must be set before the implementer is spawned");
  assert.match(orchestrator, /Start every Agent call's `description` with the task id/);
  assert.match(orchestrator, /Read `task-graph\.json` again right before every Write of it/);
});

test("the orchestrator sets the run's project and goal at the start", () => {
  const start = orchestrator.slice(orchestrator.indexOf("### 0. Start"), orchestrator.indexOf("### 1. Contract"));
  assert.match(start, /`subscriber-website`/);
  assert.match(start, /`content-marketing`/);
  assert.match(start, /set `goal` to the user's goal/);
});

test("the implementer's first change is the handoff file the event log links it by", () => {
  const steps = implementer.slice(implementer.indexOf("## Steps"), implementer.indexOf("## Return"));
  const copy = steps.indexOf("then Write it unchanged to `orchestration/handoffs/<task_id>.md`");
  const change = steps.indexOf("Make the change");
  assert.ok(copy > 0 && copy < change, "the handoff copy must come before the change");
});
