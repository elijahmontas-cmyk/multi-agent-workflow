// The states of the message log's events (dashboard/MESSAGES.md), from the events alone. Pure:
// used by the page's view and by the server before it records a decision. The delivery hook
// (.claude/hooks/deliver.sh) applies the same rules in jq; test/talkback.test.ts checks they agree.

import type { MessageEvent, RunData } from "./load.ts";

export type RequestState = "waiting" | "answered" | "expired" | "replaced";
export type OwnerState = "sent" | "delivered" | "read" | "acted_on";

const isRequest = (m: MessageEvent) => m.type === "question" || m.type === "review_request";

/** The newest revision of a thread's request (file order: a later line wins). */
export function newestOf(r: RunData, thread: string): MessageEvent | undefined {
  return r.messages.filter((m) => isRequest(m) && m.thread === thread).at(-1);
}

const bodyStr = (m: MessageEvent, k: string) => (typeof m.body[k] === "string" ? (m.body[k] as string) : "");
const bodyNum = (m: MessageEvent, k: string) => (typeof m.body[k] === "number" ? (m.body[k] as number) : null);

/** Rule 3: the task or the plan moved on since the request was asked. */
export function movedOn(r: RunData, m: MessageEvent): boolean {
  if (m.task_state.spec && r.plan.status && m.task_state.spec !== r.plan.status) return true;
  if (!m.task_id) return false;
  const t = r.tasks.find((x) => x.task_id === m.task_id);
  if (!t) return false;
  return t.status !== m.task_state.status || t.attempts !== m.task_state.attempts;
}

/** Rules 3 and 4: a reply counts only for the newest revision, decided under the same task_state. */
export function replyProblem(r: RunData, reply: MessageEvent): string {
  const asked = r.messages.find((m) => m.id === reply.refers_to?.id && isRequest(m));
  if (!asked) return "it answers a request that isn't in this run";
  const newest = newestOf(r, asked.thread);
  if (!newest || reply.refers_to?.body_hash !== bodyStr(newest, "body_hash") || reply.refers_to?.revision !== bodyNum(newest, "revision")) {
    return "the request changed after this answer was given";
  }
  const a = reply.task_state;
  const b = newest.task_state;
  if (a.status !== b.status || a.attempts !== b.attempts || a.spec !== b.spec) return "the task had moved on when this answer was given";
  return "";
}

export function requestState(r: RunData, m: MessageEvent): RequestState {
  const newest = newestOf(r, m.thread);
  if (newest && newest.id !== m.id) return "replaced";
  const answered = r.messages.some((x) => x.type === "reply" && !replyProblem(r, x) && r.messages.find((q) => q.id === x.refers_to?.id)?.thread === m.thread);
  if (answered) return "answered";
  return movedOn(r, m) ? "expired" : "waiting";
}

/** The newest revision of every thread with a request, in file order. */
export function requests(r: RunData): MessageEvent[] {
  const threads = [...new Set(r.messages.filter(isRequest).map((m) => m.thread))];
  return threads.map((t) => newestOf(r, t)).filter((m): m is MessageEvent => m !== undefined);
}

/** An owner event's progress: sent, then delivered, read and acted on, each with its time. */
export function ownerProgress(r: RunData, m: MessageEvent): { state: OwnerState; times: Partial<Record<OwnerState, string>>; acted_text: string } {
  const receipts = r.messages.filter((x) => x.refers_to?.id === m.id);
  const times: Partial<Record<OwnerState, string>> = { sent: m.ts };
  let state: OwnerState = "sent";
  let actedText = "";
  for (const k of ["delivered", "read", "acted_on"] as const) {
    const e = receipts.find((x) => x.type === k);
    if (!e) continue;
    times[k] = e.ts;
    state = k;
    if (k === "acted_on") actedText = bodyStr(e, "text");
  }
  return { state, times, acted_text: actedText };
}
