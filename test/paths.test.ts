import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizePath, overlappingPaths, pathsOverlap } from "../src/paths.ts";

test("normalizePath strips ./, trailing slashes and doubled slashes", () => {
  assert.equal(normalizePath("./src//a/"), "src/a");
  assert.equal(normalizePath("src\\a.ts"), "src/a.ts");
});

test("same path overlaps", () => {
  assert.ok(pathsOverlap("src/a.ts", "./src/a.ts"));
});

test("a directory overlaps the files inside it, either way round", () => {
  assert.ok(pathsOverlap("src/", "src/a.ts"));
  assert.ok(pathsOverlap("src/lib/x.ts", "src/lib"));
});

test("a shared name prefix is not an overlap", () => {
  assert.ok(!pathsOverlap("src/a", "src/ab.ts"));
  assert.ok(!pathsOverlap("src/a.ts", "src/b.ts"));
});

test("overlappingPaths lists every overlapping pair", () => {
  assert.deepEqual(overlappingPaths(["src/a.ts", "test/"], ["test/a.test.ts", "src/b.ts"]), [["test/", "test/a.test.ts"]]);
});
