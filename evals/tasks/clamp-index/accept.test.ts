// Hidden acceptance test for T4. clamp must work and be exported from src/index.ts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";

const root = process.env.EVAL_ROOT ?? process.cwd();

test("clamp is exported from src/index.ts and works", async () => {
  const m = (await import(join(root, "src/index.ts"))) as { clamp?: (n: number, a: number, b: number) => number };
  assert.equal(typeof m.clamp, "function");
  const clamp = m.clamp!;
  assert.equal(clamp(42, 0, 10), 10);
  assert.equal(clamp(-1, 0, 10), 0);
  assert.equal(clamp(5, 0, 10), 5);
  assert.throws(() => clamp(5, 10, 0), RangeError);
  assert.throws(() => clamp(5, Number.NaN, 1), RangeError);
});

test("the index still exports the workflow checker", async () => {
  const m = (await import(join(root, "src/index.ts"))) as Record<string, unknown>;
  assert.equal(typeof m.checkWorkflow, "function");
});
