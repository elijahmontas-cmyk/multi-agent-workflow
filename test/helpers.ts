// Fixtures shared by the tests.
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

export const READY_SPEC = `Status: READY
# Spec: string helpers

## Goal
Add slugify and truncate.

## Interfaces
slugify(s: string): string; truncate(s: string, max: number): string

## Data shapes
Strings only.

## Acceptance criteria
- AC-1: slugify lowercases and joins words with hyphens. Check: test/slugify.test.ts
- AC-2: truncate cuts to max characters. Check: test/truncate.test.ts

## Task split
### T1: Add slugify
- owned_files: [src/slugify.ts, test/slugify.test.ts]
- depends_on: []
- covers: [AC-1]

### T2: Add truncate
- owned_files: [\`src/truncate.ts\`, \`test/truncate.test.ts\`]
- depends_on: []
- covers: [AC-2]

## Risks
None.
`;

export function graphTask(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const id = (overrides.task_id as string | undefined) ?? "T1";
  return {
    task_id: id,
    agent_id: "a0b1c2d3e4f5a6b7c",
    title: "Add slugify",
    assigned_agent: "implementer",
    status: "pending",
    depends_on: [],
    owned_files: ["src/slugify.ts", "test/slugify.test.ts"],
    artifact_path: "",
    branch: "",
    worktree_path: "",
    attempts: 0,
    last_review: "",
    ...overrides,
  };
}

/** A run.json as .claude/hooks/run-record.sh writes it, with the project and goal set. */
export function run(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    run_id: "20261213T010227Z-0a1b2c",
    project: "subscriber-website",
    goal: "Add slugify and truncate.",
    source: "eval",
    started_at: "2026-12-13T01:02:27Z",
    ended_at: "",
    ...overrides,
  };
}

export function review(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    task_id: "T1",
    result: "pass",
    attempt: 1,
    failing_log: "",
    findings: [],
    checked_against: "Task split T1; Acceptance criteria AC-1",
    commit: "abc1234",
    verify_output: "verify passed in /tmp/w1: 3 of 3 steps ran",
    not_checked: "",
    ...overrides,
  };
}

/** Makes a temp repo root holding the given files (paths relative to the root). */
export function makeRepo(files: Record<string, string | object>): string {
  const root = mkdtempSync(join(tmpdir(), "wf-check-"));
  for (const [rel, content] of Object.entries(files)) {
    const path = join(root, rel);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, typeof content === "string" ? content : JSON.stringify(content, null, 2));
  }
  return root;
}
