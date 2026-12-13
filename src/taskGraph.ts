// Checks orchestration/task-graph.json against its schema entry and the rules in orchestrator.md.

import { graphProblems } from "./deps.ts";
import type { Issue } from "./issues.ts";
import { normalizePath } from "./paths.ts";
import type { SpecTask } from "./spec.ts";

export const STATUSES = ["pending", "in_progress", "blocked", "review", "completed"] as const;
export type Status = (typeof STATUSES)[number];
export const MAX_ATTEMPTS = 3;

export interface GraphTask {
  task_id: string;
  /** The implementer working on the task, set by .claude/hooks/event-log.sh when it starts. */
  agent_id: string;
  title: string;
  assigned_agent: string;
  status: Status;
  depends_on: string[];
  owned_files: string[];
  artifact_path: string;
  branch: string;
  worktree_path: string;
  attempts: number;
  last_review: string;
}

const STRING_FIELDS = [
  "task_id",
  "agent_id",
  "title",
  "assigned_agent",
  "artifact_path",
  "branch",
  "worktree_path",
  "last_review",
] as const;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function isStringArray(v: unknown): v is string[] {
  return Array.isArray(v) && v.every((x) => typeof x === "string");
}

export interface GraphResult {
  issues: Issue[];
  /** Tasks whose fields all have the right types; later checks use only these. */
  tasks: GraphTask[];
}

/** Checks the parsed JSON of task-graph.json. */
export function checkTaskGraph(data: unknown, file = "task-graph.json"): GraphResult {
  const issues: Issue[] = [];
  const add = (message: string, where?: string): void => {
    issues.push(where ? { file, where, message } : { file, message });
  };

  if (!isRecord(data)) {
    add("top level must be an object with \"schema\" and \"tasks\"");
    return { issues, tasks: [] };
  }
  if (!isRecord(data.schema)) add('missing "schema" entry');
  if (!Array.isArray(data.tasks)) {
    add('"tasks" must be an array');
    return { issues, tasks: [] };
  }

  const tasks: GraphTask[] = [];
  data.tasks.forEach((raw: unknown, i: number) => {
    const label = isRecord(raw) && typeof raw.task_id === "string" && raw.task_id ? raw.task_id : `tasks[${i}]`;
    if (!isRecord(raw)) {
      add("task must be an object", label);
      return;
    }
    let ok = true;
    for (const f of STRING_FIELDS) {
      if (typeof raw[f] !== "string") {
        add(`${f} must be a string`, label);
        ok = false;
      }
    }
    for (const f of ["depends_on", "owned_files"] as const) {
      if (!isStringArray(raw[f])) {
        add(`${f} must be an array of strings`, label);
        ok = false;
      }
    }
    if (!STATUSES.includes(raw.status as Status)) {
      add(`status must be one of ${STATUSES.join(", ")}`, label);
      ok = false;
    }
    if (typeof raw.attempts !== "number" || !Number.isInteger(raw.attempts)) {
      add("attempts must be an integer", label);
      ok = false;
    }
    if (ok) tasks.push(raw as unknown as GraphTask);
  });

  for (const t of tasks) {
    const id = t.task_id;
    if (t.attempts < 0 || t.attempts > MAX_ATTEMPTS) {
      add(`attempts is ${t.attempts}; it must be 0 to ${MAX_ATTEMPTS}`, id);
    }
    if (t.status === "pending" && t.attempts >= MAX_ATTEMPTS) {
      add(`pending after ${t.attempts} attempts; it should be blocked`, id);
    }
    if (t.status === "blocked" && t.attempts !== MAX_ATTEMPTS) {
      add(`blocked with ${t.attempts} attempts; blocked means ${MAX_ATTEMPTS} failed attempts`, id);
    }
    if (t.status !== "pending" && t.status !== "blocked" && t.attempts < 1) {
      add(`status ${t.status} needs at least 1 attempt`, id);
    }
    if (t.status === "review" || t.status === "completed") {
      for (const f of ["agent_id", "branch", "worktree_path", "artifact_path"] as const) {
        if (t[f] === "") add(`status ${t.status} needs ${f}`, id);
      }
    }
    if (t.status === "completed" && t.last_review === "") {
      add("status completed needs last_review", id);
    }
  }

  const byId = new Map(tasks.map((t) => [t.task_id, t]));
  for (const t of tasks) {
    if (t.status === "pending" || t.status === "blocked") continue;
    for (const d of t.depends_on) {
      const dep = byId.get(d);
      if (dep && dep.status !== "completed") {
        add(`status ${t.status} but its dependency ${d} is ${dep.status}`, t.task_id);
      }
    }
  }

  const nodes = tasks.map((t) => ({ id: t.task_id, dependsOn: t.depends_on, ownedFiles: t.owned_files }));
  for (const p of graphProblems(nodes)) add(p.message, p.where);

  return { issues, tasks };
}

function sameFiles(a: readonly string[], b: readonly string[]): boolean {
  const x = [...new Set(a.map(normalizePath))].sort();
  const y = [...new Set(b.map(normalizePath))].sort();
  return x.length === y.length && x.every((v, i) => v === y[i]);
}

/** Checks that the task graph mirrors the spec's task split. */
export function checkGraphAgainstSpec(tasks: readonly GraphTask[], specTasks: readonly SpecTask[], file = "task-graph.json"): Issue[] {
  const issues: Issue[] = [];
  const spec = new Map(specTasks.map((t) => [t.id, t]));
  for (const t of tasks) {
    const s = spec.get(t.task_id);
    if (!s) {
      issues.push({ file, where: t.task_id, message: "task is not in spec.md's task split" });
      continue;
    }
    if (!sameFiles(t.owned_files, s.ownedFiles)) {
      issues.push({ file, where: t.task_id, message: "owned_files differ from spec.md" });
    }
    // The orchestrator may add dependencies to order overlapping tasks, so extra ones are fine.
    if (!s.dependsOn.every((d) => t.depends_on.includes(d))) {
      issues.push({ file, where: t.task_id, message: "depends_on is missing dependencies listed in spec.md" });
    }
  }
  return issues;
}
