// Builds everything the dashboard page shows from loaded runs: the five-second summary, today's
// numbers, the Needs-you inbox, each run's team map and details, the runs list and the activity
// feed. Pure: no I/O. The rules are in docs/dashboard-standards.md and dashboard/CONTRACT.md.

import type { LogEvent, MessageEvent, RunData, TaskEntry } from "./load.ts";
import { agentsOf, agentStatus, isRunning, runStatus, taskStatus, type Agent, type Source } from "./graph.ts";
import { movedOn, ownerProgress, replyProblem, requests, requestState, type OwnerState } from "./messages.ts";

/** The six statuses of the standards, section 2. */
export type Status = "not_started" | "working" | "passed" | "failed" | "needs_you" | "stopped";
export type Risk = "low" | "medium" | "high";
/** What an answer would let the team do. The risk follows from it (standards, "Risk badges"). */
export type Action = "read" | "change_code" | "delete" | "push" | "spend";

export const RUN_COST_CAP = 5;
export const TURN_CAP = 80;
export const REVIEW_TRIES = 3;
export const DAILY_CAP = 25;
export const DAILY_WARN_SHARE = 0.8;

const RISKS: Risk[] = ["low", "medium", "high"];
const ACTION_RISK: Record<Action, Risk> = { read: "low", change_code: "medium", delete: "high", push: "high", spend: "high" };

/**
 * The fixed rule: reading is low, changing code is medium, anything that deletes, pushes or spends
 * is high. An unknown action counts as high. An agent may raise the level, never lower it.
 */
export function riskFor(action: string, raisedTo?: unknown): Risk {
  const rule = ACTION_RISK[action as Action] ?? "high";
  const asked = typeof raisedTo === "string" && RISKS.includes(raisedTo as Risk) ? (raisedTo as Risk) : rule;
  return RISKS.indexOf(asked) > RISKS.indexOf(rule) ? asked : rule;
}

const ROLE: Record<string, string> = { orchestrator: "Team lead", architect: "Planner", implementer: "Builder", reviewer: "Reviewer" };
const role = (agentType: string) => ROLE[agentType] ?? "Agent";

export interface Money {
  usd: number;
  /** True when the number comes from the team's logs, false when it is what Claude Code reported. */
  estimated: boolean;
  /** True while only finished agents are counted: the lead's share comes with its first Stop. */
  partial?: boolean;
}

export interface Card {
  status: Status;
  line: string;
  sentence: string;
  more: string;
}

export interface Stats {
  runs_today: number;
  runs_earlier: number;
  passed_today: number;
  finished_today: number;
  failed_today: number;
  /** Every run today, both views: the daily cap is for the whole team. */
  cost_today: Money | null;
  cost_not_recorded: number;
  daily_cap: number;
  cap_warning: boolean;
  waiting: number;
}

export interface Question {
  text: string;
}

export interface InboxItem {
  id: string;
  run_id: string;
  run_name: string;
  practice: boolean;
  who: string;
  title: string;
  asked_at: string;
  risk: Risk;
  action: string;
  why: string;
  what_changes: string;
  undo: string;
  if_not: string;
  questions: Question[];
  /** For a practice item: why nothing waits on it. */
  note: string;
  /** Set when the owner can answer it from the page: a request from the team in a run of yours that is still open. */
  answer: Answer | null;
  /** When the team stops waiting for this answer and the run pauses, if it said so. */
  waiting_until: string;
}

export interface Answer {
  run_id: string;
  request_id: string;
  kind: "question" | "review_request";
  options: { label: string; effect: string }[];
  default: string;
}

/** One decision of the owner's (an answer or a stop) and how far it got. */
export interface Decision {
  id: string;
  run_id: string;
  run_name: string;
  ts: string;
  text: string;
  state: OwnerState;
  times: Partial<Record<OwnerState, string>>;
  acted_text: string;
  /** Who it went to: "the team lead", or "the builder on “Add clamp”". */
  to_name: string;
  /** Why the team won't get it, for an answer to a request that changed or moved on. */
  problem: string;
}

export interface StopControl {
  /** Open, your own, and the page talks back: the stop buttons show. */
  can: boolean;
  /** "Stop now" also needs the run's recorded process. */
  can_now: boolean;
  sent: "" | "after_step" | "now";
}

export interface Details {
  kind: "project" | "run" | "task" | "agent";
  title: string;
  status: Status;
  reason: string;
  goal: string;
  now: string;
  last_result: string;
  review: { attempt: number; of: number; text: string } | null;
  cost: (Money & { cap: number | null }) | null;
  /** cap is null for an agent: the 80-turn limit is the run's. */
  turns: { n: number; cap: number | null } | null;
  started_at: string;
  ended_at: string;
  technical: [string, string][];
  events: string[];
  /** An agent working now in your open run: the page offers "Message this agent". */
  message_to?: { run_id: string; agent_id: string } | null;
}

export interface MapNode {
  id: string;
  col: 0 | 1 | 2 | 3;
  parent: string | null;
  status: Status;
  label: string;
  sub: string;
}

export interface RunRow {
  id: string;
  name: string;
  status: Status;
  reason: string;
  broken: boolean;
  started_at: string;
  ended_at: string;
  cost: Money | null;
  turns: number | null;
  map: MapNode[];
  stop: StopControl;
  /** Open, your own, and the page talks back: the "Message the team lead" box shows. */
  can_message: boolean;
}

export interface ActivityItem {
  ts: string;
  run_id: string;
  /** "you": something you sent, shown with its own neutral icon, not a status color. */
  status: Status | "you";
  text: string;
}

export interface Alert {
  id: string;
  kind: "needs_you" | "broken" | "cap";
  text: string;
}

export interface View {
  source: Source;
  generated_at: string;
  last_change: string;
  counts: Record<Source, number>;
  summary: { broken: Card; waiting: Card; working: Card };
  stats: Stats;
  inbox: InboxItem[];
  reference: InboxItem[];
  runs: RunRow[];
  health: RunRow[];
  selected: string;
  details: Record<string, Details>;
  activity: ActivityItem[];
  alerts: Alert[];
  decisions: Decision[];
}

export interface ViewOptions {
  source: Source;
  now: Date;
  /** The calendar day of a time, for "today". Default: the local date. */
  dayOf?: (iso: string) => string;
  activityLimit?: number;
}

const localDay = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
};

const q = (s: string) => `“${s}”`;
const money = (v: number) => (Number.isInteger(v) ? `$${v}` : `$${v.toFixed(2)}`);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const cap1 = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
/** Ends a sentence with a period, unless it already ends in . ? or !. */
const end = (s: string) => (/[.?!]["”]?$/.test(s) ? s : `${s}.`);
const cut = (s: string, n: number) => (s.length <= n ? s : `${s.slice(0, n - 1).trimEnd()}…`);
/** Cut at a word boundary, so a long sentence never ends mid-word. */
const cutWords = (s: string, n: number) => {
  if (s.length <= n) return s;
  const head = s.slice(0, n - 1);
  const at = head.lastIndexOf(" ");
  return `${(at > n / 2 ? head.slice(0, at) : head).trimEnd()}…`;
};

/** A task title without test-runner jargon ("and node:test tests"). */
export function plainTitle(title: string): string {
  return title
    .replace(/,? and (its )?node:test tests?$/i, "")
    .replace(/,? and test it$/i, "")
    .replace(/node:test /gi, "")
    .trim();
}

/** A short name for a run, from its goal: "add a pure function clamp(n, ...) in src/..." -> "Add clamp". */
export function shortName(goal: string, runId: string): string {
  let s = goal.trim();
  if (!s) {
    // No goal recorded (an earlier run known only from its logs): name it by when it started.
    const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z/.exec(runId);
    if (!m) return `Run ${runId}`;
    const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]));
    return `Earlier run, goal not recorded, started ${d.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}`;
  }
  const stop = s.search(/\(|,|:|;|\. | in src\/| for the | with | that | from /);
  if (stop > 0) s = s.slice(0, stop);
  s = s.replace(/^add (a |an )?(pure )?(function|helper|method) /i, "add ");
  return cap1(cut(s.trim(), 44));
}

const projectName = (p: string) => (p ? cap1(p.replace(/-/g, " ")) : "No project yet");

// ---------- per run ----------

interface RunInfo {
  data: RunData;
  id: string;
  name: string;
  practice: boolean;
  audit: boolean;
  status: Status;
  reason: string;
  broken: boolean;
  cost: Money | null;
  turns: number | null;
  pending: MessageEvent[];
}

function runCost(r: RunData): Money | null {
  if (r.result?.cost_usd != null) return { usd: r.result.cost_usd, estimated: false };
  if (r.usage.run?.cost_usd != null) return { usd: r.usage.run.cost_usd, estimated: true };
  // Under claude -p the lead's Stop comes only at the end, so mid-run only finished agents have
  // a cost. Their sum is a floor, shown as "at least".
  const agents = Object.values(r.usage.agents);
  if (!r.usage.run && agents.length && agents.every((a) => a.cost_usd != null)) {
    return { usd: agents.reduce((s, a) => s + (a.cost_usd ?? 0), 0), estimated: true, partial: true };
  }
  return null;
}

const runTurns = (r: RunData) => r.result?.turns ?? r.usage.run?.turns ?? null;

/** Requests from the team still waiting: no reply to the newest revision, not expired. */
export function pendingRequests(r: RunData): MessageEvent[] {
  return requests(r).filter((m) => requestState(r, m) === "waiting");
}

/** Expired: the task's status or attempts, or the plan's first line, moved on since it was asked. */
export const expired = movedOn;

/** Why a run broke, from its StopFailure events: who hit an error, how often, and the detail if logged. */
function failureReason(failures: LogEvent[]): string {
  const last = failures[failures.length - 1];
  const who = last.agent_id || last.agent_type !== "orchestrator" ? role(last.agent_type).toLowerCase() : "team lead";
  const times = failures.length > 1 ? `, ${failures.length === 2 ? "twice" : `${failures.length} times`}` : "";
  return `the ${who} hit an error and stopped${times}${last.detail ? ` (${cut(last.detail, 100)})` : ""}`;
}

/** The owner's first stop request for this run, if any. */
function ownerStop(r: RunData): MessageEvent | undefined {
  return r.messages.find((m) => m.type === "stop_request" && m.from_role === "owner");
}

function classify(r: RunData, practice: boolean, pending: MessageEvent[]): { status: Status; reason: string; broken: boolean } {
  const g = runStatus(r);
  const blocked = r.tasks.filter((t) => t.status === "blocked");
  const asking = r.plan.status === "DRAFT" && r.tasks.length === 0 && r.plan.questions.length > 0;
  const failures = r.events.filter((e) => e.event === "StopFailure");
  const failure = failures.length ? failureReason(failures) : "";
  if (isRunning(r)) {
    if (failure) return { status: "failed", reason: failure, broken: true };
    if (pending.length > 0 && !practice) return { status: "needs_you", reason: `${plural(pending.length, "question")} waiting for you`, broken: false };
    return { status: "working", reason: "working now", broken: false };
  }
  // You stopped it: an ended run you stopped is Stopped, not broken, and asks nothing of you.
  const stop = ownerStop(r);
  if (stop && g !== "passed") {
    const done = r.tasks.filter((t) => t.status === "completed").length;
    const where = r.tasks.length ? `, with ${done} of ${plural(r.tasks.length, "task")} done` : "";
    return { status: "stopped", reason: `${stop.body.mode === "now" ? "you stopped it now" : "you stopped it after a step"}${where}`, broken: false };
  }
  if (asking) {
    const n = plural(r.plan.questions.length, "question");
    return practice
      ? { status: "stopped", reason: `stopped to ask ${n} (this practice expects that)`, broken: false }
      : { status: "needs_you", reason: `the planner has ${n} for you`, broken: false };
  }
  if (blocked.length > 0) {
    const t = q(plainTitle(blocked[0].title));
    return practice
      ? { status: "failed", reason: `${t} failed review ${REVIEW_TRIES} times`, broken: false }
      : { status: "needs_you", reason: `${t} failed review ${REVIEW_TRIES} times`, broken: false };
  }
  if (pending.length > 0 && !practice) return { status: "needs_you", reason: `${plural(pending.length, "question")} waiting for you`, broken: false };
  if (g === "passed") {
    const t = r.tasks.length;
    return { status: "passed", reason: t ? `${plural(t, "task")} passed review` : "passed", broken: false };
  }
  if (g === "finished") return { status: "stopped", reason: "ended; only its log is left, so its result isn't known", broken: false };
  if (failure) return { status: "failed", reason: `${failure}, so it ended before its tasks were done`, broken: true };
  if (r.tasks.length > 0 && r.tasks.every((t) => t.status === "pending")) return { status: "stopped", reason: "ended before any task started", broken: false };
  return { status: "failed", reason: "it ended before its tasks were done", broken: true };
}

function taskStatus6(t: TaskEntry, run: RunData, practice: boolean): Status {
  const s = taskStatus(t, isRunning(run));
  if (s === "passed") return "passed";
  if (s === "running") return "working";
  if (s === "blocked") return practice ? "failed" : "needs_you";
  if (s === "failed") return "failed";
  return isRunning(run) ? "not_started" : "stopped";
}

function agentStatus6(a: Agent, run: RunData, task: TaskEntry | undefined, reviewers: Agent[], practice: boolean): Status {
  if (a.events.some((e) => e.event === "StopFailure")) return "failed";
  // Started, never finished, and the run is over (for example Stop now): it was cut off.
  // Never show a pass that didn't happen.
  if (a.started && !a.stopped && !isRunning(run)) return "stopped";
  const s = agentStatus(a, run, task, reviewers, runStatus(run));
  if (s === "running") return "working";
  if (s === "failed") return "failed";
  if (s === "blocked") return practice ? "failed" : "needs_you";
  if (s === "pending") return "not_started";
  return "passed"; // "passed" or "finished": the agent did its part
}

// ---------- activity ----------

function reviewTry(a: Agent, reviewers: Agent[]): number {
  const i = reviewers.indexOf(a);
  return i >= 0 ? i + 1 : 1;
}

function sentences(info: RunInfo): ActivityItem[] {
  const r = info.data;
  const agents = new Map(agentsOf(r).map((a) => [a.id, a]));
  const tasks = new Map(r.tasks.map((t) => [t.task_id, t]));
  const reviewersByTask = new Map<string, Agent[]>();
  for (const a of agents.values()) if (a.type === "reviewer" && a.taskId) reviewersByTask.set(a.taskId, [...(reviewersByTask.get(a.taskId) ?? []), a]);
  const builders = new Map<string, Agent[]>();
  for (const a of agents.values()) if (a.type === "implementer" && a.taskId) builders.set(a.taskId, [...(builders.get(a.taskId) ?? []), a]);

  const out: ActivityItem[] = [];
  const add = (e: { ts: string }, status: Status | "you", text: string) => out.push({ ts: e.ts, run_id: info.id, status, text: `${info.name}: ${text}` });
  for (const m of r.messages) {
    const summary = typeof m.body.summary === "string" ? q(cut(m.body.summary, 80)) : "";
    if (m.type === "question" || m.type === "review_request") add(m, info.practice ? "stopped" : "needs_you", end(`the team asked you ${summary || "a question"}`));
    else if (m.type === "notify" && typeof m.body.text === "string") add(m, m.body.level === "broken" ? "failed" : m.body.wait_until ? "needs_you" : "working", cutWords(m.body.text, 160));
    else if (m.type === "reply") add(m, "passed", "you answered the team.");
    else if (m.type === "direction" && typeof m.body.text === "string") add(m, "you", end(`you messaged ${toName(r, m)}: ${q(cutWords(m.body.text, 120))}`));
    else if (m.type === "stop_request") add(m, "stopped", m.body.mode === "now" ? "you stopped the run now." : "you asked the team to stop after this step.");
    else if (m.type === "acted_on" && typeof m.body.text === "string") {
      const sent = r.messages.find((x) => x.id === m.refers_to?.id);
      add(m, "passed", end(`${sent ? toName(r, sent) : "the team lead"} acted on your message: ${plainActed(m.body.text, m.refers_to?.id ?? "")}`));
    }
  }
  for (const e of r.events) {
    const a = e.agent_id ? agents.get(e.agent_id) : undefined;
    const t = a?.taskId ? tasks.get(a.taskId) : undefined;
    const title = t ? q(plainTitle(t.title)) : "";
    if (e.event === "SessionStart" && !e.agent_id && e.detail === "startup") add(e, "working", "the team lead started the run.");
    else if (e.event === "SubagentStart" && a?.type === "architect") add(e, "working", "the planner started writing the plan.");
    else if (e.event === "SubagentStop" && a?.type === "architect") {
      if (r.plan.status === "DRAFT" && r.plan.questions.length > 0)
        add(e, info.practice ? "stopped" : "needs_you", `the planner stopped with ${plural(r.plan.questions.length, "question")}${info.practice ? "." : " for you."}`);
      else add(e, "passed", "the planner finished the plan, and it's ready to build.");
    } else if (e.event === "SubagentStart" && a?.type === "implementer") {
      const n = a.taskId ? (builders.get(a.taskId) ?? []).indexOf(a) + 1 : 0;
      add(e, "working", title ? `the builder started ${title} (try ${n || 1} of ${REVIEW_TRIES}).` : "a builder started.");
    } else if (e.event === "SubagentStop" && a?.type === "implementer") add(e, "passed", title ? `the builder finished ${title} and sent it to review.` : "a builder finished.");
    else if (e.event === "SubagentStart" && a?.type === "reviewer") add(e, "working", title ? `the reviewer started checking ${title}.` : "the reviewer started checking the work.");
    else if (e.event === "SubagentStop" && a?.type === "reviewer" && t) {
      const rv = reviewersByTask.get(t.task_id) ?? [];
      const last = rv[rv.length - 1] === a;
      const ok = last && r.reviews[t.task_id]?.result === "pass";
      add(e, ok ? "passed" : "failed", `the reviewer ${ok ? "passed" : "failed"} ${title} on try ${reviewTry(a, rv)} of ${REVIEW_TRIES}.`);
    } else if (e.event === "StopFailure") add(e, "failed", `${failureReason([e])}.`);
    else if (e.event === "SessionEnd" && !e.agent_id) {
      const c = info.cost ? `, ${info.cost.partial ? "at least " : info.cost.estimated ? "about " : ""}${money(info.cost.usd)} of its ${money(RUN_COST_CAP)} cap` : "";
      add(e, info.status, `the run ended: ${statusWord(info.status).toLowerCase()}${c}.`);
    }
  }
  return out;
}

export const statusWord = (s: Status) =>
  ({ not_started: "Not started", working: "Working", passed: "Passed", failed: "Failed", needs_you: "Needs you", stopped: "Stopped" })[s];

// ---------- details and map ----------

const fmtEvent = (e: LogEvent) => [e.ts, e.event, e.agent_type || "lead", e.tool_name, e.detail].filter(Boolean).join(" · ");

function buildRun(info: RunInfo, details: Record<string, Details>): MapNode[] {
  const r = info.data;
  const nodes: MapNode[] = [];
  const runNode = `run:${info.id}`;
  const projectNode = `project:${info.id}`;
  const agents = agentsOf(r);
  const reviewersByTask = new Map<string, Agent[]>();
  for (const a of agents) if (a.type === "reviewer" && a.taskId) reviewersByTask.set(a.taskId, [...(reviewersByTask.get(a.taskId) ?? []), a]);

  nodes.push({ id: projectNode, col: 0, parent: null, status: info.status, label: projectName(r.run.project), sub: info.practice ? "practice run" : "your run" });
  const costText = info.cost ? `${info.cost.partial ? "at least " : info.cost.estimated ? "about " : ""}${money(info.cost.usd)}` : "";
  nodes.push({ id: runNode, col: 1, parent: projectNode, status: info.status, label: info.name, sub: [statusWord(info.status), costText].filter(Boolean).join(" · ") });

  const live = isRunning(r);
  const running = agents.filter((a) => a.started && !a.stopped);
  const now = live
    ? running.length
      ? running.map((a) => `${role(a.type)} working${a.taskId ? ` on ${q(plainTitle(r.tasks.find((t) => t.task_id === a.taskId)?.title ?? a.taskId))}` : ""}`).join("; ") + "."
      : "The team lead is working."
    : info.status === "needs_you"
      ? `Waiting for you: ${info.reason}.`
      : "Ended.";
  const reviewed = r.tasks.filter((t) => r.reviews[t.task_id]);
  details[runNode] = {
    kind: "run",
    title: info.name,
    status: info.status,
    reason: info.reason,
    goal: r.run.goal || (r.where === "interactive-earlier" ? "Not recorded: only the log is left." : "Not set yet."),
    now,
    last_result: cap1(info.reason) + ".",
    review: reviewed.length
      ? { attempt: Math.max(...r.tasks.map((t) => t.attempts)), of: REVIEW_TRIES, text: `${reviewed.filter((t) => r.reviews[t.task_id].result === "pass").length} of ${plural(r.tasks.length, "task")} passed review` }
      : null,
    cost: info.cost ? { ...info.cost, cap: RUN_COST_CAP } : null,
    turns: info.turns != null ? { n: info.turns, cap: TURN_CAP } : null,
    started_at: r.run.started_at,
    ended_at: r.run.ended_at,
    technical: [
      ["Run id", r.run.run_id],
      ["Project", r.run.project || "none yet"],
      ["Kind", info.practice ? "practice run (eval)" : "your run (interactive)"],
      ["Started", r.run.started_at],
      ["Ended", r.run.ended_at || "still running"],
      ["Process", r.run.pid != null ? `${r.run.pid} (${r.run.pid_command || "command not recorded"}, started ${r.run.pid_started || "not recorded"})` : "not recorded"],
      ["Cost source", info.cost ? (info.cost.estimated ? "the team's logs, priced with dashboard/prices.json" : "reported by Claude Code at the end of the run") : "not recorded"],
      ["Models without a price", r.usage.run?.unpriced.join(", ") || "none"],
      ["Events", String(r.events.length)],
    ],
    events: r.events.slice(-12).map(fmtEvent),
  };
  details[projectNode] = {
    kind: "project",
    title: projectName(r.run.project),
    status: info.status,
    reason: "",
    goal: "The project this run belongs to.",
    now: details[runNode].now,
    last_result: `${info.name}: ${info.reason}.`,
    review: null,
    cost: null,
    turns: null,
    started_at: "",
    ended_at: "",
    technical: [["Project id", r.run.project || "none yet"]],
    events: [],
  };

  // The lead and the planner belong to the run; builders and reviewers to their task.
  const leadEvents = r.events.filter((e) => !e.agent_id);
  if (leadEvents.length) {
    const id = `agent:${info.id}:lead`;
    const st: Status = live ? "working" : info.status === "needs_you" ? "needs_you" : info.status === "failed" ? "failed" : info.status === "stopped" ? "stopped" : "passed";
    nodes.push({ id, col: 3, parent: runNode, status: st, label: "Team lead", sub: statusWord(st) });
    const lc = r.usage.run?.lead_cost_usd;
    details[id] = {
      kind: "agent",
      title: "Team lead",
      status: st,
      reason: "",
      goal: "Plans the run, hands out tasks and routes the work.",
      now: live ? "Working." : "Done.",
      last_result: cap1(info.reason) + ".",
      review: null,
      cost: lc != null ? { usd: lc, estimated: true, cap: null } : null,
      turns: info.turns != null ? { n: info.turns, cap: TURN_CAP } : null,
      started_at: leadEvents[0]?.ts ?? "",
      ended_at: live ? "" : (leadEvents.at(-1)?.ts ?? ""),
      technical: [
        ["Session events", String(leadEvents.length)],
        ["Last message", cut(leadEvents.filter((e) => e.last_message).at(-1)?.last_message ?? "", 600) || "not recorded"],
      ],
      events: leadEvents.slice(-12).map(fmtEvent),
    };
  }
  const tasks = [...r.tasks].sort((a, b) => a.task_id.localeCompare(b.task_id, "en", { numeric: true }));
  const agentNode = (a: Agent, parent: string, task: TaskEntry | undefined) => {
    const st = agentStatus6(a, r, task, reviewersByTask.get(a.taskId) ?? [], info.practice);
    const id = `agent:${info.id}:${a.id}`;
    const u = r.usage.agents[a.id];
    const rv = reviewersByTask.get(a.taskId) ?? [];
    const tryText = a.type === "reviewer" && task ? ` · try ${reviewTry(a, rv)} of ${REVIEW_TRIES}` : "";
    nodes.push({ id, col: 3, parent, status: st, label: role(a.type), sub: statusWord(st) + tryText });
    const stop = [...a.events].reverse().find((e) => e.event === "SubagentStop");
    details[id] = {
      kind: "agent",
      title: role(a.type) + (task ? ` on ${q(plainTitle(task.title))}` : ""),
      status: st,
      reason: "",
      goal:
        a.type === "architect"
          ? "Writes the plan: what to build, how to check it, and any questions."
          : a.type === "implementer"
            ? `Builds ${task ? q(plainTitle(task.title)) : "a task"} in its own copy of the code.`
            : a.type === "reviewer"
              ? `Checks ${task ? q(plainTitle(task.title)) : "the work"} against the plan.`
              : "Works on part of the run.",
      now: a.started && !a.stopped ? (live ? "Working." : "Stopped when the run ended.") : "Done.",
      last_result: !stop
        ? statusWord(st) + "."
        : st === "failed"
          ? "Failed."
          : a.type === "architect"
            ? "Wrote the plan."
            : a.type === "implementer"
              ? "Finished the work and sent it to review."
              : a.type === "reviewer"
                ? r.reviews[a.taskId]?.result === "pass" ? "Passed the work." : "Sent the work back."
                : "Done.",
      review: a.type === "reviewer" && task ? { attempt: reviewTry(a, rv), of: REVIEW_TRIES, text: r.reviews[task.task_id]?.result === "pass" && rv.at(-1) === a ? "passed" : rv.at(-1) === a && !r.reviews[task.task_id] ? "not finished" : "failed" } : null,
      cost: u?.cost_usd != null ? { usd: u.cost_usd, estimated: true, cap: null } : null,
      turns: u?.turns != null ? { n: u.turns, cap: null } : null,
      started_at: a.events[0]?.ts ?? "",
      ended_at: stop?.ts ?? "",
      technical: [
        ["Agent id", a.id],
        ["Agent type", a.type || "unknown"],
        ["Task", a.taskId || "none"],
        ["Branch", task?.agent_id === a.id && task.branch ? task.branch : "not recorded"],
        ["Model responses", u?.responses != null ? String(u.responses) : "not recorded"],
        ["Last message", stop?.last_message ? cut(stop.last_message, 600) : "not recorded"],
      ],
      events: a.events.slice(-12).map(fmtEvent),
      message_to: canMessage(info) && a.started && !a.stopped ? { run_id: info.id, agent_id: a.id } : null,
    };
  };
  for (const a of agents) if (!a.taskId || !tasks.some((t) => t.task_id === a.taskId)) agentNode(a, runNode, undefined);
  for (const t of tasks) {
    const st = taskStatus6(t, r, info.practice);
    const id = `task:${info.id}:${t.task_id}`;
    const rv = r.reviews[t.task_id];
    const sub = rv ? `${rv.result === "pass" ? "Passed review" : "Failed review"} · try ${rv.attempt ?? t.attempts} of ${REVIEW_TRIES}` : `${statusWord(st)} · try ${Math.max(t.attempts, 1)} of ${REVIEW_TRIES}`;
    nodes.push({ id, col: 2, parent: runNode, status: st, label: plainTitle(t.title) || t.task_id, sub });
    const taskAgents = agents.filter((a) => a.taskId === t.task_id);
    const costs = taskAgents.map((a) => r.usage.agents[a.id]?.cost_usd ?? null);
    details[id] = {
      kind: "task",
      title: plainTitle(t.title) || t.task_id,
      status: st,
      reason: "",
      goal: t.title || t.task_id,
      now: st === "working" ? "Being built or reviewed now." : st === "not_started" ? "Waiting for its turn." : `${statusWord(st)}.`,
      last_result: rv ? `The reviewer ${rv.result === "pass" ? "passed" : "failed"} it on try ${rv.attempt ?? t.attempts} of ${REVIEW_TRIES}${rv.findings ? `, with ${plural(rv.findings, "finding")}` : ""}.` : "Not reviewed yet.",
      review: { attempt: Math.max(t.attempts, rv?.attempt ?? 0), of: REVIEW_TRIES, text: rv ? (rv.result === "pass" ? "passed" : "failed") : "not reviewed yet" },
      cost: costs.length && costs.every((c) => c != null) ? { usd: costs.reduce((s, c) => s + (c ?? 0), 0), estimated: true, cap: null } : null,
      turns: null,
      started_at: r.events.find((e) => e.task_id === t.task_id)?.ts ?? "",
      ended_at: "",
      technical: [
        ["Task id", t.task_id],
        ["Status", t.status],
        ["Branch", t.branch || "not recorded yet"],
        ["Owned files", t.owned_files.join(", ") || "none"],
        ["Depends on", t.depends_on.join(", ") || "none"],
      ],
      events: r.events.filter((e) => e.task_id === t.task_id).slice(-12).map(fmtEvent),
    };
    for (const a of taskAgents) agentNode(a, id, t);
  }
  return nodes;
}

// ---------- inbox ----------

/** The newest "the team is waiting" notice's deadline, while the run is open. */
function waitingUntil(r: RunData): string {
  if (!isRunning(r)) return "";
  const n = r.messages.filter((m) => m.type === "notify" && typeof m.body.wait_until === "string").at(-1);
  return n ? (n.body.wait_until as string) : "";
}

/** Your own open run, so the page can send it a message. */
function canMessage(i: RunInfo): boolean {
  return !i.practice && i.data.where === "interactive-current" && isRunning(i.data);
}

/** The agent's name as the map shows it, with its task: "the builder on “Add clamp”". */
function agentName(r: RunData, agentId: string): string {
  const start = r.events.find((e) => e.agent_id === agentId && e.event === "SubagentStart");
  if (!start) return "one agent";
  // The start event may not carry the task yet; a later event of the same agent does.
  const taskId = r.events.find((e) => e.agent_id === agentId && e.task_id)?.task_id ?? "";
  const task = r.tasks.find((t) => t.task_id === taskId);
  return `the ${role(start.agent_type).toLowerCase()}${task ? ` on ${q(plainTitle(task.title))}` : ""}`;
}

/** Who a message went to, as the map names them. */
function toName(r: RunData, m: MessageEvent): string {
  return m.to_role === "agent" && m.to_agent_id ? agentName(r, m.to_agent_id) : "the team lead";
}

/** An agent's acted-on line for the owner: no leading "notes:" label or message id, cut at a word. */
function plainActed(text: string, id: string): string {
  let s = text.trim();
  const wasCut = s.length >= 299;
  if (/^m-\d{8}T\d{6}Z-[0-9a-f]{6}$/.test(id)) {
    s = s.replace(new RegExp(`^[-*]?\\s*(?:\\*\\*[^*]{1,30}\\*\\*\\s*:?|[A-Za-z_ ]{1,20}:)?\\s*\\(?(?:Message\\s+)?${id}\\)?(?:\\s+from the owner(?:, for you)?)?\\s*[:.\u2014-]?\\s+`), "");
  }
  // Code marks mean nothing to the owner; a line the hook cut at 300 characters ends with "…".
  s = s.replace(/`/g, "");
  return wasCut ? cutWords(s, Math.min(s.length, 298)).replace(/([^…])$/, "$1…") : s;
}

/** Why a message never got where it was going, or what its report left out. */
function directionProblem(r: RunData, m: MessageEvent, state: OwnerState): string {
  const toAgent = m.to_role === "agent" && m.to_agent_id !== "";
  const finished = toAgent && r.events.some((e) => e.agent_id === m.to_agent_id && e.event === "SubagentStop");
  if (state === "sent") return finished ? "Not delivered: the agent finished first" : !isRunning(r) ? "Not delivered: the run ended first" : "";
  if (state === "delivered" && finished) return "Delivered. The agent's report didn't mention it";
  return "";
}

/** The owner's answers, stops and messages in one run, and how far each got. */
function decisionsOf(info: RunInfo): Decision[] {
  const r = info.data;
  return r.messages
    .filter((m) => m.type === "reply" || m.type === "stop_request" || (m.type === "direction" && m.from_role === "owner"))
    .map((m) => {
      const p = ownerProgress(r, m);
      let text: string;
      if (m.type === "direction") text = end(`You told ${toName(r, m)}: ${q(cut(typeof m.body.text === "string" ? m.body.text : "", 300))}`);
      else if (m.type === "stop_request") text = m.body.mode === "now" ? "You stopped the run now." : "You asked the team to stop after this step.";
      else {
        const asked = r.messages.find((x) => x.id === m.refers_to?.id);
        const summary = asked && typeof asked.body.summary === "string" ? q(asked.body.summary) : "a request";
        const d = m.body.decision;
        const own = typeof m.body.text === "string" && m.body.text ? `: ${cut(m.body.text, 120)}` : "";
        const isQuestion = asked?.type === "question";
        const choice = d === "approve" && isQuestion && typeof asked.body.default === "string" ? asked.body.default : d === "edit" && typeof m.body.edited === "string" ? m.body.edited : "";
        text = end(
          isQuestion && choice
            ? `You chose ${q(cut(choice, 120))} for ${summary}`
            : d === "approve"
              ? `You approved ${summary}`
              : d === "edit"
                ? `You approved ${summary} with a change${choice ? `: ${cut(choice, 120)}` : ""}`
                : d === "decline"
                  ? `You declined ${summary}${own}`
                  : `You answered ${summary}${own}`,
        );
      }
      const problem = m.type === "reply" ? replyProblem(r, m) : m.type === "direction" ? directionProblem(r, m, p.state) : "";
      return { id: m.id, run_id: info.id, run_name: info.name, ts: m.ts, text, ...p, acted_text: p.acted_text ? plainActed(p.acted_text, m.id) : "", to_name: m.type === "direction" ? toName(r, m) : "the team lead", problem };
    });
}

function inboxItems(info: RunInfo): InboxItem[] {
  const r = info.data;
  const base = {
    run_id: info.id,
    run_name: info.name,
    practice: info.practice,
    note: info.practice ? "Practice run, kept for reference. It has ended, so nothing waits on these answers." : "",
    answer: null as Answer | null,
    waiting_until: "",
  };
  const out: InboxItem[] = [];
  if (r.plan.status === "DRAFT" && r.tasks.length === 0 && r.plan.questions.length > 0 && !isRunning(r)) {
    const n = r.plan.questions.length;
    out.push({
      ...base,
      id: `plan:${info.id}`,
      who: "Planner",
      title: `${plural(n, "question")} before the team can build anything`,
      asked_at: r.events.filter((e) => e.event === "SubagentStop" && e.agent_type === "architect").at(-1)?.ts ?? r.run.ended_at,
      risk: riskFor("change_code"),
      action: `Answer the ${plural(n, "question")}, or accept the planner's proposals.`,
      why: "The goal left these choices open, so the planner asked instead of guessing.",
      what_changes: "The planner finishes the plan with your answers. Then a builder writes the code and the reviewer checks it.",
      undo: "Change your answer until a builder starts. After that, ask the team for a change.",
      if_not: "Nothing gets built for this run.",
      questions: r.plan.questions.map((text) => ({ text })),
    });
  }
  for (const t of r.tasks.filter((x) => x.status === "blocked")) {
    const rv = r.reviews[t.task_id];
    out.push({
      ...base,
      id: `blocked:${info.id}:${t.task_id}`,
      who: "Reviewer",
      title: `${q(plainTitle(t.title))} failed review ${REVIEW_TRIES} times`,
      asked_at: r.events.filter((e) => e.task_id === t.task_id).at(-1)?.ts ?? r.run.ended_at,
      risk: riskFor("change_code"),
      action: "Read why it failed, then tell the team what to do with this task.",
      why: `The builder couldn't make it pass review in ${REVIEW_TRIES} tries${rv?.findings ? ` (${plural(rv.findings, "finding")} on the last try)` : ""}, so the team stopped instead of guessing.`,
      what_changes: "The team follows your direction for this task only.",
      undo: "Send a new direction at any time; work already done stays in its branch.",
      if_not: "This task stays unfinished.",
      questions: [],
    });
  }
  if (info.broken && !info.practice) {
    out.push({
      ...base,
      id: `broken:${info.id}`,
      who: "Team lead",
      title: `${q(info.name)} broke: ${info.reason}`,
      asked_at: r.run.ended_at || r.events.at(-1)?.ts || r.run.started_at,
      risk: riskFor("spend"),
      action: "Look at what happened, then start the run again or leave it.",
      why: cap1(info.reason) + ".",
      what_changes: `Starting again begins a new run, which costs money (up to ${money(RUN_COST_CAP)}).`,
      undo: "A new run can be stopped at any time. Leaving it changes nothing.",
      if_not: "The work stays unfinished.",
      questions: [],
    });
  }
  for (const m of info.pending) {
    const b = m.body;
    const s = (k: string) => (typeof b[k] === "string" ? (b[k] as string) : "");
    out.push({
      ...base,
      id: `msg:${info.id}:${m.id}`,
      who: m.from_role === "agent" ? role(m.from_agent_type) : "Team lead",
      title: s("summary") || cut(s("text") || s("what"), 90) || "A request from the team",
      asked_at: m.ts,
      risk: riskFor(s("action"), b.risk),
      action: m.type === "review_request" ? s("what") || "Approve or decline." : s("text") || "Answer the question.",
      why: s("why") || "not recorded",
      what_changes: s("what_changes") || "not recorded",
      undo: s("undo") || "not recorded",
      if_not: "The team waits.",
      answer:
        !info.practice && r.where === "interactive-current" && isRunning(r)
          ? {
              run_id: info.id,
              request_id: m.id,
              kind: m.type === "review_request" ? "review_request" : "question",
              options: Array.isArray(b.options)
                ? b.options
                    .filter((o): o is Record<string, unknown> => typeof o === "object" && o !== null && typeof o.label === "string")
                    .map((o) => ({ label: o.label as string, effect: typeof o.effect === "string" ? o.effect : "" }))
                : [],
              default: s("default"),
            }
          : null,
      waiting_until: waitingUntil(r),
      questions: Array.isArray(b.options) ? b.options.filter((o): o is Record<string, unknown> => typeof o === "object" && o !== null).map((o) => ({ text: [o.label, o.effect].filter((x) => typeof x === "string" && x).join(": ") })) : [],
    });
  }
  return out;
}

// ---------- the view ----------

const STATUS_ORDER: Status[] = ["needs_you", "failed", "working", "stopped", "not_started", "passed"];

/**
 * Run names: the short name of the goal. Two different goals with the same short name use their
 * first task's title instead; runs of the very same goal are numbered "(run 1)", "(run 2)".
 */
function nameRuns(runs: RunData[]): Map<string, string> {
  const base = new Map(runs.map((r) => [r.run.run_id, shortName(r.run.goal, r.run.run_id)]));
  const goalsByName = new Map<string, Set<string>>();
  for (const r of runs) {
    const n = base.get(r.run.run_id) ?? "";
    goalsByName.set(n, (goalsByName.get(n) ?? new Set()).add(r.run.goal));
  }
  const firstGoal = new Map<string, string>();
  for (const r of [...runs].sort((a, b) => (a.run.started_at < b.run.started_at ? -1 : 1))) {
    const n = base.get(r.run.run_id) ?? "";
    if (!firstGoal.has(n)) firstGoal.set(n, r.run.goal);
    const title = r.tasks[0] ? plainTitle(r.tasks[0].title) : "";
    if ((goalsByName.get(n)?.size ?? 1) > 1 && r.run.goal !== firstGoal.get(n) && title) base.set(r.run.run_id, cap1(cut(title, 44)));
  }
  const out = new Map<string, string>();
  const oldestFirst = [...runs].sort((a, b) => (a.run.started_at < b.run.started_at ? -1 : 1));
  const seen = new Map<string, number>();
  const total = new Map<string, number>();
  for (const n of base.values()) total.set(n, (total.get(n) ?? 0) + 1);
  for (const r of oldestFirst) {
    const n = base.get(r.run.run_id) ?? r.run.run_id;
    const i = (seen.get(n) ?? 0) + 1;
    seen.set(n, i);
    out.set(r.run.run_id, (total.get(n) ?? 1) > 1 ? `${n} (run ${i})` : n);
  }
  return out;
}

/** One message or decision on the history page (dashboard/MESSAGES.md, "The history page"). */
export interface HistoryItem {
  id: string;
  ts: string;
  run_id: string;
  run_name: string;
  kind: "answer" | "message" | "stop";
  /** "the team lead", or "the builder on “Add clamp”". */
  to_name: string;
  text: string;
  /** For an answer: the question it answered. */
  question: { summary: string; text: string } | null;
  state: OwnerState;
  times: Partial<Record<OwnerState, string>>;
  acted_text: string;
  problem: string;
}

/** Everything you sent in your own runs, newest first: answers, messages and stops, nothing else. */
export function buildHistory(all: RunData[]): HistoryItem[] {
  return runInfos(all)
    .filter((i) => !i.practice)
    .flatMap((info) =>
      decisionsOf(info).map((d): HistoryItem => {
        const m = info.data.messages.find((x) => x.id === d.id);
        const asked = m?.type === "reply" ? info.data.messages.find((x) => x.id === m.refers_to?.id) : undefined;
        const str = (v: unknown) => (typeof v === "string" ? v : "");
        return {
          id: d.id,
          ts: d.ts,
          run_id: d.run_id,
          run_name: d.run_name,
          kind: m?.type === "reply" ? "answer" : m?.type === "stop_request" ? "stop" : "message",
          to_name: d.to_name,
          text: d.text,
          question: m?.type === "reply" ? { summary: str(asked?.body.summary) || "a request that is no longer in the log", text: str(asked?.body.text) || str(asked?.body.what) } : null,
          state: d.state,
          times: d.times,
          acted_text: d.acted_text,
          problem: d.problem,
        };
      }),
    )
    .sort((a, b) => (a.ts < b.ts ? 1 : a.ts > b.ts ? -1 : 0));
}

function runInfos(all: RunData[]): RunInfo[] {
  const names = nameRuns(all);
  return all.map((r) => {
    const practice = (r.run.source || "interactive") === "eval";
    // Once you stop a run and it has ended, its open requests no longer need you.
    const pending = !isRunning(r) && ownerStop(r) ? [] : pendingRequests(r);
    const c = classify(r, practice, pending);
    return {
      data: r,
      id: r.run.run_id,
      name: names.get(r.run.run_id) ?? r.run.run_id,
      practice,
      audit: r.run.project === "audit",
      ...c,
      cost: runCost(r),
      turns: runTurns(r),
      pending,
    };
  });
}

export function buildView(all: RunData[], opts: ViewOptions): View {
  const dayOf = opts.dayOf ?? localDay;
  const nowIso = opts.now.toISOString();
  const today = dayOf(nowIso);
  const infos = runInfos(all);

  const inSource = (i: RunInfo) => (opts.source === "eval" ? i.practice : !i.practice);
  const mine = infos.filter((i) => inSource(i) && !i.audit);
  const audits = infos.filter((i) => inSource(i) && i.audit);

  // "Broken now": broken, and no later run of the same goal has passed since.
  const brokenNow = (i: RunInfo, pool: RunInfo[]) =>
    i.broken && !pool.some((o) => o.data.run.goal === i.data.run.goal && o.data.run.started_at > i.data.run.started_at && o.status === "passed");

  const details: Record<string, Details> = {};
  const row = (i: RunInfo): RunRow => ({
    id: i.id,
    name: i.name,
    status: i.status,
    reason: i.reason,
    broken: brokenNow(i, mine.concat(audits)),
    started_at: i.data.run.started_at,
    ended_at: i.data.run.ended_at,
    cost: i.cost,
    turns: i.turns,
    map: buildRun(i, details),
    stop: {
      can: !i.practice && i.data.where === "interactive-current" && isRunning(i.data),
      can_now: !i.practice && i.data.where === "interactive-current" && isRunning(i.data) && Number.isInteger(i.data.run.pid),
      sent: (i.data.messages.filter((m) => m.type === "stop_request").at(-1)?.body.mode as "after_step" | "now" | undefined) ?? "",
    },
    can_message: canMessage(i),
  });
  const order = (a: RunInfo, b: RunInfo) =>
    STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status) || (a.data.run.started_at < b.data.run.started_at ? 1 : -1);
  const runs = [...mine].sort(order).map(row);
  const health = [...audits].sort(order).map(row);

  // Inbox: your runs only. Practice items are shown for reference.
  const interactive = infos.filter((i) => !i.practice);
  const inbox = interactive.flatMap((i) => (i.broken && !brokenNow(i, interactive) ? inboxItems({ ...i, broken: false }) : inboxItems(i)));
  const reference = opts.source === "eval" ? mine.flatMap(inboxItems) : [];
  inbox.sort((a, b) => (a.asked_at < b.asked_at ? 1 : -1));

  // Today in numbers.
  const todays = mine.filter((i) => dayOf(i.data.run.started_at) === today);
  const finished = todays.filter((i) => !isRunning(i.data));
  const allToday = infos.filter((i) => dayOf(i.data.run.started_at) === today);
  const costs = allToday.map((i) => i.cost);
  const known = costs.filter((c): c is Money => c !== null);
  const costToday: Money | null = known.length ? { usd: known.reduce((s, c) => s + c.usd, 0), estimated: known.some((c) => c.estimated), partial: known.some((c) => c.partial) } : null;
  const stats: Stats = {
    runs_today: todays.length,
    runs_earlier: mine.length - todays.length,
    passed_today: finished.filter((i) => i.status === "passed").length,
    finished_today: finished.length,
    failed_today: finished.filter((i) => i.status === "failed").length,
    cost_today: costToday,
    cost_not_recorded: costs.length - known.length,
    daily_cap: DAILY_CAP,
    cap_warning: costToday !== null && costToday.usd >= DAILY_CAP * DAILY_WARN_SHARE,
    waiting: inbox.length,
  };

  // The five-second summary.
  const broken = runs.filter((x) => x.broken);
  const earlierBroken = mine.filter((i) => i.broken && !brokenNow(i, mine));
  const brokenCard: Card = broken.length
    ? {
        status: "failed",
        line: broken.length === 1 ? "Something is broken." : `${broken.length} runs are broken.`,
        sentence: `${q(broken[0].name)}: ${broken[0].reason}.`,
        more: broken.map((x) => `${q(x.name)}: ${x.reason}.`).join(" "),
      }
    : {
        status: "passed",
        line: "Nothing is broken.",
        sentence: earlierBroken.length
          ? `${earlierBroken.length === 1 ? "One run" : `${earlierBroken.length} runs`} broke earlier; a later run of the same work passed.`
          : mine.length
            ? "Every run finished cleanly or is still going."
            : "No runs yet.",
        more: earlierBroken.map((i) => `${q(i.name)} broke: ${i.reason}. A later run of the same goal passed.`).join(" "),
      };
  const waitingCard: Card = inbox.length
    ? {
        status: "needs_you",
        line: inbox.length === 1 ? "1 thing needs you." : `${inbox.length} things need you.`,
        sentence: end(`${inbox[0].who}, ${q(inbox[0].run_name)}: ${inbox[0].title}`),
        more: inbox.map((x) => end(`${x.who}, ${q(x.run_name)}: ${x.title}`)).join(" "),
      }
    : {
        status: "passed",
        line: "Nothing needs you.",
        sentence: "No questions or approvals are waiting.",
        more:
          opts.source === "eval" && reference.length
            ? `${plural(reference.length, "practice item")} ${reference.length === 1 ? "is" : "are"} kept for reference. Practice runs never need you.`
            : "When the team needs an answer, a decision or your help, it shows in Needs you, with an alert.",
      };
  const live = mine.filter((i) => isRunning(i.data));
  const newest = [...mine].sort((a, b) => (a.data.run.started_at < b.data.run.started_at ? 1 : -1))[0];
  const workingCard: Card = live.length
    ? {
        status: "working",
        line: live.length === 1 ? `The team is working on ${q(live[0].name)}.` : `${live.length} runs are going.`,
        sentence: live.map((i) => details[`run:${i.id}`]?.now ?? "").join(" "),
        more: live.map((i) => `${q(i.name)}: ${details[`run:${i.id}`]?.now ?? ""}`).join(" "),
      }
    : {
        status: "not_started",
        line: "Nobody is working.",
        sentence: newest ? `The last run, ${q(newest.name)}, ${newest.status === "passed" ? "passed" : statusWord(newest.status).toLowerCase()}.` : "No runs yet.",
        more: newest ? `${q(newest.name)}: ${newest.reason}.` : "",
      };

  const activity = mine
    .flatMap(sentences)
    .sort((a, b) => (a.ts < b.ts ? 1 : -1))
    .slice(0, opts.activityLimit ?? 40);

  const alerts: Alert[] = [
    ...inbox.map((x) => ({ id: x.id, kind: "needs_you" as const, text: end(`Needs you: ${x.who}, ${q(x.run_name)}: ${x.title}`) })),
    ...interactive.filter((i) => brokenNow(i, interactive)).map((i) => ({ id: `broken:${i.id}`, kind: "broken" as const, text: `Broken: ${q(i.name)}: ${i.reason}.` })),
    // A hook that reports itself broken (deliver.sh when it can't read the message log), while the run is open.
    ...interactive
      .filter((i) => isRunning(i.data))
      .flatMap((i) => i.data.messages.filter((m) => m.type === "notify" && m.body.level === "broken" && typeof m.body.text === "string").slice(-1).map((m) => ({ i, m })))
      .map(({ i, m }) => ({ id: `broken:${m.id}`, kind: "broken" as const, text: end(`Broken: ${q(i.name)}: ${cutWords(m.body.text as string, 300)}`) })),
  ];
  if (stats.cap_warning && costToday)
    alerts.push({ id: `cap:${today}`, kind: "cap", text: `Today's cost is ${money(costToday.usd)}, ${Math.round((costToday.usd / DAILY_CAP) * 100)}% of the ${money(DAILY_CAP)} daily cap.` });

  const lastChange = infos
    .flatMap((i) => [i.data.events.at(-1)?.ts ?? "", i.data.messages.at(-1)?.ts ?? "", i.data.run.ended_at, i.data.run.started_at])
    .reduce((a, b) => (b > a ? b : a), "");

  return {
    source: opts.source,
    generated_at: nowIso,
    last_change: lastChange,
    counts: { interactive: infos.filter((i) => !i.practice).length, eval: infos.filter((i) => i.practice).length },
    summary: { broken: brokenCard, waiting: waitingCard, working: workingCard },
    stats,
    inbox,
    reference,
    runs,
    health,
    selected: (live[0] ?? newest)?.id ?? "",
    details,
    activity,
    alerts,
    decisions: mine
      .flatMap(decisionsOf)
      .sort((a, b) => (a.ts < b.ts ? 1 : -1))
      .slice(0, 20),
  };
}
