// Checks orchestration/run.json, the record of the current run that .claude/hooks/run-record.sh
// writes at run start and the event log (.claude/hooks/event-log.sh) reads.

import type { Issue } from "./issues.ts";

/** A run belongs to one product area, or to the audit lane (/audit-team, /slop-report). */
export const PROJECTS = ["subscriber-website", "content-marketing", "audit"] as const;
export const SOURCES = ["interactive", "eval"] as const;

export interface Run {
  run_id: string;
  project: string;
  goal: string;
  source: (typeof SOURCES)[number];
  started_at: string;
  ended_at: string;
  /** The Claude Code process running the lead, recorded by run-record.sh --hook. Optional. */
  pid?: number;
  pid_started?: string;
  pid_command?: string;
}

const FIELDS = ["run_id", "project", "goal", "source", "started_at", "ended_at"] as const;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/**
 * Checks the parsed JSON of run.json. With `final`, the run must also name its project and goal:
 * the orchestrator sets them at the start of an interactive run, and evals/run.sh sets them for
 * an eval run.
 */
export function checkRun(data: unknown, file = "run.json", final = false): Issue[] {
  const issues: Issue[] = [];
  const add = (message: string): void => {
    issues.push({ file, message });
  };
  if (!isRecord(data)) {
    add(`must be an object with ${FIELDS.join(", ")}`);
    return issues;
  }
  for (const f of FIELDS) {
    if (typeof data[f] !== "string") add(`${f} must be a string`);
  }
  if (issues.length > 0) return issues;
  if ("pid" in data && !(Number.isInteger(data.pid) && (data.pid as number) > 0)) add("pid must be a positive whole number");
  for (const f of ["pid_started", "pid_command"]) if (f in data && typeof data[f] !== "string") add(`${f} must be a string`);

  if (!/^\d{8}T\d{6}Z-[0-9a-f]{6}$/.test(data.run_id as string)) {
    add(`run_id ${JSON.stringify(data.run_id)} is not <yyyymmddThhmmssZ>-<6 hex>, as run-record.sh makes it`);
  }
  if (!SOURCES.includes(data.source as Run["source"])) add(`source must be one of ${SOURCES.join(", ")}`);
  const project = data.project as string;
  if (project !== "" && !(PROJECTS as readonly string[]).includes(project)) {
    add(`project ${JSON.stringify(project)} must be one of ${PROJECTS.join(", ")}`);
  }
  if (final) {
    if (project === "") add(`project is not set: the orchestrator sets it to one of ${PROJECTS.join(", ")} at the start`);
    if (data.goal === "") add("goal is not set: the orchestrator copies the user's goal into it at the start");
  }
  return issues;
}
