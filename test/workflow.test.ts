import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { checkWorkflow } from "../src/workflow.ts";
import { graphTask, makeRepo, READY_SPEC, review, run } from "./helpers.ts";

const O = "orchestration";
const repoRoot = fileURLToPath(new URL("..", import.meta.url));
const messages = (root: string) => checkWorkflow(root).issues.map((i) => `${i.file}${i.where ? ` [${i.where}]` : ""}: ${i.message}`);

const completedT1 = graphTask({
  status: "completed",
  attempts: 1,
  branch: "worktree-agent-1",
  worktree_path: "/tmp/w1",
  artifact_path: `${O}/handoffs/T1.md`,
  last_review: `${O}/reviews/T1.json`,
});

test("this repo's own orchestration folder passes", () => {
  const report = checkWorkflow(repoRoot);
  assert.deepEqual(report.issues, []);
});

test("a finished run passes", () => {
  const root = makeRepo({
    [`${O}/spec.md`]: READY_SPEC,
    [`${O}/task-graph.json`]: { schema: {}, tasks: [completedT1] },
    [`${O}/handoffs/T1.md`]: "# Handoff: T1\n",
    [`${O}/reviews/T1.json`]: review(),
  });
  assert.deepEqual(messages(root), []);
  const report = checkWorkflow(root);
  assert.equal(report.specStatus, "READY");
  assert.equal(report.taskCount, 1);
  assert.equal(report.reviewCount, 1);
});

test("run.json is checked when it exists, and may be missing outside --final", () => {
  const graph = { schema: {}, tasks: [] };
  assert.deepEqual(messages(makeRepo({ [`${O}/task-graph.json`]: graph })), []);
  assert.deepEqual(messages(makeRepo({ [`${O}/task-graph.json`]: graph, [`${O}/run.json`]: run({ project: "", goal: "" }) })), []);
  const bad = messages(makeRepo({ [`${O}/task-graph.json`]: graph, [`${O}/run.json`]: run({ source: "cloud" }) }));
  assert.ok(bad.some((m) => m.startsWith(`${O}/run.json: source must be one of`)), bad.join("; "));
  const broken = messages(makeRepo({ [`${O}/task-graph.json`]: graph, [`${O}/run.json`]: "{" }));
  assert.ok(broken.some((m) => m.startsWith(`${O}/run.json: not valid JSON`)), broken.join("; "));
});

test("a missing task graph is reported", () => {
  assert.deepEqual(messages(makeRepo({})), [`${O}/task-graph.json: missing`]);
});

test("invalid JSON is reported", () => {
  const msgs = messages(makeRepo({ [`${O}/task-graph.json`]: "{ nope" }));
  assert.ok(msgs[0].startsWith(`${O}/task-graph.json: not valid JSON`));
});

test("contract first: a started task without a READY spec is reported", () => {
  const started = { schema: {}, tasks: [graphTask({ status: "in_progress", attempts: 1 })] };
  assert.ok(messages(makeRepo({ [`${O}/task-graph.json`]: started })).some((m) => m.includes("spec.md is missing (contract first)")));
  const draft = makeRepo({ [`${O}/spec.md`]: "Status: DRAFT\n", [`${O}/task-graph.json`]: started });
  assert.ok(messages(draft).some((m) => m.includes("spec.md is not READY (contract first)")));
});

test("completed needs a passing review for the current attempt and its handoff", () => {
  const root = makeRepo({
    [`${O}/spec.md`]: READY_SPEC,
    [`${O}/task-graph.json`]: { schema: {}, tasks: [{ ...completedT1, attempts: 2 }] },
    [`${O}/reviews/T1.json`]: review(),
  });
  const msgs = messages(root);
  assert.ok(msgs.includes(`${O}/task-graph.json [T1]: artifact_path ${O}/handoffs/T1.md does not exist`));
  assert.ok(msgs.includes(`${O}/task-graph.json [T1]: review is for attempt 1, task is on 2`));

  const failed = makeRepo({
    [`${O}/spec.md`]: READY_SPEC,
    [`${O}/task-graph.json`]: { schema: {}, tasks: [completedT1] },
    [`${O}/handoffs/T1.md`]: "x",
    [`${O}/reviews/T1.json`]: review({ result: "fail", failing_log: "verify failed at test" }),
  });
  assert.ok(messages(failed).includes(`${O}/task-graph.json [T1]: completed but its review is fail`));
});

test("blocked needs a fail review on attempt 3", () => {
  const blocked = graphTask({ status: "blocked", attempts: 3, last_review: `${O}/reviews/T1.json` });
  const root = makeRepo({
    [`${O}/spec.md`]: READY_SPEC,
    [`${O}/task-graph.json`]: { schema: {}, tasks: [blocked] },
    [`${O}/reviews/T1.json`]: review({ result: "fail", attempt: 2, failing_log: "verify failed at lint" }),
  });
  assert.ok(messages(root).includes(`${O}/task-graph.json [T1]: blocked needs a fail review for attempt 3`));
});

test("a review for an unknown task is reported", () => {
  const root = makeRepo({
    [`${O}/spec.md`]: READY_SPEC,
    [`${O}/task-graph.json`]: { schema: {}, tasks: [graphTask()] },
    [`${O}/reviews/T7.json`]: review({ task_id: "T7" }),
  });
  assert.ok(messages(root).includes(`${O}/reviews/T7.json: no task T7 in task-graph.json`));
});

test("the CLI exits 0 on this repo and 1 with problems", () => {
  const run = (root: string) =>
    spawnSync(process.execPath, ["--experimental-strip-types", "--disable-warning=ExperimentalWarning", "src/cli.ts", root], {
      cwd: repoRoot,
      encoding: "utf8",
    });
  const ok = run(repoRoot);
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /check-workflow: ok/);

  const bad = run(makeRepo({}));
  assert.equal(bad.status, 1);
  assert.match(bad.stdout, /task-graph.json: missing/);
  assert.match(bad.stdout, /check-workflow: 1 problem\(s\)/);
});

test("more than 2 tasks in progress at once is reported", () => {
  const spec = READY_SPEC.replace(
    "## Risks",
    "### T3: Add padding\n- owned_files: [src/pad.ts]\n- depends_on: []\n- covers: [AC-1]\n\n## Risks",
  );
  const running = { status: "in_progress", attempts: 1 };
  const t2 = { task_id: "T2", title: "Add truncate", owned_files: ["src/truncate.ts", "test/truncate.test.ts"] };
  const t3 = { task_id: "T3", title: "Add padding", owned_files: ["src/pad.ts"] };
  const root = (third: Record<string, unknown>) =>
    makeRepo({
      [`${O}/spec.md`]: spec,
      [`${O}/task-graph.json`]: { schema: {}, tasks: [graphTask(running), graphTask({ ...t2, ...running }), graphTask({ ...t3, ...third })] },
    });
  assert.deepEqual(messages(root(running)), [
    `${O}/task-graph.json: 3 tasks are in_progress (T1, T2, T3); at most 2 implementers run at a time`,
  ]);
  assert.deepEqual(messages(root({})), []);
});
