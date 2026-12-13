// Checks every orchestration artifact in a repo together: run.json, spec.md, task-graph.json,
// reviews/*.json and the handoffs they point to.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Issue } from "./issues.ts";
import { checkReview, type Review } from "./review.ts";
import { checkRun } from "./run.ts";
import { checkSpec, parseSpec, type ParsedSpec } from "./spec.ts";
import { checkGraphAgainstSpec, checkTaskGraph, MAX_ATTEMPTS, type GraphTask } from "./taskGraph.ts";

export const ORCHESTRATION_DIR = "orchestration";

/** The team limit in orchestrator.md: at most 2 implementers at a time. */
export const MAX_IMPLEMENTERS = 2;

export interface WorkflowReport {
  issues: Issue[];
  specStatus: ParsedSpec["status"] | "missing";
  taskCount: number;
  reviewCount: number;
}

function readJson(path: string, file: string, issues: Issue[]): unknown {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch (err) {
    issues.push({ file, message: `not valid JSON: ${(err as Error).message}` });
    return undefined;
  }
}

/**
 * Checks the orchestration artifacts under `root` (the repo's main checkout). With `final`,
 * run.json must exist and name its project and goal (the end-of-run gate, src/final.ts).
 */
export function checkWorkflow(root: string, final = false): WorkflowReport {
  const issues: Issue[] = [];
  const rel = (name: string): string => `${ORCHESTRATION_DIR}/${name}`;
  const abs = (relPath: string): string => join(root, relPath);

  // run.json: written at run start by .claude/hooks/run-record.sh (gitignored, so absent in a
  // plain checkout).
  const runFile = rel("run.json");
  if (existsSync(abs(runFile))) {
    const data = readJson(abs(runFile), runFile, issues);
    if (data !== undefined) issues.push(...checkRun(data, runFile, final));
  } else if (final) {
    issues.push({ file: runFile, message: "missing: every run is recorded in run.json (.claude/hooks/run-record.sh)" });
  }

  // spec.md
  const specFile = rel("spec.md");
  let spec: ParsedSpec | null = null;
  if (existsSync(abs(specFile))) {
    spec = parseSpec(readFileSync(abs(specFile), "utf8"));
    issues.push(...checkSpec(spec, specFile));
  }

  // task-graph.json
  const graphFile = rel("task-graph.json");
  let tasks: GraphTask[] = [];
  if (!existsSync(abs(graphFile))) {
    issues.push({ file: graphFile, message: "missing" });
  } else {
    const data = readJson(abs(graphFile), graphFile, issues);
    if (data !== undefined) {
      const res = checkTaskGraph(data, graphFile);
      issues.push(...res.issues);
      tasks = res.tasks;
    }
  }

  // Contract first: nothing leaves pending until spec.md is READY.
  const started = tasks.filter((t) => t.status !== "pending");
  if (started.length > 0 && spec?.status !== "READY") {
    const ids = started.map((t) => t.task_id).join(", ");
    issues.push({
      file: specFile,
      message: `tasks ${ids} have started but spec.md is ${spec ? "not READY" : "missing"} (contract first)`,
    });
  }
  if (spec?.status === "READY") issues.push(...checkGraphAgainstSpec(tasks, spec.tasks, graphFile));

  // At most MAX_IMPLEMENTERS implementers at a time (orchestrator.md).
  const running = tasks.filter((t) => t.status === "in_progress");
  if (running.length > MAX_IMPLEMENTERS) {
    const ids = running.map((t) => t.task_id).join(", ");
    issues.push({
      file: graphFile,
      message: `${running.length} tasks are in_progress (${ids}); at most ${MAX_IMPLEMENTERS} implementers run at a time`,
    });
  }

  // reviews/*.json
  const reviews = new Map<string, Review>();
  const reviewDir = abs(rel("reviews"));
  let reviewCount = 0;
  if (existsSync(reviewDir)) {
    for (const name of readdirSync(reviewDir).sort()) {
      if (!name.endsWith(".json")) continue;
      reviewCount++;
      const file = rel(`reviews/${name}`);
      const data = readJson(join(reviewDir, name), file, issues);
      if (data === undefined) continue;
      const taskId = name.slice(0, -".json".length);
      const res = checkReview(data, file, taskId);
      issues.push(...res.issues);
      if (res.review) reviews.set(taskId, res.review);
      if (tasks.length > 0 && !tasks.some((t) => t.task_id === taskId)) {
        issues.push({ file, message: `no task ${taskId} in task-graph.json` });
      }
    }
  }

  // Each task's files and verdict agree with its status.
  for (const t of tasks) {
    const id = t.task_id;
    if ((t.status === "review" || t.status === "completed") && t.artifact_path && !existsSync(abs(t.artifact_path))) {
      issues.push({ file: graphFile, where: id, message: `artifact_path ${t.artifact_path} does not exist` });
    }
    if (t.last_review && !existsSync(abs(t.last_review))) {
      issues.push({ file: graphFile, where: id, message: `last_review ${t.last_review} does not exist` });
    }
    const review = reviews.get(id);
    if (t.status === "completed") {
      if (!review) issues.push({ file: graphFile, where: id, message: "completed without a valid review file" });
      else if (review.result !== "pass") issues.push({ file: graphFile, where: id, message: "completed but its review is fail" });
      else if (review.attempt !== t.attempts) {
        issues.push({ file: graphFile, where: id, message: `review is for attempt ${review.attempt}, task is on ${t.attempts}` });
      }
    }
    if (t.status === "blocked") {
      if (!review || review.result !== "fail" || review.attempt !== MAX_ATTEMPTS) {
        issues.push({ file: graphFile, where: id, message: `blocked needs a fail review for attempt ${MAX_ATTEMPTS}` });
      }
    }
  }

  return {
    issues,
    specStatus: spec ? spec.status : "missing",
    taskCount: tasks.length,
    reviewCount,
  };
}
