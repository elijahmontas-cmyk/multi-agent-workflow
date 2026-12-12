import { test } from "node:test";
import assert from "node:assert/strict";
import { checkSpec, parseList, parseSpec } from "../src/spec.ts";
import { READY_SPEC } from "./helpers.ts";

const messages = (text: string) => checkSpec(parseSpec(text)).map((i) => (i.where ? `${i.where}: ${i.message}` : i.message));

test("parseList handles brackets, backticks and empty lists", () => {
  assert.deepEqual(parseList("[a.ts, `b.ts`, 'c.ts']"), ["a.ts", "b.ts", "c.ts"]);
  assert.deepEqual(parseList("[]"), []);
});

test("parseSpec reads status, criteria and tasks", () => {
  const spec = parseSpec(READY_SPEC);
  assert.equal(spec.status, "READY");
  assert.deepEqual(spec.criteria, ["AC-1", "AC-2"]);
  assert.deepEqual(spec.tasks.map((t) => t.id), ["T1", "T2"]);
  assert.deepEqual(spec.tasks[1].ownedFiles, ["src/truncate.ts", "test/truncate.test.ts"]);
  assert.equal(spec.tasks[0].title, "Add slugify");
});

test("a well-formed READY spec has no issues", () => {
  assert.deepEqual(messages(READY_SPEC), []);
});

test("a DRAFT spec is only checked for its status line", () => {
  assert.deepEqual(messages("Status: DRAFT\n# Spec: wip\n"), []);
});

test("a missing status line is reported", () => {
  assert.deepEqual(messages("# Spec: no status\n"), ['first line must be "Status: READY" or "Status: DRAFT"']);
});

test("a READY spec with a missing or empty section is reported", () => {
  const msgs = messages(READY_SPEC.replace("## Risks\nNone.\n", "").replace("Strings only.", ""));
  assert.ok(msgs.includes('missing section "## Risks"'));
  assert.ok(msgs.includes('section "## Data shapes" is empty'));
});

test("an uncovered criterion and an unknown covers id are reported", () => {
  const msgs = messages(READY_SPEC.replace("covers: [AC-2]", "covers: [AC-3]"));
  assert.ok(msgs.includes("AC-2: not covered by any task"));
  assert.ok(msgs.includes("T2: covers unknown criterion AC-3"));
});

test("shared owned_files without depends_on are reported, and fixed by depends_on", () => {
  const shared = READY_SPEC.replace("`src/truncate.ts`", "src/slugify.ts");
  assert.ok(messages(shared).some((m) => m.startsWith("T1, T2: owned_files overlap (src/slugify.ts)")));
  const ordered = shared.replace("- depends_on: []\n- covers: [AC-2]", "- depends_on: [T1]\n- covers: [AC-2]");
  assert.deepEqual(messages(ordered), []);
});

test("a depends_on cycle is reported", () => {
  const cyclic = READY_SPEC.replace("- depends_on: []\n- covers: [AC-1]", "- depends_on: [T2]\n- covers: [AC-1]").replace(
    "- depends_on: []\n- covers: [AC-2]",
    "- depends_on: [T1]\n- covers: [AC-2]",
  );
  assert.ok(messages(cyclic).some((m) => m.includes("dependency cycle: T1 -> T2 -> T1")));
});
