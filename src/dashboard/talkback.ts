// The dashboard's ways to change what the team does: answering a request (POST /api/reply),
// stopping a run (POST /api/stop) and a free-form message to the team lead or one working agent (POST /api/direction,
// dashboard/MESSAGES.md "Free-form messages (phase 4)"). Each rule here is in docs/dashboard-safety.md:
// - 3, 4: the server checks Origin and the secret token before it calls these;
// - 5, 6: the only write is .claude/hooks/message.sh, started with execFile and a fixed argument
//   list, no shell; the owner's text goes in as JSON on standard input;
// - 7: "Stop now" signals only the process the run recorded itself, after checking it is still
//   that process and that it is claude; the page never sends a pid;
// - 8: an answer to a request that changed or moved on is refused (409), and nothing is written;
// - 9: a decision is recorded before anything else happens.
// Only your own (interactive) runs, in <repo>/orchestration: practice runs are watch-only.

import { execFile } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadRuns, type Locations, type MessageEvent, type RunData } from "./load.ts";
import { movedOn, newestOf, requestState } from "./messages.ts";

export const MESSAGE_SH = fileURLToPath(new URL("../../.claude/hooks/message.sh", import.meta.url));
const RUN_ID = /^\d{8}T\d{6}Z-[0-9a-f]{6}$/;
const DECISIONS = ["approve", "edit", "reply", "decline"] as const;
/** The longest message, in characters (dashboard/MESSAGES.md, `direction`). */
export const MESSAGE_MAX = 4000;
/** Claude Code's agent ids: letters, digits, dashes and underscores. */
const AGENT_ID = /^[A-Za-z0-9_-]{1,64}$/;

export interface Outcome {
  status: number;
  body: Record<string, unknown>;
}

const fail = (status: number, error: string): Outcome => ({ status, body: { ok: false, error } });

export interface TalkbackOptions extends Locations {
  /** The writer, for tests. Default: .claude/hooks/message.sh. */
  messageSh?: string;
  /** Sends the signal, for tests. Default: process.kill. */
  kill?: (pid: number, signal: NodeJS.Signals) => void;
  /** Reads ps for one pid, for tests. Default: runs ps. */
  ps?: (pid: number) => Promise<{ started: string; command: string } | null>;
}

function run(file: string, args: string[], input: string, env: NodeJS.ProcessEnv): Promise<{ code: number; out: string; err: string }> {
  return new Promise((done) => {
    const child = execFile(file, args, { env, timeout: 10_000, maxBuffer: 64 * 1024 }, (error, stdout, stderr) => {
      const code = error ? (typeof (error as { code?: unknown }).code === "number" ? ((error as { code: number }).code) : 1) : 0;
      done({ code, out: String(stdout).trim(), err: String(stderr).trim() });
    });
    child.stdin?.end(input);
  });
}

async function psOf(pid: number): Promise<{ started: string; command: string } | null> {
  const env = { ...process.env, LC_ALL: "C" };
  const a = await run("ps", ["-o", "lstart=", "-p", String(pid)], "", env);
  const b = await run("ps", ["-o", "comm=", "-p", String(pid)], "", env);
  if (a.code !== 0 || b.code !== 0 || !a.out || !b.out) return null;
  return { started: a.out, command: b.out };
}

const squash = (s: string) => s.replace(/\s+/g, " ").trim();

/** Your own run with this id, if it is the one in <repo>/orchestration. */
function ownRun(loc: Locations, runId: unknown): RunData | Outcome {
  if (typeof runId !== "string" || !RUN_ID.test(runId)) return fail(400, "run_id must be <yyyymmddThhmmssZ>-<6 hex>");
  const r = loadRuns(loc).find((x) => x.run.run_id === runId);
  if (!r) return fail(400, "no such run");
  if (r.where !== "interactive-current" || r.run.source !== "interactive") return fail(403, "practice runs and earlier runs are watch-only");
  if (r.run.ended_at) return fail(409, "the run has ended, so nothing can reach it now");
  return r;
}

export function createTalkback(opts: TalkbackOptions) {
  const loc: Locations = { repo: opts.repo, evalRuns: opts.evalRuns };
  const messageSh = opts.messageSh ?? MESSAGE_SH;
  const kill = opts.kill ?? ((pid: number, sig: NodeJS.Signals) => process.kill(pid, sig));
  const ps = opts.ps ?? psOf;
  const env = { ...process.env, CLAUDE_PROJECT_DIR: opts.repo };

  const write = async (type: string, event: Record<string, unknown>): Promise<string | Outcome> => {
    const r = await run(messageSh, [type], JSON.stringify(event), env);
    if (r.code !== 0 || !/^m-\d{8}T\d{6}Z-[0-9a-f]{6}$/.test(r.out)) return fail(500, `not recorded: ${r.err || "the writer failed"}`);
    return r.out;
  };

  /** POST /api/reply {run_id, request_id, decision, text?, edited?} */
  async function reply(input: Record<string, unknown>): Promise<Outcome> {
    const r = ownRun(loc, input.run_id);
    if (!("run" in r)) return r;
    const decision = input.decision;
    if (typeof decision !== "string" || !(DECISIONS as readonly string[]).includes(decision)) return fail(400, "decision must be approve, edit, reply or decline");
    const text = typeof input.text === "string" ? input.text : "";
    const edited = typeof input.edited === "string" ? input.edited : "";
    if (decision === "reply" && !text.trim()) return fail(400, "a reply needs your text");
    if (decision === "edit" && !edited.trim()) return fail(400, "an edit needs the changed text");
    const asked = r.messages.find((m) => m.id === input.request_id && (m.type === "question" || m.type === "review_request"));
    if (!asked) return fail(400, "no such request in this run");
    const newest = newestOf(r, asked.thread) as MessageEvent;
    const state = requestState(r, asked);
    if (state === "replaced") return fail(409, "Changed since you opened it: please look again.");
    if (state === "expired" || movedOn(r, newest)) return fail(409, "Expired: the task has moved on since this was asked.");
    if (state === "answered") return fail(409, "Already answered.");
    const id = await write("reply", {
      run_id: r.run.run_id,
      thread: newest.thread,
      task_id: newest.task_id,
      refers_to: { id: newest.id, revision: newest.body.revision ?? null, body_hash: newest.body.body_hash ?? "" },
      body: { decision, text, edited },
    });
    if (typeof id !== "string") return id;
    return { status: 200, body: { ok: true, recorded: id, said: "Recorded. It reaches the team lead at its next step." } };
  }

  /** POST /api/stop {run_id, mode, confirmed} */
  async function stop(input: Record<string, unknown>): Promise<Outcome> {
    if ("pid" in input) return fail(400, "the page never names a process");
    const r = ownRun(loc, input.run_id);
    if (!("run" in r)) return r;
    if (input.mode !== "after_step" && input.mode !== "now") return fail(400, "mode must be after_step or now");
    if (input.confirmed !== true) return fail(400, "a stop needs your confirmation");
    if (r.messages.some((m) => m.type === "stop_request" && m.body.mode === input.mode)) return fail(409, "That stop was already sent.");

    if (input.mode === "after_step") {
      const id = await write("stop_request", { run_id: r.run.run_id, body: { mode: "after_step", confirmed: true } });
      if (typeof id !== "string") return id;
      return { status: 200, body: { ok: true, recorded: id, said: "Recorded. The team lead gets it at its next step, finishes that step and ends the run." } };
    }

    // "now": check the recorded process before recording or sending anything.
    const runJson = join(opts.repo, "orchestration", "run.json");
    const rec = existsSync(runJson) ? (JSON.parse(readFileSync(runJson, "utf8")) as Record<string, unknown>) : {};
    const pid = rec.pid;
    if (rec.run_id !== r.run.run_id || !Number.isInteger(pid) || (pid as number) <= 1 || typeof rec.pid_started !== "string" || typeof rec.pid_command !== "string") {
      return fail(409, "This run didn't record its process, so it can't be stopped from here.");
    }
    const live = await ps(pid as number);
    if (!live) return fail(409, "The run's process is no longer running. Nothing was sent.");
    if (squash(live.started) !== squash(rec.pid_started as string) || live.command !== rec.pid_command) {
      return fail(409, "The run's process id now belongs to another process. Nothing was sent.");
    }
    if (basename(live.command) !== "claude") return fail(409, `The run's process is "${basename(live.command)}", not claude. Nothing was sent.`);

    const id = await write("stop_request", { run_id: r.run.run_id, body: { mode: "now", confirmed: true } });
    if (typeof id !== "string") return id;
    try {
      kill(pid as number, "SIGINT");
    } catch (e) {
      return { status: 500, body: { ok: false, recorded: id, error: `Recorded, but the signal failed: ${e instanceof Error ? e.message : String(e)}` } };
    }
    await write("delivered", { run_id: r.run.run_id, refers_to: { id, revision: null, body_hash: "" }, body: { to_agent_id: "", via: "SIGINT", pid: String(pid) } });
    return { status: 200, body: { ok: true, recorded: id, said: "Recorded, and the team was interrupted. Work in progress may be left unfinished." } };
  }

  /** POST /api/direction {run_id, text}: a message to the team lead of your open run. */
  async function direction(input: Record<string, unknown>): Promise<Outcome> {
    if ("to" in input) return fail(400, "name one agent with agent_id, or leave it out for the team lead");
    const agentId = input.agent_id === undefined || input.agent_id === "" ? "" : input.agent_id;
    if (typeof agentId !== "string" || (agentId && !AGENT_ID.test(agentId))) return fail(400, "agent_id is not an agent id");
    const r = ownRun(loc, input.run_id);
    if (!("run" in r)) return r.status === 409 ? fail(409, "This run has ended, so a message can't reach it.") : r;
    if (agentId) {
      // Only an agent the event log shows as working now: a SubagentStart and no SubagentStop.
      const seen = r.events.filter((e) => e.agent_id === agentId);
      if (!seen.some((e) => e.event === "SubagentStart")) return fail(400, "no such agent in this run");
      if (seen.some((e) => e.event === "SubagentStop")) return fail(409, "That agent has finished. Message the team lead instead.");
    }
    const text = typeof input.text === "string" ? input.text.trim() : "";
    if (!text) return fail(400, "Write a message first.");
    if (text.length > MESSAGE_MAX) return fail(400, `A message is at most ${MESSAGE_MAX} characters; this one has ${text.length}.`);
    const to = agentId ? { role: "agent", agent_id: agentId } : { role: "team" };
    const id = await write("direction", { run_id: r.run.run_id, to, body: { text } });
    if (typeof id !== "string") return id;
    return { status: 200, body: { ok: true, recorded: id, said: "Sent. Track it under Your messages and decisions." } };
  }

  return { reply, stop, direction };
}
