import { test } from "node:test";
import assert from "node:assert/strict";
import * as api from "../src/index.ts";

test("index exports the checkers", () => {
  for (const name of ["checkWorkflow", "checkSpec", "parseSpec", "checkTaskGraph", "checkReview", "pathsOverlap"]) {
    assert.equal(typeof (api as Record<string, unknown>)[name], "function", name);
  }
});
