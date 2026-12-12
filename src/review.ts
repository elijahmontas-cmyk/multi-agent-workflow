// Checks orchestration/reviews/<task_id>.json against the shape in reviewer.md.

import type { Issue } from "./issues.ts";

export interface Finding {
  file: string;
  line: number;
  issue: string;
}

export interface Review {
  task_id: string;
  result: "pass" | "fail";
  attempt: number;
  failing_log: string;
  findings: Finding[];
  checked_against: string;
  /** The branch commit the review checked. check-workflow --final compares it with the branch head. */
  commit: string;
  /** The line verify.sh printed for the worktree. On pass it must start "verify passed in ". */
  verify_output: string;
  /** What the review did not or could not check; "" if nothing. */
  not_checked: string;
}

const KEYS = [
  "task_id",
  "result",
  "attempt",
  "failing_log",
  "findings",
  "checked_against",
  "commit",
  "verify_output",
  "not_checked",
] as const;

/** A finding must point at something the review can stand on: a criterion (AC-n), a quality-bar item (QB-Xn), the file scope, or verify.sh. */
const FINDING_BASIS = /\bAC-\d+\b|\bQB-[A-Z]\d+\b|owned_files|verify|^cannot verify:/i;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export interface ReviewResult {
  issues: Issue[];
  /** The review, when its shape is valid. */
  review: Review | null;
}

/**
 * Checks one parsed review file. `expectedTaskId` is the task id from the file name,
 * which must match the task_id inside it.
 */
export function checkReview(data: unknown, file: string, expectedTaskId?: string): ReviewResult {
  const issues: Issue[] = [];
  const add = (message: string, where?: string): void => {
    issues.push(where ? { file, where, message } : { file, message });
  };

  if (!isRecord(data)) {
    add("review must be a JSON object");
    return { issues, review: null };
  }

  for (const k of KEYS) {
    if (!(k in data)) add(`missing key "${k}"`);
  }
  for (const k of Object.keys(data)) {
    if (!(KEYS as readonly string[]).includes(k)) add(`unexpected key "${k}"`);
  }

  if (typeof data.task_id !== "string" || data.task_id === "") add("task_id must be a non-empty string");
  else if (expectedTaskId !== undefined && data.task_id !== expectedTaskId) {
    add(`task_id is ${data.task_id} but the file is named for ${expectedTaskId}`);
  }
  if (data.result !== "pass" && data.result !== "fail") add('result must be "pass" or "fail"');
  if (typeof data.attempt !== "number" || !Number.isInteger(data.attempt) || data.attempt < 1) {
    add("attempt must be a whole number, 1 or more");
  }
  if (typeof data.failing_log !== "string") add("failing_log must be a string");
  else if (data.result === "pass" && data.failing_log !== "") add('failing_log must be "" on pass');
  else if (data.result === "fail" && data.failing_log.trim() === "") add("failing_log is empty on fail");
  if (typeof data.checked_against !== "string" || data.checked_against.trim() === "") {
    add("checked_against must name the spec sections checked");
  }
  if (typeof data.commit !== "string" || !/^[0-9a-f]{7,40}$/.test(data.commit)) {
    add("commit must be the reviewed commit hash (7 to 40 hex characters)");
  }
  if (typeof data.verify_output !== "string") add("verify_output must be a string");
  else if (data.result === "pass") {
    if (!data.verify_output.startsWith("verify passed in ")) {
      add('verify_output must be the "verify passed in ..." line on pass');
    } else if (data.verify_output.includes("not configured")) {
      add("pass with skipped verify steps: a review can't pass checks that didn't run");
    }
  }
  if (typeof data.not_checked !== "string") add('not_checked must be a string ("" if nothing)');

  if (!Array.isArray(data.findings)) {
    add("findings must be an array");
  } else {
    data.findings.forEach((f: unknown, i: number) => {
      const where = `findings[${i}]`;
      if (!isRecord(f)) {
        add("finding must be an object", where);
        return;
      }
      if (typeof f.file !== "string") add("file must be a string", where);
      if (typeof f.line !== "number" || !Number.isInteger(f.line) || f.line < 0) {
        add("line must be a whole number, 0 or more", where);
      }
      if (typeof f.issue !== "string" || f.issue.trim() === "") add("issue must be a non-empty string", where);
      else if (!FINDING_BASIS.test(f.issue)) {
        add('issue must cite an AC id, owned_files or verify, or start with "cannot verify:"', where);
      }
    });
  }

  return { issues, review: issues.length === 0 ? (data as unknown as Review) : null };
}
