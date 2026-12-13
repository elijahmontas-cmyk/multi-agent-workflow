import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { checkReview } from "../src/review.ts";
import { review } from "./helpers.ts";

const orchestrator = readFileSync(join(import.meta.dirname, "../.claude/agents/orchestrator.md"), "utf8");
const retryFilter = orchestrator.split("\n").find((l) => l.includes("before a retry, drop any finding")) ?? "";

// One finding per basis that src/review.ts accepts, with the words the orchestrator's filter uses for it.
const bases: [string, string][] = [
  ["AC id", "AC-1: returns 11 for clamp(12, 0, 10)."],
  ["QB id", "QB-C3: the NaN test was removed in this attempt."],
  ["owned_files", "owned_files: src/index.ts changed but is not owned."],
  ["verify", "verify failed at test."],
];

test("the orchestrator's retry filter keeps every finding a review may hold", () => {
  assert.ok(retryFilter, "orchestrator.md has no retry filter line");
  for (const [words, issue] of bases) {
    const data = review({ result: "fail", failing_log: "x", findings: [{ file: "src/a.ts", line: 1, issue }] });
    assert.deepEqual(checkReview(data, "reviews/T1.json", "T1").issues, [], `review.ts rejects "${issue}"`);
    assert.ok(retryFilter.includes(words), `the retry filter would drop a finding like "${issue}": it doesn't name ${words}`);
  }
});
