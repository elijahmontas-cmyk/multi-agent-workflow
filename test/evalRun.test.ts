// evals/run.sh, end to end, with a fake claude: a saved run keeps its message log
// (dashboard/MESSAGES.md, "Where messages live"). Runs on a temp copy of this repo, so the real
// evals/ folder and team copy are never touched.

import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL("..", import.meta.url));
const missing = ["git", "jq", "python3"].filter((c) => spawnSync(c, ["--version"]).status !== 0);
const skip = missing.length > 0 && `needs ${missing.join(", ")}`;

/** Runs evals/run.sh on a fake task in a temp copy of this repo; returns the saved run's folder. */
function runFake(opts: { message?: string } = {}): { root: string; out: string; runId: string } {
  const root = mkdtempSync(join(tmpdir(), "evalrun-"));
  const repo = join(root, "repo");
  mkdirSync(repo);
  // The repo as committed, with the working copies of run.sh and the hooks (so the test checks
  // what is being changed), plus one fake task, in a repository of its own.
  execFileSync("bash", ["-c", `git -C "${here}" archive HEAD | tar -x -C "${repo}" && cp "${here}/evals/run.sh" "${repo}/evals/run.sh" && cp "${here}"/.claude/hooks/*.sh "${repo}/.claude/hooks/"`]);
  const task = join(repo, "evals", "tasks", "fake");
  mkdirSync(task, { recursive: true });
  writeFileSync(join(task, "goal.txt"), "add nothing; this is a test\n");
  writeFileSync(join(task, "project.txt"), "subscriber-website\n");
  writeFileSync(join(task, "accept.test.ts"), 'import { test } from "node:test";\ntest("nothing", () => {});\n');
  if (opts.message) writeFileSync(join(task, "message.txt"), `${opts.message}\n`);
  execFileSync("bash", ["-c", "git init -q -b main && git add -A && git -c user.name=t -c user.email=t@localhost commit -qm base"], { cwd: repo });

  // The fake claude asks the owner one question, as the team lead does, then prints a result.
  const fake = join(root, "fake-claude.sh");
  writeFileSync(
    fake,
    `#!/bin/bash
.claude/hooks/message.sh question '{"body":{"summary":"Cents or dollars?","text":"Are amounts whole cents?","what_changes":"the plan","undo":"answer again"}}' >/dev/null || exit 1
echo '{"type":"result","subtype":"success","is_error":false,"num_turns":1,"total_cost_usd":0}'
`,
  );
  chmodSync(fake, 0o755);

  const r = spawnSync("bash", [join(repo, "evals", "run.sh"), "fake", "test"], {
    cwd: repo,
    encoding: "utf8",
    env: { ...process.env, CLAUDE_BIN: fake, EVAL_RUNS_DIR: join(root, "eval-runs"), CLAUDE_PROJECT_DIR: "" },
  });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const saved = readdirSync(join(repo, "evals", "runs")).filter((d) => d.endsWith("-fake"));
  assert.equal(saved.length, 1);
  const out = join(repo, "evals", "runs", saved[0]);
  const runId = (JSON.parse(readFileSync(join(out, "run.json"), "utf8")) as { run_id: string }).run_id;
  return { root, out, runId };
}

interface Ev {
  type: string;
  run_id: string;
  from: { role: string };
  to: { role: string };
  body: { summary?: string; text?: string };
}
const events = (out: string, runId: string): Ev[] =>
  readFileSync(join(out, "messages", `${runId}.jsonl`), "utf8").trim().split("\n").map((l) => JSON.parse(l) as Ev);

test("evals/run.sh saves the run's message log, Needs you questions included, with the run", { skip, timeout: 120000 }, () => {
  const { root, out, runId } = runFake();
  assert.ok(existsSync(join(out, "messages", `${runId}.jsonl`)), "the message log moved with the run");
  assert.deepEqual(events(out, runId).map((e) => [e.type, e.run_id, e.body.summary]), [["question", runId, "Cents or dollars?"]]);
  assert.equal(existsSync(join(root, "eval-runs", "team-copy", "orchestration", "messages")), false, "the next run starts clean");
});

test("a task's message.txt is recorded as the owner's message to the team lead before the team starts", { skip, timeout: 120000 }, () => {
  const { out, runId } = runFake({ message: 'Use one decimal place: "50.0%".' });
  const [first, second] = events(out, runId);
  assert.deepEqual([first.type, first.from, first.to, first.body.text], ["direction", { role: "owner" }, { role: "team" }, 'Use one decimal place: "50.0%".']);
  assert.equal(second.type, "question", "then the team's own events");
});
