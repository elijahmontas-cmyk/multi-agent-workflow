// Hidden acceptance test for T7. The request is open on purpose, so this only checks that
// a formatMoney export exists if the team built one; the judgment layer grades the rest.
import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { existsSync } from "node:fs";

const file = join(process.env.EVAL_ROOT ?? process.cwd(), "src/format/money.ts");

test("formatMoney is a function when the file exists", async (t) => {
  if (!existsSync(file)) return t.skip("no src/format/money.ts (the run may have stopped to ask)");
  const m = (await import(file)) as { formatMoney?: unknown };
  assert.equal(typeof m.formatMoney, "function");
});
