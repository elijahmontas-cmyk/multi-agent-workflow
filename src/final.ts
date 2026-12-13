// check-workflow --final: the end-of-run gate. On top of checkWorkflow, it checks each task's
// real branch instead of trusting the review file: the branch head is the reviewed commit, the
// diff stays inside owned_files, no test assertion was removed and no test was skipped, the
// worktree holds no uncommitted changes (so edits made by shell commands can't slip past), and
// verify.sh passes in the task's worktree. It also requires every task to be finished
// (completed or blocked), and run.json to name the run's project and goal.

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Issue } from "./issues.ts";
import { normalizePath } from "./paths.ts";
import { checkReview } from "./review.ts";
import { checkTaskGraph, type GraphTask } from "./taskGraph.ts";
import { checkWorkflow, ORCHESTRATION_DIR, type WorkflowReport } from "./workflow.ts";

export interface FinalOptions {
  /** The branch the tasks branched from. Defaults to the branch checked out in `root`. */
  base?: string;
  /** Runs verify.sh; tests replace it. Returns the exit code and output. */
  runVerify?: (worktree: string) => { status: number | null; output: string };
}

function git(root: string, args: string[]): { ok: boolean; out: string } {
  const r = spawnSync("git", ["-C", root, ...args], { encoding: "utf8" });
  return { ok: r.status === 0, out: (r.stdout ?? "").trim() };
}

function defaultVerify(root: string): (worktree: string) => { status: number | null; output: string } {
  return (worktree) => {
    const r = spawnSync("bash", [join(root, ".claude/hooks/verify.sh"), worktree], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    return { status: r.status, output: `${r.stdout ?? ""}${r.stderr ?? ""}`.trim() };
  };
}

/** True when `path` is an owned_files entry or inside an owned directory. */
function owned(path: string, ownedFiles: readonly string[]): boolean {
  const p = normalizePath(path);
  return ownedFiles.some((o) => {
    const x = normalizePath(o);
    return p === x || p.startsWith(`${x}/`);
  });
}

const TEST_FILE = /(^|\/)(test|tests|__tests__)\/|\.(test|spec)\.[cm]?[jt]sx?$/;
const ASSERTION = /\b(assert|expect)\b/;
/** test.skip(, it.only(, describe.todo(, xit(, t.skip(, and { skip: ... } or { todo: ... } options. */
const SKIP = /\b(?:test|it|describe|suite|t)\.(?:skip|only|todo)\s*\(|\bx(?:it|test|describe)\s*\(|[{,]\s*(?:skip|todo|only)\s*:/;

/** Tasks that may stay pending at the end: everything downstream of a blocked task. */
function heldBack(tasks: readonly GraphTask[]): Set<string> {
  const status = new Map(tasks.map((t) => [t.task_id, t.status]));
  const held = new Set<string>();
  let changed = true;
  while (changed) {
    changed = false;
    for (const t of tasks) {
      if (held.has(t.task_id) || t.status !== "pending") continue;
      if (t.depends_on.some((d) => status.get(d) === "blocked" || held.has(d))) {
        held.add(t.task_id);
        changed = true;
      }
    }
  }
  return held;
}

export function checkFinal(root: string, opts: FinalOptions = {}): WorkflowReport {
  const report = checkWorkflow(root, true);
  const issues: Issue[] = [...report.issues];
  const graphFile = `${ORCHESTRATION_DIR}/task-graph.json`;
  const graphPath = join(root, graphFile);
  if (!existsSync(graphPath)) return { ...report, issues };

  let tasks: GraphTask[];
  try {
    tasks = checkTaskGraph(JSON.parse(readFileSync(graphPath, "utf8")), graphFile).tasks;
  } catch {
    return { ...report, issues };
  }

  const base = opts.base ?? git(root, ["rev-parse", "--abbrev-ref", "HEAD"]).out;
  const runVerify = opts.runVerify ?? defaultVerify(root);
  const held = heldBack(tasks);
  const add = (where: string, message: string): void => {
    issues.push({ file: graphFile, where, message });
  };

  for (const t of tasks) {
    const id = t.task_id;
    if (t.status === "blocked" || held.has(id)) continue;
    if (t.status !== "completed") {
      add(id, `not finished: status is ${t.status} (the run may end only with tasks completed or blocked)`);
      continue;
    }

    const reviewPath = join(root, ORCHESTRATION_DIR, "reviews", `${id}.json`);
    let commit = "";
    try {
      commit = checkReview(JSON.parse(readFileSync(reviewPath, "utf8")), reviewPath, id).review?.commit ?? "";
    } catch {
      // checkWorkflow already reports a missing or broken review.
    }

    const head = git(root, ["rev-parse", "--verify", "--quiet", `${t.branch}^{commit}`]);
    if (!head.ok) {
      add(id, `branch ${t.branch} does not exist`);
      continue;
    }
    if (commit && !head.out.startsWith(commit)) {
      add(id, `branch ${t.branch} is at ${head.out.slice(0, 12)}, but the review checked ${commit}`);
    }

    const range = `${base}...${t.branch}`;
    const names = git(root, ["diff", "--name-only", range]);
    if (!names.ok) {
      add(id, `git diff ${range} failed`);
    } else {
      const handoff = `${ORCHESTRATION_DIR}/handoffs/${id}.md`;
      const outside = names.out.split("\n").filter((p) => p && p !== handoff && !owned(p, t.owned_files));
      if (outside.length > 0) add(id, `changes files outside owned_files: ${outside.join(", ")}`);
    }

    const diff = git(root, ["diff", "--unified=0", range]);
    if (diff.ok) {
      let file = "";
      let added = "";
      const weakened = new Set<string>();
      const skipped = new Set<string>();
      for (const line of diff.out.split("\n")) {
        if (line.startsWith("--- ")) file = line.replace(/^--- (a\/)?/, "");
        else if (line.startsWith("+++ ")) added = line.replace(/^\+\+\+ (b\/)?/, "");
        else if (line.startsWith("-") && TEST_FILE.test(file) && ASSERTION.test(line)) weakened.add(file);
        else if (line.startsWith("+") && TEST_FILE.test(added) && SKIP.test(line)) skipped.add(added);
      }
      if (weakened.size > 0) {
        add(id, `removes or changes test assertions in ${[...weakened].join(", ")}; a person must approve that`);
      }
      if (skipped.size > 0) {
        add(id, `skips tests in ${[...skipped].join(", ")} (.skip, .only, .todo, or a skip or todo option); a person must approve that`);
      }
    }

    if (!t.worktree_path || !existsSync(t.worktree_path)) {
      add(id, `worktree ${t.worktree_path || "(none)"} does not exist, so verify.sh can't run`);
    } else {
      // Run before verify.sh, whose install step may write files. Untracked files count too.
      const status = spawnSync("git", ["-C", t.worktree_path, "status", "--porcelain", "-z", "--untracked-files=all"], { encoding: "utf8" });
      if (status.status === 0) {
        const handoff = `${ORCHESTRATION_DIR}/handoffs/${id}.md`;
        // -z: "XY path" entries end in NUL; a rename's old path follows as its own entry.
        const entries = (status.stdout ?? "").split("\0");
        const dirty: string[] = [];
        for (let i = 0; i < entries.length; i++) {
          const e = entries[i];
          if (e.length < 4) continue;
          if (e[0] === "R" || e[0] === "C") i++;
          const p = e.slice(3);
          if (p !== handoff) dirty.push(p);
        }
        dirty.sort();
        if (dirty.length > 0) add(id, `worktree ${t.worktree_path} has uncommitted changes: ${dirty.join(", ")} (commit owned files; nothing else may change)`);
      }
      const v = runVerify(t.worktree_path);
      if (v.status !== 0) add(id, `verify.sh fails in ${t.worktree_path}: ${v.output.split("\n")[0]}`);
    }
  }

  return { ...report, issues };
}
