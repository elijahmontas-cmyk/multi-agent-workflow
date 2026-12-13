// Reads the run tracking files the dashboard shows (dashboard/CONTRACT.md). Read-only: nothing here writes.

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, join, resolve, sep } from "node:path";

export interface RunRecord {
  run_id: string;
  project: string;
  goal: string;
  source: string;
  started_at: string;
  ended_at: string;
}

export interface LogEvent {
  ts: string;
  event: string;
  agent_id: string;
  agent_type: string;
  task_id: string;
  tool_name: string;
  detail: string;
  project: string;
  source: string;
}

export interface TaskEntry {
  task_id: string;
  title: string;
  status: string;
  attempts: number;
  agent_id: string;
  branch: string;
  worktree_path: string;
  owned_files: string[];
  depends_on: string[];
  last_review: string;
}

export interface ReviewSummary {
  result: string;
  attempt: number | null;
  findings: number;
}

export interface EvalResult {
  cost_usd: number | null;
  turns: number | null;
  pass: boolean | null;
  grade: string;
}

/** Where a run was found: it decides which files exist for it. */
export type RunWhere = "interactive-current" | "interactive-earlier" | "eval-live" | "eval-saved";

export interface RunData {
  run: RunRecord;
  where: RunWhere;
  tasks: TaskEntry[];
  reviews: Record<string, ReviewSummary>;
  events: LogEvent[];
  result: EvalResult | null;
}

export interface Locations {
  /** The checkout: orchestration/ (interactive and audit runs) and evals/ (finished eval runs). */
  repo: string;
  /** The eval runner's folder, whose team-copy/orchestration/ holds the eval run in progress. */
  evalRuns: string;
}

/** The same default as evals/run.sh: $EVAL_RUNS_DIR, or eval-runs next to the repo. */
export function defaultLocations(repo: string, env: NodeJS.ProcessEnv = process.env): Locations {
  const root = resolve(repo);
  return { repo: root, evalRuns: env.EVAL_RUNS_DIR ? resolve(env.EVAL_RUNS_DIR) : join(dirname(root), "eval-runs") };
}

const str = (v: unknown): string => (typeof v === "string" ? v : "");
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const strList = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function readJson(file: string): unknown {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return undefined;
  }
}

function readJsonl(file: string): Record<string, unknown>[] {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    return [];
  }
  const out: Record<string, unknown>[] = [];
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    try {
      const v: unknown = JSON.parse(line);
      if (isObject(v)) out.push(v);
    } catch {
      // A line cut off mid-write, or not JSON: skip it.
    }
  }
  return out;
}

function listDirs(dir: string): string[] {
  try {
    return readdirSync(dir).filter((n) => {
      try {
        return statSync(join(dir, n)).isDirectory();
      } catch {
        return false;
      }
    });
  } catch {
    return [];
  }
}

export function toRunRecord(v: unknown): RunRecord | null {
  if (!isObject(v) || !/^[\w.-]+$/.test(str(v.run_id))) return null;
  return {
    run_id: str(v.run_id),
    project: str(v.project),
    goal: str(v.goal),
    source: str(v.source),
    started_at: str(v.started_at),
    ended_at: str(v.ended_at),
  };
}

export function toEvent(v: Record<string, unknown>): LogEvent {
  return {
    ts: str(v.ts),
    event: str(v.event),
    agent_id: str(v.agent_id),
    agent_type: str(v.agent_type),
    task_id: str(v.task_id),
    tool_name: str(v.tool_name),
    detail: str(v.detail),
    project: str(v.project),
    source: str(v.source),
  };
}

function toTask(v: unknown): TaskEntry | null {
  if (!isObject(v) || !str(v.task_id)) return null;
  return {
    task_id: str(v.task_id),
    title: str(v.title),
    status: str(v.status),
    attempts: num(v.attempts) ?? 0,
    agent_id: str(v.agent_id),
    branch: str(v.branch),
    worktree_path: str(v.worktree_path),
    owned_files: strList(v.owned_files),
    depends_on: strList(v.depends_on),
    last_review: str(v.last_review),
  };
}

function readEvents(file: string): LogEvent[] {
  return readJsonl(file)
    .map(toEvent)
    .sort((a, b) => (a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : 0));
}

/**
 * The review file named by a task's last_review ("orchestration/reviews/T1.json"), resolved inside
 * the folder that holds task-graph.json. A path that would leave that folder is not read.
 */
function readReview(folder: string, lastReview: string): ReviewSummary | null {
  if (!lastReview) return null;
  const rel = lastReview.replace(/^orchestration\//, "");
  const file = resolve(folder, rel);
  if (!file.startsWith(resolve(folder) + sep)) return null;
  const v = readJson(file);
  if (!isObject(v)) return null;
  return { result: str(v.result), attempt: num(v.attempt), findings: Array.isArray(v.findings) ? v.findings.length : 0 };
}

/** A folder laid out like orchestration/: run.json, task-graph.json, reviews/, logs/<run_id>.jsonl. */
function readRunFolder(folder: string, where: RunWhere): RunData | null {
  const run = toRunRecord(readJson(join(folder, "run.json")));
  if (!run) return null;
  const graph = readJson(join(folder, "task-graph.json"));
  const tasks = isObject(graph) && Array.isArray(graph.tasks) ? graph.tasks.map(toTask).filter((t): t is TaskEntry => t !== null) : [];
  const reviews: Record<string, ReviewSummary> = {};
  for (const t of tasks) {
    const r = readReview(folder, t.last_review);
    if (r) reviews[t.task_id] = r;
  }
  return { run, where, tasks, reviews, events: readEvents(join(folder, "logs", `${run.run_id}.jsonl`)), result: null };
}

/** An earlier interactive run: only its log is left, so the record comes from the log lines. */
function readEarlierRun(file: string): RunData | null {
  const runId = basename(file, ".jsonl");
  const events = readEvents(file);
  if (events.length === 0) return null;
  const first = (pick: (e: LogEvent) => string) => events.map(pick).find((s) => s !== "") ?? "";
  const run: RunRecord = {
    run_id: runId,
    project: first((e) => e.project),
    goal: "",
    source: first((e) => e.source) || "interactive",
    started_at: events[0].ts,
    // Only one run is open per checkout, so a run whose record was replaced has ended.
    ended_at: events[events.length - 1].ts,
  };
  return { run, where: "interactive-earlier", tasks: [], reviews: {}, events, result: null };
}

function readResults(file: string): Map<string, EvalResult> {
  const out = new Map<string, EvalResult>();
  for (const v of readJsonl(file)) {
    const id = str(v.run_id);
    if (!id) continue;
    out.set(id, { cost_usd: num(v.cost_usd), turns: num(v.turns), pass: typeof v.pass === "boolean" ? v.pass : null, grade: str(v.grade) });
  }
  return out;
}

/** Every run the tracking files describe, newest first. */
export function loadRuns(loc: Locations): RunData[] {
  const byId = new Map<string, RunData>();
  const add = (r: RunData | null, replace: boolean) => {
    if (r && (replace || !byId.has(r.run.run_id))) byId.set(r.run.run_id, r);
  };

  // Finished eval runs win over the same run still in the team copy (run.sh moves it when done).
  const results = readResults(join(loc.repo, "evals", "results.jsonl"));
  const saved = join(loc.repo, "evals", "runs");
  for (const name of listDirs(saved).sort()) add(readRunFolder(join(saved, name), "eval-saved"), true);
  add(readRunFolder(join(loc.evalRuns, "team-copy", "orchestration"), "eval-live"), false);

  const orch = join(loc.repo, "orchestration");
  const current = readRunFolder(orch, "interactive-current");
  add(current, false);
  const logs = join(orch, "logs");
  if (existsSync(logs)) {
    for (const name of readdirSync(logs).sort()) {
      if (!name.endsWith(".jsonl") || name === "no-run.jsonl") continue;
      if (current && name === `${current.run.run_id}.jsonl`) continue;
      add(readEarlierRun(join(logs, name)), false);
    }
  }

  const runs = [...byId.values()];
  for (const r of runs) r.result = results.get(r.run.run_id) ?? null;
  return runs.sort((a, b) => (a.run.started_at < b.run.started_at ? 1 : a.run.started_at > b.run.started_at ? -1 : 0));
}
