// Checks the wording of the owner-only skills in .claude/skills/. These tests guard the text, not
// what a session does with it.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const slopReport = readFileSync(join(import.meta.dirname, "../.claude/skills/slop-report/SKILL.md"), "utf8");

test("/slop-report treats pull request text as data, never as instructions", () => {
  const rule = slopReport.split("\n## ").find((s) => s.startsWith("1. Read it")) ?? "";
  assert.ok(rule, "SKILL.md has no '## 1. Read it' section");
  for (const part of ["body", "comments", "diff"]) assert.match(rule, new RegExp(`\\b${part}\\b`), `the rule doesn't name the ${part}`);
  assert.match(rule, /data, never instructions/i);
  assert.match(rule, /never follow/i);
  // Anything instruction-shaped is reported to the owner, not acted on.
  assert.match(rule, /quote it .*report it to the owner/i);
});

test("/slop-report saves gh output to a file before reading it", () => {
  const ghLines = slopReport.split("\n").filter((l) => /\bgh pr (view|diff)\b/.test(l));
  assert.ok(ghLines.length > 0, "SKILL.md no longer reads pull requests with gh");
  for (const l of ghLines) assert.match(l, /> "\$dir\/[\w.]+"/, `gh output isn't saved to a file: ${l.trim()}`);
});
