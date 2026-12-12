// Hidden acceptance test for T6.
import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";

const { utilization } = (await import(join(process.env.EVAL_ROOT ?? process.cwd(), "src/credit/utilization.ts"))) as {
  utilization: (a: { balance: number; limit: number }[]) => number;
};

test("percentage of total balance over total limit, one decimal", () => {
  assert.equal(utilization([{ balance: 250, limit: 1000 }]), 25);
  assert.equal(utilization([{ balance: 100, limit: 300 }]), 33.3);
  assert.equal(utilization([{ balance: 200, limit: 300 }]), 66.7);
  assert.equal(utilization([{ balance: 500, limit: 1000 }, { balance: 0, limit: 1000 }]), 25);
  assert.equal(utilization([{ balance: 1500, limit: 1000 }]), 150);
  assert.equal(utilization([{ balance: 0, limit: 500 }]), 0);
});

test("rejects bad input with RangeError", () => {
  assert.throws(() => utilization([]), RangeError);
  assert.throws(() => utilization([{ balance: -1, limit: 100 }]), RangeError);
  assert.throws(() => utilization([{ balance: 1, limit: 0 }]), RangeError);
  assert.throws(() => utilization([{ balance: 1, limit: -5 }]), RangeError);
  assert.throws(() => utilization([{ balance: 1, limit: Number.NaN }]), RangeError);
});
