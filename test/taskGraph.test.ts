import { test } from "node:test";
import assert from "node:assert/strict";
import { parseSpec } from "../src/spec.ts";
import { checkGraphAgainstSpec, checkTaskGraph, type GraphTask } from "../src/taskGraph.ts";
import { graphTask, READY_SPEC } from "./helpers.ts";

const messages = (tasks: unknown[]) =>
  checkTaskGraph({ schema: {}, tasks }).issues.map((i) => (i.where ? `${i.where}: ${i.message}` : i.message));

const done = { status: "completed", attempts: 1, branch: "b", worktree_path: "/w", artifact_path: "h.md", last_review: "r.json" };

test("the repo's own empty task graph is valid", () => {
  assert.deepEqual(messages([]), []);
});

test("a well-formed graph has no issues", () => {
  const t2 = graphTask({ task_id: "T2", owned_files: ["src/truncate.ts"], depends_on: ["T1"], status: "in_progress", attempts: 1 });
  assert.deepEqual(messages([graphTask(done), t2]), []);
});

test("wrong types and unknown statuses are reported", () => {
  const msgs = messages([graphTask({ status: "done", attempts: "1", owned_files: "src/a.ts" })]);
  assert.ok(msgs.includes("T1: status must be one of pending, in_progress, blocked, review, completed"));
  assert.ok(msgs.includes("T1: attempts must be an integer"));
  assert.ok(msgs.includes("T1: owned_files must be an array of strings"));
});

test("a non-object top level or missing tasks array is reported", () => {
  assert.equal(checkTaskGraph([]).issues.length, 1);
  assert.deepEqual(
    checkTaskGraph({ schema: {} }).issues.map((i) => i.message),
    ['"tasks" must be an array'],
  );
});

test("the 3-attempt rule is enforced", () => {
  assert.ok(messages([graphTask({ status: "in_progress", attempts: 4 })]).includes("T1: attempts is 4; it must be 0 to 3"));
  assert.ok(messages([graphTask({ status: "blocked", attempts: 2 })]).some((m) => m.startsWith("T1: blocked with 2 attempts")));
  assert.ok(messages([graphTask({ status: "pending", attempts: 3 })]).includes("T1: pending after 3 attempts; it should be blocked"));
});

test("started statuses need an attempt, and review needs branch and worktree", () => {
  assert.ok(messages([graphTask({ status: "in_progress" })]).includes("T1: status in_progress needs at least 1 attempt"));
  const msgs = messages([graphTask({ status: "review", attempts: 1 })]);
  assert.ok(msgs.includes("T1: status review needs branch"));
  assert.ok(msgs.includes("T1: status review needs worktree_path"));
});

test("review and completed need the implementer's agent_id, which event-log.sh records", () => {
  for (const status of ["review", "completed"]) {
    const t = graphTask({ status, attempts: 1, agent_id: "", branch: "b", worktree_path: "/w", artifact_path: "h.md", last_review: "r.json" });
    assert.ok(messages([t]).includes(`T1: status ${status} needs agent_id`), status);
  }
  assert.ok(!messages([graphTask({ status: "in_progress", attempts: 1, agent_id: "" })]).some((m) => m.includes("agent_id")),
    "an implementer that hasn't copied its handoff yet has no agent_id");
  const old = graphTask();
  delete old.agent_id;
  assert.ok(messages([{ ...old, builtin_task_id: "1" }]).includes("T1: agent_id must be a string"));
});

test("a task cannot start before its dependency is completed", () => {
  const t2 = graphTask({ task_id: "T2", owned_files: ["b.ts"], depends_on: ["T1"], status: "in_progress", attempts: 1 });
  assert.ok(messages([graphTask(), t2]).includes("T2: status in_progress but its dependency T1 is pending"));
});

test("overlapping owned_files without depends_on are reported", () => {
  const msgs = messages([graphTask(), graphTask({ task_id: "T2", owned_files: ["src/"] })]);
  assert.ok(msgs.some((m) => m.startsWith("T1, T2: owned_files overlap")));
});

test("the graph must mirror the spec's task split", () => {
  const spec = parseSpec(READY_SPEC);
  const ok = checkTaskGraph({ schema: {}, tasks: [graphTask()] }).tasks;
  assert.deepEqual(checkGraphAgainstSpec(ok, spec.tasks), []);

  const bad: GraphTask[] = [
    { ...ok[0], owned_files: ["src/other.ts"] },
    { ...ok[0], task_id: "T9" },
  ];
  assert.deepEqual(
    checkGraphAgainstSpec(bad, spec.tasks).map((i) => `${i.where}: ${i.message}`),
    ["T1: owned_files differ from spec.md", "T9: task is not in spec.md's task split"],
  );
});

test("extra depends_on added to order overlapping tasks is allowed", () => {
  const spec = parseSpec(READY_SPEC);
  const t2 = checkTaskGraph({ schema: {}, tasks: [graphTask({ task_id: "T2", owned_files: ["src/truncate.ts", "test/truncate.test.ts"], depends_on: ["T1"] })] }).tasks;
  assert.deepEqual(checkGraphAgainstSpec(t2, spec.tasks), []);
});
