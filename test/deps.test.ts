import { test } from "node:test";
import assert from "node:assert/strict";
import { dependsOnTransitively, findCycles, graphProblems, unknownDependencies, unorderedOverlaps } from "../src/deps.ts";

const t = (id: string, dependsOn: string[] = [], ownedFiles: string[] = [`${id}.ts`]) => ({ id, dependsOn, ownedFiles });

test("unknownDependencies finds ids that name no task", () => {
  assert.deepEqual(unknownDependencies([t("T1", ["T9"])]), [["T1", "T9"]]);
});

test("findCycles finds a cycle and ignores a chain", () => {
  assert.deepEqual(findCycles([t("T1", ["T2"]), t("T2", ["T3"]), t("T3")]), []);
  assert.deepEqual(findCycles([t("T1", ["T2"]), t("T2", ["T1"])]), [["T1", "T2", "T1"]]);
});

test("dependsOnTransitively follows chains", () => {
  const tasks = [t("T1"), t("T2", ["T1"]), t("T3", ["T2"])];
  assert.ok(dependsOnTransitively(tasks, "T3", "T1"));
  assert.ok(!dependsOnTransitively(tasks, "T1", "T3"));
});

test("overlapping tasks with no ordering are reported", () => {
  const tasks = [t("T1", [], ["src/a.ts"]), t("T2", [], ["src/"])];
  assert.deepEqual(unorderedOverlaps(tasks), [{ a: "T1", b: "T2", paths: [["src/a.ts", "src/"]] }]);
});

test("overlapping tasks ordered through a chain are fine", () => {
  const tasks = [t("T1", [], ["src/a.ts"]), t("T2", ["T1"], ["src/b.ts"]), t("T3", ["T2"], ["src/a.ts"])];
  assert.deepEqual(unorderedOverlaps(tasks), []);
});

test("graphProblems reports duplicate ids and empty owned_files", () => {
  const msgs = graphProblems([t("T1"), t("T1"), t("T2", [], [])]).map((p) => `${p.where}: ${p.message}`);
  assert.ok(msgs.includes("T1: task id appears more than once"));
  assert.ok(msgs.includes("T2: owned_files is empty"));
});
