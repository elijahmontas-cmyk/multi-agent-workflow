import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const tasksDir = join(import.meta.dirname, "../evals/tasks");
const tasks = readdirSync(tasksDir, { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => d.name);

test("every eval task has what evals/run.sh needs: a one-line goal and an acceptance test on EVAL_ROOT", () => {
  for (const t of tasks) {
    const goal = join(tasksDir, t, "goal.txt");
    const accept = join(tasksDir, t, "accept.test.ts");
    assert.ok(existsSync(goal), `${t}: no goal.txt`);
    assert.ok(existsSync(accept), `${t}: no accept.test.ts`);
    const lines = readFileSync(goal, "utf8").trim().split("\n");
    assert.equal(lines.length, 1, `${t}: goal.txt must be one line`);
    assert.ok(lines[0].length > 0, `${t}: goal.txt is empty`);
    assert.match(readFileSync(accept, "utf8"), /process\.env\.EVAL_ROOT/, `${t}: accept.test.ts doesn't read EVAL_ROOT`);
  }
});

test("the set holds the seed tasks and T4 to T7 from audit/evals/tasks.md, each new one with criteria", () => {
  for (const t of ["clamp", "pluralize", "slugify-truncate", "clamp-index", "validate-signup", "utilization", "money"]) {
    assert.ok(tasks.includes(t), `evals/tasks/${t} is missing`);
  }
  for (const t of ["clamp-index", "validate-signup", "utilization", "money"]) {
    assert.match(readFileSync(join(tasksDir, t, "criteria.md"), "utf8"), /^\d+\. QB-[A-Z]\d/m, `${t}: criteria.md has no QB criteria`);
  }
});
