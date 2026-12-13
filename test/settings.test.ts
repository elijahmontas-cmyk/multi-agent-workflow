// Checks the permission rules in .claude/settings.json against sample commands. The matcher below
// is a model of Claude Code's Bash rule matching (a "*" matches any text, and a trailing " *" also
// matches the bare command), not Claude Code itself.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");
interface Hook {
  type: string;
  command: string;
  async?: boolean;
}
const settings = JSON.parse(readFileSync(join(root, ".claude/settings.json"), "utf8")) as {
  permissions: { allow: string[]; deny: string[] };
  hooks: Record<string, { matcher?: string; hooks: Hook[] }[]>;
};
const commandsOn = (event: string): Hook[] => (settings.hooks[event] ?? []).flatMap((m) => m.hooks);

function bashRule(rule: string): RegExp | null {
  const m = /^Bash\((.*)\)$/.exec(rule);
  if (!m) return null;
  const body = m[1].replace(/ \*$/, "\u0000");
  const re = body
    .split("*")
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
    .join(".*")
    .replace("\u0000", "(?: .*)?");
  return new RegExp(`^${re}$`, "s");
}

const denied = (cmd: string): boolean => settings.permissions.deny.some((r) => bashRule(r)?.test(cmd) ?? false);

test("no agent can merge a pull request through gh", () => {
  for (const cmd of [
    "gh pr merge",
    "gh pr merge 23",
    "gh pr merge 23 --squash --delete-branch",
    "gh -R elijahmontas-cmyk/multi-agent-workflow pr merge 23",
    "gh api -X PUT repos/elijahmontas-cmyk/multi-agent-workflow/pulls/23/merge",
    "gh api --method PUT /repos/o/r/pulls/23/merge -f merge_method=squash",
    "gh api graphql -f query='mutation { mergePullRequest(input: {pullRequestId: \"x\"}) { clientMutationId } }'",
  ]) {
    assert.ok(denied(cmd), `not denied: ${cmd}`);
  }
});

test("the merge deny rules sit next to the push deny and leave other gh commands alone", () => {
  assert.ok(denied("git push origin main"), "git push is no longer denied");
  for (const cmd of ["gh pr view 23", "gh pr create --fill", "gh pr list --state merged", "gh api repos/o/r/rulesets", "git status"]) {
    assert.ok(!denied(cmd), `denied by mistake: ${cmd}`);
  }
});

test("orchestration/README.md records why merging is denied", () => {
  const readme = readFileSync(join(root, "orchestration/README.md"), "utf8");
  const line = readme.split("\n").find((l) => l.includes("Bash(gh pr merge *)")) ?? "";
  assert.ok(line, "README doesn't mention the gh pr merge deny rule");
  assert.match(line, /owner merges/i);
});

test("the event log runs in the background on every event a run produces", () => {
  const events = ["SessionStart", "UserPromptSubmit", "PreToolUse", "PostToolUse", "PostToolUseFailure", "PermissionDenied",
    "Notification", "SubagentStart", "SubagentStop", "Stop", "StopFailure", "PreCompact", "SessionEnd"];
  for (const event of events) {
    const log = commandsOn(event).filter((h) => h.command.endsWith("/.claude/hooks/event-log.sh"));
    assert.equal(log.length, 1, `${event}: event-log.sh registered ${log.length} times`);
    assert.equal(log[0].async, true, `${event}: event-log.sh must be async, so it never slows or blocks a run`);
  }
  for (const event of ["PreToolUse", "PostToolUse"]) {
    const entry = settings.hooks[event].find((m) => m.hooks.some((h) => h.command.endsWith("event-log.sh")));
    assert.equal(entry?.matcher, "*", `${event}: event-log.sh must match every tool`);
  }
});

test("the run is opened and ended by a synchronous hook at session start and end", () => {
  for (const event of ["SessionStart", "SessionEnd"]) {
    const rec = commandsOn(event).filter((h) => h.command.endsWith("/.claude/hooks/run-record.sh --hook"));
    assert.equal(rec.length, 1, event);
    assert.notEqual(rec[0].async, true, `${event}: run.json must exist before the session's first tool call`);
  }
  assert.ok(settings.permissions.allow.includes("Bash(.claude/hooks/run-record.sh *)"));
});

test("usage.sh records cost and turns synchronously, inside the SessionEnd time limit", () => {
  for (const [event, timeout] of [["SubagentStop", 30], ["Stop", 30], ["SessionEnd", 10]] as const) {
    const u = commandsOn(event).filter((h) => h.command.endsWith("/.claude/hooks/usage.sh"));
    assert.equal(u.length, 1, `${event}: usage.sh registered ${u.length} times`);
    // Claude Code cancels async hooks still running when a -p session exits.
    assert.notEqual(u[0].async, true, `${event}: usage.sh must not be async`);
    assert.equal((u[0] as { timeout?: number }).timeout, timeout, event);
  }
});

test("deliver.sh hands the owner's decisions to the lead on PostToolUse and Stop, synchronously", () => {
  const post = commandsOn("PostToolUse").filter((h) => h.command.endsWith("/.claude/hooks/deliver.sh"));
  const stop = commandsOn("Stop").filter((h) => h.command.endsWith("/.claude/hooks/deliver.sh"));
  assert.equal(post.length, 1);
  assert.equal(stop.length, 1);
  for (const h of [...post, ...stop]) assert.notEqual(h.async, true, "an async hook's output is ignored");
  // The Stop hook waits for an answer: its timeout must outlast deliver.sh's default wait (1500 s).
  assert.ok(((stop[0] as { timeout?: number }).timeout ?? 600) > 1500);
  const entry = settings.hooks.PostToolUse.find((m) => m.hooks.some((h) => h.command.endsWith("deliver.sh")));
  assert.equal(entry?.matcher, "*");
  assert.ok(settings.permissions.allow.includes("Bash(.claude/hooks/message.sh *)"), "agents record questions with message.sh");
});
