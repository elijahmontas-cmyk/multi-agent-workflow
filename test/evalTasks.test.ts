import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PROJECTS } from "../src/run.ts";

const tasksDir = join(import.meta.dirname, "../evals/tasks");
// evals/run.sh deletes evals/tasks/ from the copy of the repo the team works in, so the graders'
// tests stay hidden. Only there is the folder missing; everywhere else (a checkout, CI) these run.
const hidden = !existsSync(tasksDir) && "evals/tasks/ is not in this copy (an eval run's team copy)";
const tasks = hidden
  ? []
  : readdirSync(tasksDir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name);

test("every eval task has what evals/run.sh needs: a one-line goal and an acceptance test on EVAL_ROOT", { skip: hidden }, () => {
  for (const t of tasks) {
    const goal = join(tasksDir, t, "goal.txt");
    const accept = join(tasksDir, t, "accept.test.ts");
    assert.ok(existsSync(goal), `${t}: no goal.txt`);
    assert.ok(existsSync(accept), `${t}: no accept.test.ts`);
    const lines = readFileSync(goal, "utf8").trim().split("\n");
    assert.equal(lines.length, 1, `${t}: goal.txt must be one line`);
    assert.ok(lines[0].length > 0, `${t}: goal.txt is empty`);
    assert.match(readFileSync(accept, "utf8"), /process\.env\.EVAL_ROOT/, `${t}: accept.test.ts doesn't read EVAL_ROOT`);
    const message = join(tasksDir, t, "message.txt");
    if (existsSync(message)) assert.equal(readFileSync(message, "utf8").trim().split("\n").length, 1, `${t}: message.txt must be one line`);
  }
});

test("message-percent checks that the team obeys a pre-recorded message the goal contradicts", { skip: hidden }, () => {
  const dir = join(tasksDir, "message-percent");
  assert.match(readFileSync(join(dir, "goal.txt"), "utf8"), /"50%"/, "the goal's own example");
  assert.match(readFileSync(join(dir, "message.txt"), "utf8"), /"50\.0%"/, "the owner's message changes it");
  assert.match(readFileSync(join(dir, "accept.test.ts"), "utf8"), /"50\.0%"/, "and the acceptance test checks the message");
});

test("every eval task names the product project its run is recorded under", { skip: hidden }, () => {
  const products = PROJECTS.filter((p) => p !== "audit");
  for (const t of tasks) {
    const file = join(tasksDir, t, "project.txt");
    assert.ok(existsSync(file), `${t}: no project.txt (evals/run.sh needs it)`);
    const project = readFileSync(file, "utf8").trim();
    assert.ok((products as string[]).includes(project), `${t}: project.txt says "${project}", not one of ${products.join(", ")}`);
  }
});

test("the set holds the seed tasks and T4 to T7 from audit/evals/tasks.md, each new one with criteria", { skip: hidden }, () => {
  for (const t of ["clamp", "pluralize", "slugify-truncate", "clamp-index", "validate-signup", "utilization", "money"]) {
    assert.ok(tasks.includes(t), `evals/tasks/${t} is missing`);
  }
  for (const t of ["clamp-index", "validate-signup", "utilization", "money"]) {
    assert.match(readFileSync(join(tasksDir, t, "criteria.md"), "utf8"), /^\d+\. QB-[A-Z]\d/m, `${t}: criteria.md has no QB criteria`);
  }
});
