// Acceptance test for the clamp eval task. Written by a person, not by the team.
// Run against a task worktree: EVAL_ROOT=<worktree> node --experimental-strip-types --test <this file>
import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";

const { clamp } = (await import(join(process.env.EVAL_ROOT ?? process.cwd(), "src/clamp.ts"))) as {
  clamp: (n: number, min: number, max: number) => number;
};

test("limits to the range, endpoints included", () => {
  assert.equal(clamp(5, 0, 10), 5);
  assert.equal(clamp(-3, 0, 10), 0);
  assert.equal(clamp(42, 0, 10), 10);
  assert.equal(clamp(0, 0, 10), 0);
  assert.equal(clamp(10, 0, 10), 10);
  assert.equal(clamp(7, 3, 3), 3);
});

test("throws RangeError for min > max and for NaN bounds", () => {
  assert.throws(() => clamp(5, 10, 0), RangeError);
  assert.throws(() => clamp(5, Number.NaN, 10), RangeError);
  assert.throws(() => clamp(5, 0, Number.NaN), RangeError);
});

test("handles infinities", () => {
  assert.equal(clamp(Infinity, 0, 10), 10);
  assert.equal(clamp(5, -Infinity, Infinity), 5);
});
