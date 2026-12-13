// Builds the dashboard's node graph (project -> run -> task -> agent) from loaded runs.
// Pure: no I/O. The status rules are the table in dashboard/CONTRACT.md.

import type { LogEvent, RunData, TaskEntry } from "./load.ts";

export type Status = "running" | "passed" | "failed" | "blocked" | "pending" | "finished";
export type NodeKind = "project" | "run" | "task" | "agent";
export type Lane = "product" | "audit";
export type Source = "interactive" | "eval";
export const SOURCES: readonly Source[] = ["interactive", "eval"];

export interface EventLine {
  ts: string;
  event: string;
  agent: string;
  tool: string;
  detail: string;
}

export interface GraphNode {
  id: string;
  kind: NodeKind;
  parent: string | null;
  lane: Lane;
  label: string;
  sublabel: string;
  status: Status;
  /** Label and value pairs for the details panel, in display order. */
  fields: [string, string][];
  /** The node's most recent log events, oldest first. */
  events: EventLine[];
}

export interface Graph {
  source: Source;
  nodes: GraphNode[];
}

export interface BuildOptions {
  source: Source;
  /** How many recent events each node keeps for its details panel. */
  recent?: number;
}

const NOT_RECORDED = "not recorded";

const short = (id: string) => id.slice(0, 7);

function eventLine(e: LogEvent): EventLine {
  const agent = e.agent_id ? `${e.agent_type || "agent"} ${short(e.agent_id)}` : e.agent_type || "lead";
  return { ts: e.ts, event: e.event, agent, tool: e.tool_name, detail: e.detail };
}

const lastN = (events: LogEvent[], n: number) => events.slice(-n).map(eventLine);

function money(v: number | null): string {
  return v === null ? NOT_RECORDED : `$${v.toFixed(2)}`;
}

function truncate(s: string, max: number): string {
  return s.length <= max ? s : `${s.slice(0, max - 1)}…`;
}

export interface Agent {
  id: string;
  type: string;
  events: LogEvent[];
  started: boolean;
  stopped: boolean;
  taskId: string;
}

/** One entry per agent_id in the log, in order of first appearance. */
export function agentsOf(run: RunData): Agent[] {
  const byId = new Map<string, Agent>();
  for (const e of run.events) {
    if (!e.agent_id) continue;
    let a = byId.get(e.agent_id);
    if (!a) {
      a = { id: e.agent_id, type: e.agent_type, events: [], started: false, stopped: false, taskId: "" };
      byId.set(e.agent_id, a);
    }
    a.events.push(e);
    if (!a.type && e.agent_type) a.type = e.agent_type;
    if (e.event === "SubagentStart") a.started = true;
    if (e.event === "SubagentStop") a.stopped = true;
    if (!a.taskId && e.task_id) a.taskId = e.task_id;
  }
  // The task graph's agent_id is the authority for an implementer's task.
  for (const t of run.tasks) {
    const a = t.agent_id ? byId.get(t.agent_id) : undefined;
    if (a) a.taskId = t.task_id;
  }
  return [...byId.values()];
}

export const isRunning = (run: RunData) => run.run.ended_at === "";

export function taskStatus(t: TaskEntry, runRunning: boolean): Status {
  switch (t.status) {
    case "completed":
      return "passed";
    case "blocked":
      return "blocked";
    case "in_progress":
    case "review":
      return runRunning ? "running" : "failed";
    default:
      return "pending";
  }
}

export function runStatus(run: RunData): Status {
  if (isRunning(run)) return "running";
  if (run.result) {
    if (run.result.grade === "graded by owner") return "blocked";
    if (run.result.pass === true) return "passed";
    if (run.result.pass === false) return "failed";
  }
  if (run.where === "interactive-earlier") return "finished";
  if (run.tasks.some((t) => t.status === "blocked")) return "blocked";
  if (run.tasks.length === 0) return "blocked";
  return run.tasks.every((t) => t.status === "completed") ? "passed" : "failed";
}

export function agentStatus(a: Agent, run: RunData, task: TaskEntry | undefined, reviewers: Agent[], runSt: Status): Status {
  if (a.started && !a.stopped) return isRunning(run) ? "running" : "finished";
  if (!isRunning(run) && !a.started && !a.stopped) return "finished";
  if (a.type === "implementer" && task) {
    if (task.agent_id !== a.id) return "failed";
    if (task.status === "completed") return "passed";
    if (task.status === "blocked") return "blocked";
    return taskStatus(task, isRunning(run)) === "failed" ? "failed" : "finished";
  }
  if (a.type === "reviewer" && task) {
    if (reviewers[reviewers.length - 1] !== a) return "failed";
    const r = run.reviews[task.task_id]?.result;
    return r === "pass" ? "passed" : r === "fail" ? "failed" : "finished";
  }
  return a.started || a.stopped ? "finished" : runSt;
}

function runLabel(run: RunData): string {
  if (run.run.goal) return truncate(run.run.goal, 44);
  return `run ${run.run.run_id}`;
}

function runSublabel(run: RunData, st: Status): string {
  const parts = [st === "blocked" && run.result?.grade ? run.result.grade : st];
  if (run.result?.cost_usd != null) parts.push(money(run.result.cost_usd));
  parts.push(run.run.started_at.replace("T", " ").replace(/:\d\dZ$/, "Z"));
  return parts.join(" · ");
}

/** The graph for one source. Runs come newest first, as loadRuns returns them. */
export function buildGraph(runs: RunData[], opts: BuildOptions): Graph {
  const recent = opts.recent ?? 12;
  const nodes: GraphNode[] = [];
  const projects = new Map<string, GraphNode>();
  const projectRuns = new Map<string, Status[]>();

  for (const run of runs) {
    const source = run.run.source || "interactive";
    if (source !== opts.source) continue;
    const r = run.run;
    const lane: Lane = r.project === "audit" ? "audit" : "product";
    const projectId = `project:${lane}:${r.project}`;
    if (!projects.has(projectId)) {
      const p: GraphNode = {
        id: projectId,
        kind: "project",
        parent: null,
        lane,
        label: r.project || "(no project yet)",
        sublabel: "",
        status: "finished",
        fields: [],
        events: [],
      };
      projects.set(projectId, p);
      projectRuns.set(projectId, []);
      nodes.push(p);
    }

    const runSt = runStatus(run);
    projectRuns.get(projectId)?.push(runSt);
    const runId = `run:${r.run_id}`;
    const runRunning = isRunning(run);
    nodes.push({
      id: runId,
      kind: "run",
      parent: projectId,
      lane,
      label: runLabel(run),
      sublabel: runSublabel(run, runSt),
      status: runSt,
      fields: [
        ["Goal", r.goal || (run.where === "interactive-earlier" ? "not recorded (only the log is left)" : "not set yet")],
        ["Run id", r.run_id],
        ["Project", r.project || "(none yet)"],
        ["Source", source],
        ["Status", runSt + (run.result?.grade ? ` (${run.result.grade})` : "")],
        ["Started", r.started_at],
        ["Ended", r.ended_at || "still running"],
        ["Cost", money(run.result?.cost_usd ?? null)],
        ["Turns", run.result?.turns != null ? String(run.result.turns) : NOT_RECORDED],
        ["Tasks", String(run.tasks.length)],
        ["Events", String(run.events.length)],
        ["Last event", run.events.at(-1)?.ts ?? "none"],
      ],
      events: lastN(run.events, recent),
    });

    // Tasks: from task-graph.json, or for an earlier interactive run, from the log's task ids.
    const tasks = new Map<string, TaskEntry | undefined>();
    for (const t of [...run.tasks].sort((a, b) => a.task_id.localeCompare(b.task_id, "en", { numeric: true }))) tasks.set(t.task_id, t);
    const agents = agentsOf(run);
    for (const a of agents) if (a.taskId && !tasks.has(a.taskId)) tasks.set(a.taskId, undefined);

    for (const [taskId, t] of tasks) {
      const review = run.reviews[taskId];
      const st: Status = t ? taskStatus(t, runRunning) : "finished";
      const reviewText = review ? `${review.result}${review.attempt != null ? ` (attempt ${review.attempt})` : ""}` : "none yet";
      const sub = t ? [st, `attempt ${t.attempts}`, `review ${review ? review.result : "–"}`] : ["status unknown"];
      nodes.push({
        id: `task:${r.run_id}:${taskId}`,
        kind: "task",
        parent: runId,
        lane,
        label: truncate(t?.title ? `${taskId} ${t.title}` : taskId, 44),
        sublabel: sub.join(" · "),
        status: st,
        fields: t
          ? [
              ["Task", `${taskId}: ${t.title}`],
              ["Status", t.status],
              ["Attempts", String(t.attempts)],
              ["Review", review ? `${reviewText}, ${review.findings} finding(s)` : reviewText],
              ["Agent id", t.agent_id || "not linked yet"],
              ["Branch", t.branch || "not recorded yet"],
              ["Worktree", t.worktree_path || "not recorded yet"],
              ["Owned files", t.owned_files.join(", ") || "none"],
              ["Depends on", t.depends_on.join(", ") || "none"],
            ]
          : [["Task", taskId], ["Status", "unknown: only the log is left for this run"]],
        events: lastN(
          run.events.filter((e) => e.task_id === taskId),
          recent,
        ),
      });
    }

    // Agents: the lead first, then each subagent in order of first appearance.
    const lead = run.events.filter((e) => !e.agent_id);
    if (lead.length > 0) {
      nodes.push({
        id: `agent:${r.run_id}:lead`,
        kind: "agent",
        parent: runId,
        lane,
        label: lead.find((e) => e.agent_type)?.agent_type || "lead",
        sublabel: `${runSt} · ${lead.filter((e) => e.event === "PreToolUse").length} tool calls`,
        status: runSt,
        fields: [
          ["Agent", "the lead session (no agent id)"],
          ["Status", runSt],
          ["Tool calls", String(lead.filter((e) => e.event === "PreToolUse").length)],
          ["Cost", NOT_RECORDED],
          ["Last event", lead.at(-1)?.ts ?? "none"],
        ],
        events: lastN(lead, recent),
      });
    }
    const reviewersByTask = new Map<string, Agent[]>();
    for (const a of agents) {
      if (a.type !== "reviewer" || !a.taskId) continue;
      reviewersByTask.set(a.taskId, [...(reviewersByTask.get(a.taskId) ?? []), a]);
    }
    for (const a of agents) {
      const task = a.taskId ? tasks.get(a.taskId) : undefined;
      const st = agentStatus(a, run, task, reviewersByTask.get(a.taskId) ?? [], runSt);
      const toolCalls = a.events.filter((e) => e.event === "PreToolUse").length;
      const isCurrentImpl = task?.agent_id === a.id;
      nodes.push({
        id: `agent:${r.run_id}:${a.id}`,
        kind: "agent",
        parent: a.taskId && tasks.has(a.taskId) ? `task:${r.run_id}:${a.taskId}` : runId,
        lane,
        label: `${a.type || "agent"} ${short(a.id)}`,
        sublabel: `${st} · ${toolCalls} tool calls`,
        status: st,
        fields: [
          ["Agent", a.type || "unknown"],
          ["Agent id", a.id],
          ["Task", a.taskId || "none"],
          ["Status", st],
          ["Branch", isCurrentImpl && task?.branch ? task.branch : NOT_RECORDED],
          ["Worktree", isCurrentImpl && task?.worktree_path ? task.worktree_path : NOT_RECORDED],
          ["Tool calls", String(toolCalls)],
          ["Turns", NOT_RECORDED],
          ["Cost", NOT_RECORDED],
          ["First event", a.events[0]?.ts ?? "none"],
          ["Last event", a.events.at(-1)?.ts ?? "none"],
        ],
        events: lastN(a.events, recent),
      });
    }
  }

  for (const [id, p] of projects) {
    const sts = projectRuns.get(id) ?? [];
    p.status = sts.includes("running") ? "running" : (sts[0] ?? "finished");
    p.sublabel = `${sts.length} run${sts.length === 1 ? "" : "s"} · ${p.status}`;
    p.fields = [
      ["Project", p.label],
      ["Lane", p.lane === "audit" ? "audit (/audit-team, /slop-report)" : "product"],
      ["Runs", String(sts.length)],
      ["Status", `${p.status} (newest run, or running if any run is)`],
    ];
  }
  return { source: opts.source, nodes };
}
