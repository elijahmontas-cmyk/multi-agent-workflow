// Dependency graph checks shared by the spec and task-graph checkers.

import { overlappingPaths } from "./paths.ts";

export interface TaskNode {
  id: string;
  dependsOn: readonly string[];
  ownedFiles: readonly string[];
}

/** Dependencies that name no known task: [taskId, missingId]. */
export function unknownDependencies(tasks: readonly TaskNode[]): [string, string][] {
  const ids = new Set(tasks.map((t) => t.id));
  const out: [string, string][] = [];
  for (const t of tasks) {
    for (const d of t.dependsOn) {
      if (!ids.has(d)) out.push([t.id, d]);
    }
  }
  return out;
}

/** Dependency cycles found by a depth-first walk, each as ids that start and end on the same id. */
export function findCycles(tasks: readonly TaskNode[]): string[][] {
  const deps = new Map(tasks.map((t) => [t.id, t.dependsOn]));
  const state = new Map<string, "visiting" | "done">();
  const cycles: string[][] = [];
  const stack: string[] = [];

  const visit = (id: string): void => {
    state.set(id, "visiting");
    stack.push(id);
    for (const d of deps.get(id) ?? []) {
      if (!deps.has(d)) continue;
      const s = state.get(d);
      if (s === "visiting") {
        cycles.push([...stack.slice(stack.indexOf(d)), d]);
      } else if (s === undefined) {
        visit(d);
      }
    }
    stack.pop();
    state.set(id, "done");
  };

  for (const t of tasks) {
    if (!state.has(t.id)) visit(t.id);
  }
  return cycles;
}

/** True when `from` depends on `to`, directly or through other tasks. */
export function dependsOnTransitively(tasks: readonly TaskNode[], from: string, to: string): boolean {
  const deps = new Map(tasks.map((t) => [t.id, t.dependsOn]));
  const seen = new Set<string>();
  const queue = [...(deps.get(from) ?? [])];
  while (queue.length > 0) {
    const id = queue.shift() as string;
    if (id === to) return true;
    if (seen.has(id)) continue;
    seen.add(id);
    queue.push(...(deps.get(id) ?? []));
  }
  return false;
}

export interface UnorderedOverlap {
  a: string;
  b: string;
  paths: [string, string][];
}

/**
 * Pairs of tasks whose owned_files overlap while neither depends on the other.
 * Such tasks could be dispatched in parallel and edit the same file.
 */
export function unorderedOverlaps(tasks: readonly TaskNode[]): UnorderedOverlap[] {
  const out: UnorderedOverlap[] = [];
  for (let i = 0; i < tasks.length; i++) {
    for (let j = i + 1; j < tasks.length; j++) {
      const a = tasks[i];
      const b = tasks[j];
      const paths = overlappingPaths(a.ownedFiles, b.ownedFiles);
      if (paths.length === 0) continue;
      if (dependsOnTransitively(tasks, a.id, b.id) || dependsOnTransitively(tasks, b.id, a.id)) continue;
      out.push({ a: a.id, b: b.id, paths });
    }
  }
  return out;
}

/** Checks shared by spec.md and task-graph.json, as plain messages keyed by task id. */
export function graphProblems(tasks: readonly TaskNode[]): { where: string; message: string }[] {
  const out: { where: string; message: string }[] = [];
  const seen = new Set<string>();
  for (const t of tasks) {
    if (seen.has(t.id)) out.push({ where: t.id, message: "task id appears more than once" });
    seen.add(t.id);
    if (t.ownedFiles.length === 0) out.push({ where: t.id, message: "owned_files is empty" });
  }
  for (const [id, missing] of unknownDependencies(tasks)) {
    out.push({ where: id, message: `depends_on names unknown task ${missing}` });
  }
  for (const cycle of findCycles(tasks)) {
    out.push({ where: cycle[0], message: `dependency cycle: ${cycle.join(" -> ")}` });
  }
  for (const o of unorderedOverlaps(tasks)) {
    const files = o.paths.map(([x, y]) => (x === y ? x : `${x} / ${y}`)).join(", ");
    out.push({
      where: `${o.a}, ${o.b}`,
      message: `owned_files overlap (${files}) but neither task depends on the other`,
    });
  }
  return out;
}
