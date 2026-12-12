import { test } from "node:test";
import assert from "node:assert/strict";
import { checkReview } from "../src/review.ts";
import { review } from "./helpers.ts";

const messages = (data: unknown, id?: string) => checkReview(data, "reviews/T1.json", id).issues.map((i) => (i.where ? `${i.where}: ${i.message}` : i.message));

test("a valid pass review has no issues and is returned", () => {
  const res = checkReview(review(), "reviews/T1.json", "T1");
  assert.deepEqual(res.issues, []);
  assert.equal(res.review?.result, "pass");
});

test("a valid fail review has no issues", () => {
  const data = review({ result: "fail", failing_log: "verify failed at test", findings: [{ file: "src/a.ts", line: 3, issue: "Off by one." }] });
  assert.deepEqual(messages(data, "T1"), []);
});

test("missing and extra keys are reported", () => {
  const data: Record<string, unknown> = { ...review(), notes: "x" };
  delete data.checked_against;
  const msgs = messages(data);
  assert.ok(msgs.includes('missing key "checked_against"'));
  assert.ok(msgs.includes('unexpected key "notes"'));
});

test("bad values are reported", () => {
  const msgs = messages(review({ result: "ok", attempt: 0, findings: [{ file: "a", line: -1, issue: "" }] }));
  assert.ok(msgs.includes('result must be "pass" or "fail"'));
  assert.ok(msgs.includes("attempt must be a whole number, 1 or more"));
  assert.ok(msgs.includes("findings[0]: line must be a whole number, 0 or more"));
  assert.ok(msgs.includes("findings[0]: issue must be a non-empty string"));
});

test("failing_log must be empty on pass and filled on fail", () => {
  assert.ok(messages(review({ failing_log: "x" })).includes('failing_log must be "" on pass'));
  assert.ok(messages(review({ result: "fail" })).includes("failing_log is empty on fail"));
});

test("task_id must match the file name", () => {
  assert.ok(messages(review(), "T2").includes("task_id is T1 but the file is named for T2"));
});

test("a non-object is rejected", () => {
  assert.deepEqual(messages([]), ["review must be a JSON object"]);
});
