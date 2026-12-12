// Acceptance test for the pluralize eval task. Written by a person, not by the team.
import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";

const { pluralize } = (await import(join(process.env.EVAL_ROOT ?? process.cwd(), "src/text/pluralize.ts"))) as {
  pluralize: (word: string, count: number) => string;
};

test("singular for 1 and -1", () => {
  assert.equal(pluralize("cat", 1), "cat");
  assert.equal(pluralize("cat", -1), "cat");
});

test("plural rules", () => {
  assert.equal(pluralize("cat", 2), "cats");
  assert.equal(pluralize("box", 0), "boxes");
  assert.equal(pluralize("church", 3), "churches");
  assert.equal(pluralize("city", 2), "cities");
  assert.equal(pluralize("day", 2), "days");
});

test("rejects counts that aren't finite integers", () => {
  assert.throws(() => pluralize("cat", 1.5), RangeError);
  assert.throws(() => pluralize("cat", Number.NaN), RangeError);
});
