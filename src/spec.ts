// Parses and checks .claude/orchestration/spec.md against the format in architect.md.

import { graphProblems } from "./deps.ts";
import type { Issue } from "./issues.ts";

export const REQUIRED_SECTIONS = [
  "Goal",
  "Interfaces",
  "Data shapes",
  "Acceptance criteria",
  "Task split",
  "Risks",
] as const;

export interface SpecTask {
  id: string;
  title: string;
  ownedFiles: string[];
  dependsOn: string[];
  covers: string[];
}

export interface ParsedSpec {
  status: "READY" | "DRAFT" | null;
  /** Body text of each `## ` section, keyed by heading. */
  sections: Map<string, string>;
  criteria: string[];
  tasks: SpecTask[];
}

/** Parses "[a, `b`, c]" (or "a, b") into ["a", "b", "c"]. */
export function parseList(raw: string): string[] {
  const inner = raw.trim().replace(/^\[/, "").replace(/\]$/, "");
  return inner
    .split(",")
    .map((s) => s.trim().replace(/^[`'"]+|[`'"]+$/g, ""))
    .filter((s) => s.length > 0);
}

export function parseSpec(text: string): ParsedSpec {
  const lines = text.split(/\r?\n/);
  const first = lines[0]?.trim() ?? "";
  const statusMatch = /^Status:\s*(READY|DRAFT)\s*$/.exec(first);
  const status = statusMatch ? (statusMatch[1] as "READY" | "DRAFT") : null;

  const sections = new Map<string, string>();
  let current: string | null = null;
  let body: string[] = [];
  const flush = (): void => {
    if (current !== null) sections.set(current, body.join("\n").trim());
  };
  for (const line of lines) {
    const h = /^##\s+(.+?)\s*$/.exec(line);
    if (h && !line.startsWith("###")) {
      flush();
      current = h[1];
      body = [];
    } else if (current !== null) {
      body.push(line);
    }
  }
  flush();

  const criteria: string[] = [];
  for (const line of (sections.get("Acceptance criteria") ?? "").split("\n")) {
    const m = /^\s*[-*]\s+\**(AC-\d+)\**\s*:/.exec(line);
    if (m) criteria.push(m[1]);
  }

  const tasks: SpecTask[] = [];
  let task: SpecTask | null = null;
  for (const line of (sections.get("Task split") ?? "").split("\n")) {
    const h = /^###\s+(T\d+)\s*:?\s*(.*?)\s*$/.exec(line);
    if (h) {
      task = { id: h[1], title: h[2], ownedFiles: [], dependsOn: [], covers: [] };
      tasks.push(task);
      continue;
    }
    if (!task) continue;
    const f = /^\s*[-*]\s+(owned_files|depends_on|covers)\s*:\s*(.*)$/.exec(line);
    if (!f) continue;
    const values = parseList(f[2]);
    if (f[1] === "owned_files") task.ownedFiles = values;
    else if (f[1] === "depends_on") task.dependsOn = values;
    else task.covers = values;
  }

  return { status, sections, criteria, tasks };
}

/** Checks a parsed spec. `file` is used in the issues it returns. */
export function checkSpec(spec: ParsedSpec, file = "spec.md"): Issue[] {
  const issues: Issue[] = [];
  const add = (message: string, where?: string): void => {
    issues.push(where ? { file, where, message } : { file, message });
  };

  if (spec.status === null) {
    add('first line must be "Status: READY" or "Status: DRAFT"');
  }
  // A draft is work in progress: only the status line is checked.
  if (spec.status !== "READY") return issues;

  for (const name of REQUIRED_SECTIONS) {
    const body = spec.sections.get(name);
    if (body === undefined) add(`missing section "## ${name}"`);
    else if (body.length === 0) add(`section "## ${name}" is empty`);
  }

  if (spec.sections.has("Acceptance criteria") && spec.criteria.length === 0) {
    add("no acceptance criteria found (expected lines like \"- AC-1: ...\")");
  }
  if (spec.sections.has("Task split") && spec.tasks.length === 0) {
    add('no tasks found (expected headings like "### T1: <title>")');
  }

  const known = new Set(spec.criteria);
  const covered = new Set<string>();
  for (const t of spec.tasks) {
    if (t.covers.length === 0) add("covers is empty", t.id);
    for (const c of t.covers) {
      if (!known.has(c)) add(`covers unknown criterion ${c}`, t.id);
      covered.add(c);
    }
  }
  for (const c of spec.criteria) {
    if (!covered.has(c)) add("not covered by any task", c);
  }

  for (const p of graphProblems(spec.tasks)) add(p.message, p.where);
  return issues;
}
