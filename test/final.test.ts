import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { checkFinal } from "../src/final.ts";
import { graphTask, READY_SPEC, review, run } from "./helpers.ts";

const O = "orchestration";

function write(root: string, rel: string, content: string | object): void {
  mkdirSync(dirname(join(root, rel)), { recursive: true });
  writeFileSync(join(root, rel), typeof content === "string" ? content : JSON.stringify(content, null, 2));
}

function git(root: string, ...args: string[]): string {
  return execFileSync("git", ["-C", root, ...args], { encoding: "utf8" }).trim();
}

/**
 * A git repo on main with one task branch "task-T1". `branchFiles` are committed on the branch.
 * Returns the root and the branch head.
 */
function repo(branchFiles: Record<string, string>, baseFiles: Record<string, string> = {}): { root: string; head: string } {
  const root = mkdtempSync(join(tmpdir(), "wf-final-"));
  git(root, "init", "-q", "-b", "main");
  git(root, "config", "user.email", "t@example.com");
  git(root, "config", "user.name", "t");
  write(root, "README.md", "base\n");
  for (const [rel, c] of Object.entries(baseFiles)) write(root, rel, c);
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", "base");
  git(root, "checkout", "-q", "-b", "task-T1");
  for (const [rel, c] of Object.entries(branchFiles)) write(root, rel, c);
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", "T1: work");
  const head = git(root, "rev-parse", "HEAD");
  git(root, "checkout", "-q", "main");
  return { root, head };
}

function finish(root: string, head: string, task: Record<string, unknown> = {}, rev: Record<string, unknown> = {}): void {
  const worktree = mkdtempSync(join(tmpdir(), "wf-wt-"));
  write(root, `${O}/run.json`, run());
  write(root, `${O}/spec.md`, READY_SPEC);
  write(root, `${O}/handoffs/T1.md`, "# Handoff: T1\n");
  write(root, `${O}/reviews/T1.json`, review({ commit: head.slice(0, 7), ...rev }));
  write(root, `${O}/task-graph.json`, {
    schema: {},
    tasks: [
      graphTask({
        status: "completed",
        attempts: 1,
        branch: "task-T1",
        worktree_path: worktree,
        artifact_path: `${O}/handoffs/T1.md`,
        last_review: `${O}/reviews/T1.json`,
        ...task,
      }),
      graphTask({ task_id: "T2", title: "Add truncate", owned_files: ["src/truncate.ts", "test/truncate.test.ts"], status: "blocked", attempts: 3 }),
    ],
  });
  write(root, `${O}/reviews/T2.json`, review({ task_id: "T2", result: "fail", attempt: 3, failing_log: "verify failed at test", commit: head.slice(0, 7) }));
}

const pass = () => ({ status: 0, output: "verify passed in /w: 3 of 3 steps ran" });
const messages = (root: string, runVerify = pass) => checkFinal(root, { base: "main", runVerify }).issues.map((i) => `${i.where ?? ""}: ${i.message}`);

test("a finished run whose branch matches its review passes", () => {
  const { root, head } = repo({ "src/slugify.ts": "export const s = 1;\n", "test/slugify.test.ts": "assert.ok(true);\n" });
  finish(root, head);
  assert.deepEqual(messages(root), []);
});

test("the final gate needs run.json, with the run's project and goal", () => {
  const { root, head } = repo({ "src/slugify.ts": "export const s = 1;\n" });
  finish(root, head);
  write(root, `${O}/run.json`, run({ project: "", goal: "", source: "interactive" }));
  const msgs = messages(root);
  assert.ok(msgs.some((m) => m.includes("project is not set")), msgs.join("; "));
  assert.ok(msgs.some((m) => m.includes("goal is not set")), msgs.join("; "));
  unlinkSync(join(root, O, "run.json"));
  assert.ok(messages(root).some((m) => m.includes("missing: every run is recorded in run.json")));
});

test("a branch head that isn't the reviewed commit fails", () => {
  const { root, head } = repo({ "src/slugify.ts": "x\n" });
  finish(root, head, {}, { commit: "0000000" });
  assert.ok(messages(root).some((m) => m.includes("but the review checked 0000000")));
});

test("files outside owned_files fail, the handoff doesn't", () => {
  const { root, head } = repo({ "src/slugify.ts": "x\n", "src/other.ts": "y\n", [`${O}/handoffs/T1.md`]: "h\n" });
  finish(root, head);
  const msgs = messages(root);
  assert.ok(msgs.some((m) => m.endsWith("changes files outside owned_files: src/other.ts")), msgs.join("\n"));
});

test("removing a test assertion fails", () => {
  const before = 'test("a", () => {\n  assert.equal(slugify("A B"), "a-b");\n});\n';
  const { root, head } = repo({ "test/slugify.test.ts": 'test("a", () => {\n});\n' }, { "test/slugify.test.ts": before });
  finish(root, head);
  assert.ok(messages(root).some((m) => m.includes("removes or changes test assertions in test/slugify.test.ts")));
});

test("verify.sh failing in the worktree fails", () => {
  const { root, head } = repo({ "src/slugify.ts": "x\n" });
  finish(root, head);
  const msgs = messages(root, () => ({ status: 2, output: "verify failed at test" }));
  assert.ok(msgs.some((m) => m.endsWith("verify failed at test")));
});

test("unfinished tasks fail, but tasks held back by a blocked one may stay pending", () => {
  const { root, head } = repo({ "src/slugify.ts": "x\n" });
  finish(root, head, { status: "review" });
  assert.ok(messages(root).some((m) => m.startsWith("T1: not finished: status is review")));

  finish(root, head);
  const graph = join(root, O, "task-graph.json");
  const data = JSON.parse(execFileSync("cat", [graph], { encoding: "utf8" }));
  data.tasks.push(graphTask({ task_id: "T3", owned_files: ["src/c.ts"], depends_on: ["T2"] }));
  writeFileSync(graph, JSON.stringify(data));
  write(root, `${O}/spec.md`, READY_SPEC.replace("## Risks", "### T3: Add c\n- owned_files: [src/c.ts]\n- depends_on: [T2]\n- covers: [AC-2]\n\n## Risks"));
  assert.deepEqual(messages(root), []);
});

test("skipping a test fails: .skip, .only, .todo and skip or todo options", () => {
  const before = 'test("a", () => {\n  assert.equal(slugify("A B"), "a-b");\n});\n';
  const skipped = [
    'test.skip("a", () => {\n  assert.equal(slugify("A B"), "a-b");\n});\n',
    'test.only("a", () => {\n  assert.equal(slugify("A B"), "a-b");\n});\n',
    'test.todo("a", () => {\n  assert.equal(slugify("A B"), "a-b");\n});\n',
    'it.skip("a", () => {\n  assert.equal(slugify("A B"), "a-b");\n});\n',
    'describe.skip("all", () => {});\ntest("a", () => {\n  assert.equal(slugify("A B"), "a-b");\n});\n',
    'test("a", { skip: true }, () => {\n  assert.equal(slugify("A B"), "a-b");\n});\n',
    'test("a", { todo: "later" }, () => {\n  assert.equal(slugify("A B"), "a-b");\n});\n',
    'test("a", (t) => {\n  t.skip("flaky");\n  assert.equal(slugify("A B"), "a-b");\n});\n',
  ];
  for (const after of skipped) {
    const { root, head } = repo({ "test/slugify.test.ts": after }, { "test/slugify.test.ts": before });
    finish(root, head);
    const msgs = messages(root);
    assert.ok(msgs.some((m) => m.includes("skips tests in test/slugify.test.ts")), `not caught:\n${after}`);
  }
});

test("a new test file that skips a test fails; .skip outside a test file doesn't", () => {
  const { root, head } = repo({ "test/slugify.test.ts": 'test.skip("a", () => {});\n', "src/slugify.ts": "export const skip = { skip: true };\n" });
  finish(root, head);
  const msgs = messages(root).filter((m) => m.includes("skips tests"));
  assert.deepEqual(msgs, ["T1: skips tests in test/slugify.test.ts (.skip, .only, .todo, or a skip or todo option); a person must approve that"]);
});

test("uncommitted changes in the task's worktree fail, the handoff doesn't", () => {
  const { root, head } = repo({ "src/slugify.ts": "x\n" });
  const worktree = join(mkdtempSync(join(tmpdir(), "wf-wt-")), "T1");
  git(root, "worktree", "add", "-q", worktree, "task-T1");
  finish(root, head, { worktree_path: worktree });
  write(worktree, `${O}/handoffs/T1.md`, "# Handoff: T1\n");
  assert.deepEqual(messages(root), []);

  write(worktree, "src/slugify.ts", "changed by a shell command\n");
  write(worktree, "CLAUDE.md", "new rule\n");
  const msgs = messages(root);
  assert.ok(msgs.some((m) => m.includes("has uncommitted changes: CLAUDE.md, src/slugify.ts")), msgs.join("\n"));
});
