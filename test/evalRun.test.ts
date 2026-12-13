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

test("evals/run.sh saves the run's message log, Needs you questions included, with the run", { skip, timeout: 120000 }, () => {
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
  const logFile = join(out, "messages", `${runId}.jsonl`);
  assert.ok(existsSync(logFile), "the message log moved with the run");
  const events = readFileSync(logFile, "utf8").trim().split("\n").map((l) => JSON.parse(l) as { type: string; run_id: string; body: { summary: string } });
  assert.deepEqual(events.map((e) => [e.type, e.run_id, e.body.summary]), [["question", runId, "Cents or dollars?"]]);
  assert.equal(existsSync(join(root, "eval-runs", "team-copy", "orchestration", "messages")), false, "the next run starts clean");
});
