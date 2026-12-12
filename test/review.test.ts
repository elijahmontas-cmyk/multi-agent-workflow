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
  const data = review({ result: "fail", failing_log: "verify failed at test", findings: [{ file: "src/a.ts", line: 3, issue: "AC-1: off by one." }] });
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

test("a pass needs the reviewed commit and verify.sh's pass line", () => {
  const msgs = messages(review({ commit: "HEAD", verify_output: "looks fine" }));
  assert.ok(msgs.includes("commit must be the reviewed commit hash (7 to 40 hex characters)"));
  assert.ok(msgs.includes('verify_output must be the "verify passed in ..." line on pass'));
});

test("a pass with skipped verify steps is rejected", () => {
  const out = "verify passed in /tmp/w1: 2 of 3 steps ran; not configured: lint (set them in .claude/hooks/verify-commands.sh)";
  assert.ok(messages(review({ verify_output: out })).includes("pass with skipped verify steps: a review can't pass checks that didn't run"));
});

test("findings must cite a criterion, owned_files or verify, or say cannot verify", () => {
  const fail = (issue: string) => messages(review({ result: "fail", failing_log: "x", findings: [{ file: "a", line: 0, issue }] }));
  assert.ok(fail("Variable names are unclear.").some((m) => m.startsWith("findings[0]: issue must cite")));
  for (const ok of ["AC-3 is not met: no RangeError.", "src/b.ts is outside owned_files.", "verify failed at test.", "cannot verify: purity has no test.", "QB-C4: TODO left in src/a.ts."]) {
    assert.deepEqual(fail(ok), [], ok);
  }
});
