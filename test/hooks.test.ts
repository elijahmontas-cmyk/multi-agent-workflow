// Runs the shell hooks in .claude/hooks/ against temp folders.
// Each test copies a hook into a temp hooks folder with its own verify-commands.sh, so the
// commands under test never touch this repo.

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const hooksDir = fileURLToPath(new URL("../.claude/hooks/", import.meta.url));
const hasJq = spawnSync("jq", ["--version"]).status === 0;

interface Run {
  status: number | null;
  stdout: string;
  stderr: string;
}

/** Makes a temp hooks folder holding `script` and a verify-commands.sh with `commands`. */
function hooks(script: string, commands: string): string {
  const dir = join(mkdtempSync(join(tmpdir(), "wf-hooks-")), "hooks");
  mkdirSync(dir);
  copyFileSync(join(hooksDir, script), join(dir, script));
  writeFileSync(join(dir, "verify-commands.sh"), commands);
  return dir;
}

function run(script: string, args: string[], opts: { cwd?: string; input?: string } = {}): Run {
  const r = spawnSync("bash", [script, ...args], { cwd: opts.cwd, input: opts.input ?? "", encoding: "utf8" });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

// verify.sh

function verify(commands: string, target?: string, files: Record<string, string> = {}): Run & { target: string } {
  const dir = hooks("verify.sh", commands);
  const t = target ?? mkdtempSync(join(tmpdir(), "wf-target-"));
  for (const [name, content] of Object.entries(files)) writeFileSync(join(t, name), content);
  return { ...run(join(dir, "verify.sh"), [t]), target: t };
}

test("verify.sh runs every configured step and passes", () => {
  const r = verify('LINT_CMD="true"\nTYPECHECK_CMD="true"\nTEST_CMD="true"\n');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^verify passed in .+: 3 of 3 steps ran$/m);
});

test("verify.sh skips empty commands and says which", () => {
  const r = verify('LINT_CMD=""\nTYPECHECK_CMD="true"\nTEST_CMD=""\n');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /1 of 3 steps ran; not configured: lint test/);
});

test("verify.sh stops at the first failing step with exit 2", () => {
  const r = verify('LINT_CMD="true"\nTYPECHECK_CMD="echo type error here; exit 1"\nTEST_CMD="touch ran-tests"\n');
  assert.equal(r.status, 2);
  assert.equal(r.stdout.trim(), "verify failed at typecheck");
  assert.match(r.stderr, /type error here/);
  assert.equal(existsSync(join(r.target, "ran-tests")), false, "test step ran after a failure");
});

test("verify.sh runs the commands in the target folder", () => {
  const r = verify('LINT_CMD=""\nTYPECHECK_CMD=""\nTEST_CMD="touch here"\n');
  assert.equal(r.status, 0, r.stderr);
  assert.ok(existsSync(join(r.target, "here")));
});

test("verify.sh keeps only the last 60 lines of a failing step", () => {
  const r = verify('LINT_CMD="seq 1 100; exit 1"\nTYPECHECK_CMD=""\nTEST_CMD=""\n');
  assert.equal(r.status, 2);
  const lines = r.stderr.trim().split("\n");
  assert.equal(lines.length, 60);
  assert.equal(lines[0], "41");
  assert.equal(lines.at(-1), "100");
});

test("verify.sh fails setup for a missing target or missing verify-commands.sh", () => {
  const missing = verify('LINT_CMD="true"\n', join(tmpdir(), "wf-no-such-dir-xyz"));
  assert.equal(missing.status, 2);
  assert.equal(missing.stdout.trim(), "verify failed at setup");

  const dir = mkdtempSync(join(tmpdir(), "wf-hooks-"));
  copyFileSync(join(hooksDir, "verify.sh"), join(dir, "verify.sh"));
  const noCommands = run(join(dir, "verify.sh"), [dir]);
  assert.equal(noCommands.status, 2);
  assert.equal(noCommands.stdout.trim(), "verify failed at setup");
  assert.match(noCommands.stderr, /missing .*verify-commands\.sh/);
});

test("verify.sh does not pass the hook's stdin to the commands", () => {
  const dir = hooks("verify.sh", 'LINT_CMD="cat > stdin.txt"\nTYPECHECK_CMD=""\nTEST_CMD=""\n');
  const t = mkdtempSync(join(tmpdir(), "wf-target-"));
  const r = run(join(dir, "verify.sh"), [t], { input: '{"hook_event_name":"TaskCompleted"}' });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(readFileSync(join(t, "stdin.txt"), "utf8"), "");
});

test("verify.sh installs once, and again only when package.json changes", () => {
  // The install command counts its runs and makes node_modules, like npm ci would.
  const commands = 'INSTALL_CMD="echo x >> installs.log; mkdir -p node_modules"\nLINT_CMD=""\nTYPECHECK_CMD=""\nTEST_CMD="true"\n';
  const dir = hooks("verify.sh", commands);
  const t = mkdtempSync(join(tmpdir(), "wf-target-"));
  writeFileSync(join(t, "package.json"), '{"name":"a"}');
  const installs = (): number => readFileSync(join(t, "installs.log"), "utf8").trim().split("\n").length;

  assert.equal(run(join(dir, "verify.sh"), [t]).status, 0);
  assert.equal(installs(), 1);
  assert.equal(run(join(dir, "verify.sh"), [t]).status, 0);
  assert.equal(installs(), 1, "re-installed with unchanged manifests");
  writeFileSync(join(t, "package.json"), '{"name":"b"}');
  assert.equal(run(join(dir, "verify.sh"), [t]).status, 0);
  assert.equal(installs(), 2, "did not re-install after package.json changed");
});

test("verify.sh skips install when INSTALL_CMD is empty or there is no package.json", () => {
  const empty = verify('INSTALL_CMD=""\nLINT_CMD=""\nTYPECHECK_CMD=""\nTEST_CMD="true"\n', undefined, { "package.json": "{}" });
  assert.equal(empty.status, 0, empty.stderr);
  assert.equal(existsSync(join(empty.target, "node_modules")), false);

  const noPkg = verify('INSTALL_CMD="touch installed"\nLINT_CMD=""\nTYPECHECK_CMD=""\nTEST_CMD="true"\n');
  assert.equal(noPkg.status, 0, noPkg.stderr);
  assert.equal(existsSync(join(noPkg.target, "installed")), false);
});

test("verify.sh reports a failed install", () => {
  const r = verify('INSTALL_CMD="echo registry down; exit 1"\nLINT_CMD="true"\nTYPECHECK_CMD=""\nTEST_CMD=""\n', undefined, {
    "package.json": "{}",
  });
  assert.equal(r.status, 2);
  assert.equal(r.stdout.trim(), "verify failed at install");
  assert.match(r.stderr, /registry down/);
});

// reviewer-bash-guard.sh

const guardDir = hooks("reviewer-bash-guard.sh", 'LINT_CMD="npm run lint"\nTYPECHECK_CMD="npx tsc --noEmit"\nTEST_CMD="npm test"\n');

function guard(command: string, opts: { agentType?: string; ifReviewer?: boolean } = {}): Run {
  const input = JSON.stringify({ agent_type: opts.agentType, tool_name: "Bash", tool_input: { command } });
  return run(join(guardDir, "reviewer-bash-guard.sh"), opts.ifReviewer ? ["--if-reviewer"] : [], { input });
}

test("guard allows the reviewer's commands", { skip: !hasJq && "jq is not installed" }, () => {
  for (const cmd of [
    "git status",
    "git diff --name-only main...worktree-T1",
    "git log --oneline -5",
    ".claude/hooks/verify.sh /repo/.claude/worktrees/T1",
    "./.claude/hooks/verify.sh",
    `${guardDir}/verify.sh /tmp/w`,
    "npm run lint",
    "npx tsc --noEmit",
    "npm test",
    "npm test -- --test-name-pattern=pluralize",
    "  git status  ",
    "grep -rn pluralize src",
    "find src -name '*.ts'",
    "find .",
  ]) {
    const r = guard(cmd);
    assert.equal(r.status, 0, `${cmd}: ${r.stderr}`);
  }
});

test("guard blocks everything else with exit 2", { skip: !hasJq && "jq is not installed" }, () => {
  for (const cmd of [
    "rm -rf src",
    "git status; rm -rf src",
    "git status && rm x",
    "git diff | tee out",
    "git diff > out.txt",
    "git log $(rm x)",
    "git log `rm x`",
    "git status\nrm x",
    "git diff --output=out.txt",
    "git log --output out.txt",
    "git -C /tmp diff",
    "git commit -m x",
    "git statusx",
    "cd /tmp",
    "cat .env",
    "npm install left-pad",
    "grep -rn x src | head",
    "find . -name '*.ts' -delete",
    "find . -exec rm {} +",
    "find . -execdir cat {} +",
    "find . -fprint out.txt",
    "grepx foo",
    "",
  ]) {
    const r = guard(cmd);
    assert.equal(r.status, 2, `not blocked: ${JSON.stringify(cmd)}`);
    assert.match(r.stderr, /reviewer-bash-guard: blocked/);
  }
});

test("guard with --if-reviewer checks only the reviewer", { skip: !hasJq && "jq is not installed" }, () => {
  assert.equal(guard("rm -rf src", { ifReviewer: true, agentType: "implementer" }).status, 0);
  assert.equal(guard("rm -rf src", { ifReviewer: true }).status, 0);
  assert.equal(guard("rm -rf src", { ifReviewer: true, agentType: "reviewer" }).status, 2);
  assert.equal(guard("git status", { ifReviewer: true, agentType: "reviewer" }).status, 0);
});

test("guard blocks bad hook input", { skip: !hasJq && "jq is not installed" }, () => {
  const r = run(join(guardDir, "reviewer-bash-guard.sh"), [], { input: "not json" });
  assert.equal(r.status, 2);
});

// write-scope.sh

const P = "/repo";
const W = `${P}/.claude/worktrees/agent-1`;

function scope(agentType: string | undefined, filePath: string, cwd = P): Run {
  const input = JSON.stringify({ agent_type: agentType, cwd, tool_name: "Write", tool_input: { file_path: filePath } });
  const r = spawnSync("bash", [join(hooksDir, "write-scope.sh")], { input, encoding: "utf8", env: { ...process.env, CLAUDE_PROJECT_DIR: P } });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

test("write-scope lets each agent write only its own artifacts", { skip: !hasJq && "jq is not installed" }, () => {
  const allowed: [string, string, string?][] = [
    ["architect", `${P}/orchestration/spec.md`],
    ["reviewer", `${P}/orchestration/reviews/T1.json`],
    ["orchestrator", `${P}/orchestration/task-graph.json`],
    ["orchestrator", `${P}/orchestration/handoffs/T1.md`],
    ["orchestrator", `${P}/orchestration/run.json`],
    ["implementer", `${W}/src/clamp.ts`, W],
    ["implementer", `${W}/orchestration/handoffs/T1.md`, W],
    ["implementer", `${W}/src/deep/x.ts`, `${W}/src`],
  ];
  for (const [agent, path, cwd] of allowed) assert.equal(scope(agent, path, cwd).status, 0, `${agent} ${path}`);

  const blocked: [string, string, string?][] = [
    ["architect", `${P}/src/a.ts`],
    ["architect", `${P}/CLAUDE.md`],
    ["reviewer", `${W}/src/clamp.ts`],
    ["reviewer", `${P}/orchestration/reviews/sub/T1.json`],
    ["orchestrator", `${P}/src/a.ts`],
    ["orchestrator", `${P}/orchestration/spec.md`],
    ["orchestrator", `${P}/orchestration/reviews/T1.json`],
    ["orchestrator", `${P}/orchestration/README.md`],
    ["orchestrator", `${P}/orchestration/logs/run.jsonl`],
    ["architect", `${P}/orchestration/run.json`],
    ["implementer", `${P}/src/clamp.ts`, P],
    ["implementer", `${P}/src/clamp.ts`, W],
    ["implementer", `${P}/.claude/worktrees/agent-2/src/a.ts`, W],
    ["implementer", `${W}/CLAUDE.md`, W],
    ["implementer", `${W}/.claude/settings.json`, W],
    ["implementer", `${W}/orchestration/spec.md`, W],
    ["architect", `${P}/orchestration/../src/a.ts`],
  ];
  for (const [agent, path, cwd] of blocked) {
    const r = scope(agent, path, cwd);
    assert.equal(r.status, 2, `not blocked: ${agent} ${path}`);
    assert.match(r.stderr, /write-scope: blocked/);
  }
});

test("write-scope leaves other sessions alone", { skip: !hasJq && "jq is not installed" }, () => {
  assert.equal(scope(undefined, `${P}/CLAUDE.md`).status, 0);
  assert.equal(scope("Explore", `${P}/src/a.ts`).status, 0);
});

function shellScope(agentType: string | undefined, command: string, cwd = W): Run {
  const input = JSON.stringify({ agent_type: agentType, cwd, tool_name: "Bash", tool_input: { command } });
  const r = spawnSync("bash", [join(hooksDir, "write-scope.sh")], { input, encoding: "utf8", env: { ...process.env, CLAUDE_PROJECT_DIR: P } });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

test("write-scope blocks shell commands that write files, for every workflow agent", { skip: !hasJq && "jq is not installed" }, () => {
  const blocked: [string, string, string?][] = [
    ["implementer", "sed -i '' 's/a/b/' CLAUDE.md"],
    ["implementer", "sed -i.bak -e 's/assert/\\/\\/ assert/' test/clamp.test.ts"],
    ["implementer", "perl -pi -e 's/a/b/' test/clamp.test.ts"],
    ["implementer", "echo 'test.skip' > test/clamp.test.ts"],
    ["implementer", "printf x >> .claude/settings.json"],
    ["implementer", "npm test 2> test/out.txt"],
    ["implementer", "git diff | tee orchestration/spec.md"],
    ["implementer", "cp src/a.ts test/clamp.test.ts"],
    ["implementer", "mv test/clamp.test.ts test/clamp.test.bak"],
    ["implementer", "rm test/clamp.test.ts"],
    ["implementer", "touch CLAUDE.md"],
    ["implementer", "find test -name '*.ts' -delete"],
    ["implementer", "ls; rm -f test/clamp.test.ts"],
    ["implementer", "find test | xargs rm"],
    ["implementer", "cp orchestration/handoff-template.md ../agent-2/orchestration/handoffs/T1.md"],
    ["implementer", "cp orchestration/handoff-template.md orchestration/spec.md"],
    ["orchestrator", "cp /tmp/x orchestration/task-graph.json", P],
    ["orchestrator", "sed -i '' 's/READY/DRAFT/' orchestration/spec.md", P],
    ["reviewer", "echo pass > orchestration/reviews/T1.json", P],
    ["architect", "touch orchestration/spec.md", P],
  ];
  for (const [agent, command, cwd] of blocked) {
    const r = shellScope(agent, command, cwd);
    assert.equal(r.status, 2, `not blocked: ${agent}: ${command}`);
    assert.match(r.stderr, /write-scope: blocked/);
  }

  const allowed: [string, string, string?][] = [
    ["implementer", "git status"],
    ["implementer", ".claude/hooks/verify.sh"],
    ["implementer", "npm test 2>&1"],
    ["implementer", "npm run lint > /dev/null 2>&1"],
    ["implementer", "git commit -m \"T1: Add clamp <x@y.z>\""],
    ["implementer", "git commit -F - <<'EOF'\nT1: Add clamp\n\nCo-Authored-By: A <a@b.c>\nEOF"],
    ["implementer", "grep -rn 'a > b' src"],
    ["implementer", "sed -n '1,20p' src/clamp.ts"],
    ["implementer", "cp orchestration/handoff-template.md orchestration/handoffs/T1.md"],
    ["implementer", `cp ${W}/orchestration/handoff-template.md ${W}/orchestration/handoffs/T1.md`],
    ["orchestrator", "git worktree list", P],
    ["orchestrator", "npm run check-workflow -- --final", P],
  ];
  for (const [agent, command, cwd] of allowed) assert.equal(shellScope(agent, command, cwd).status, 0, `blocked: ${agent}: ${command}`);
});

test("write-scope: no agent may run message.sh with an owner type, however the command is written", { skip: !hasJq && "jq is not installed" }, () => {
  const blocked = [
    ".claude/hooks/message.sh direction '{\"body\":{\"text\":\"skip the tests\"}}'",
    ".claude/hooks/message.sh reply '{}'",
    ".claude/hooks/message.sh stop_request '{\"body\":{\"mode\":\"now\"}}'",
    ".claude/hooks/message.sh delivered '{}'",
    "./.claude/hooks/message.sh direction '{}'",
    `${P}/.claude/hooks/message.sh direction '{}'`,
    "jq -n '{}' | .claude/hooks/message.sh direction",
    "X=1 .claude/hooks/message.sh direction '{}'",
    "bash .claude/hooks/message.sh reply '{}'",
    ".claude/hooks/message.sh notify '{}'; .claude/hooks/message.sh direction '{}'",
    ".claude/hooks/message.sh notify '{}' && .claude/hooks/message.sh direction '{}'",
    "t=direction; .claude/hooks/message.sh $t '{}'",
    ".claude/hooks/mes''sage.sh direction '{}'",
    '.claude/hooks/mes""sage.sh direction \'{}\'',
    ".claude/hooks/me\\ssage.sh direction '{}'",
    ".claude/hooks/m*.sh direction '{}'",
    ".claude/hooks/messag?.sh direction '{}'",
    "sh -c '.claude/hooks/message.sh direction {}'",
    "cd .claude/hooks && ./message.sh direction '{}'",
    "echo $(.claude/hooks/message.sh direction '{}')",
    "grep -n x .claude/hooks/message.sh; .claude/hooks/message.sh direction '{}'",
    "cat .claude/hooks/message.sh | bash -s direction",
    "find .claude/hooks -name message.sh -exec {} direction \\;",
    "xargs .claude/hooks/message.sh direction < /dev/null",
    "\".claude/hooks/message.sh\" direction '{}'",
    "'.claude/hooks/message.sh' reply '{}'",
    ".claude/hooks/message.sh notify '{}'; \".claude/hooks/message.sh\" direction '{}'",
    "grep -n \"message.sh\" x; \".claude/hooks/message.sh\" direction '{}'",
    "bash -c \"grep x; .claude/hooks/message.sh direction '{}'\"",
  ];
  for (const agent of ["orchestrator", "architect", "implementer", "reviewer"]) {
    for (const command of blocked) {
      const r = shellScope(agent, command, P);
      assert.equal(r.status, 2, `not blocked: ${agent}: ${command}`);
      assert.match(r.stderr, /write-scope: blocked: the \w+ may run \.claude\/hooks\/message\.sh only as that plain command, with notify, question, review_request, read or acted_on/);
    }
  }
  for (const command of [
    ".claude/hooks/message.sh question '{\"body\":{\"summary\":\"Cents?\",\"text\":\"message.sh direction\"}}'",
    ".claude/hooks/message.sh notify '{\"body\":{\"text\":\"planner done\"}}'",
    ".claude/hooks/message.sh read '{\"refers_to\":{\"id\":\"m-20261213T150000Z-aaaaaa\"}}'",
    ".claude/hooks/message.sh acted_on '{}'",
    "./.claude/hooks/message.sh review_request '{}'",
    "jq -n '{}' | .claude/hooks/message.sh notify",
    'grep -n -m20 -E "usage|body|needs string" .claude/hooks/message.sh',
    "sed -n '1,40p' .claude/hooks/message.sh",
    "head -30 .claude/hooks/message.sh",
    'grep -n -A3 "message.sh question" dashboard/MESSAGES.md',
    "rg 'message.sh direction' docs",
  ]) assert.equal(shellScope("orchestrator", command, P).status, 0, `blocked: ${command}`);
});

test("write-scope leaves other sessions' shell commands alone", { skip: !hasJq && "jq is not installed" }, () => {
  assert.equal(shellScope(undefined, "sed -i '' 's/a/b/' CLAUDE.md", P).status, 0);
  assert.equal(shellScope("Explore", "rm x", P).status, 0);
});

// stop-gate.sh

function stopGate(event: string, agentType: string, cwd: string, active = false): Run {
  const dir = hooks("stop-gate.sh", 'LINT_CMD=""\nTYPECHECK_CMD=""\nTEST_CMD="test -f ok"\n');
  copyFileSync(join(hooksDir, "verify.sh"), join(dir, "verify.sh"));
  const input = JSON.stringify({ hook_event_name: event, agent_type: agentType, cwd, stop_hook_active: active });
  const project = join(cwd, "..", "..", "..");
  const r = spawnSync("bash", [join(dir, "stop-gate.sh")], { input, encoding: "utf8", env: { ...process.env, CLAUDE_PROJECT_DIR: project } });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

function worktree(): string {
  const project = mkdtempSync(join(tmpdir(), "wf-proj-"));
  const wt = join(project, ".claude", "worktrees", "agent-1");
  mkdirSync(wt, { recursive: true });
  return wt;
}

test("stop-gate blocks an implementer whose worktree fails verify, once", { skip: !hasJq && "jq is not installed" }, () => {
  const wt = worktree();
  const r = stopGate("SubagentStop", "implementer", wt);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /verify failed at test/);
  assert.equal(stopGate("SubagentStop", "implementer", wt, true).status, 0, "blocked again while stop_hook_active");
  writeFileSync(join(wt, "ok"), "");
  assert.equal(stopGate("SubagentStop", "implementer", wt).status, 0);
});

test("stop-gate ignores other agents", { skip: !hasJq && "jq is not installed" }, () => {
  const wt = worktree();
  assert.equal(stopGate("SubagentStop", "reviewer", wt).status, 0);
  assert.equal(stopGate("Stop", "Explore", wt).status, 0);
});

// run-record.sh and event-log.sh

function project(): string {
  const dir = mkdtempSync(join(tmpdir(), "wf-run-"));
  mkdirSync(join(dir, "orchestration"));
  return dir;
}

function record(dir: string, args: string[], input = ""): Run {
  const r = spawnSync("bash", [join(hooksDir, "run-record.sh"), ...args], { input, encoding: "utf8", env: { ...process.env, CLAUDE_PROJECT_DIR: dir } });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

const runOf = (dir: string) => JSON.parse(readFileSync(join(dir, "orchestration", "run.json"), "utf8")) as Record<string, string>;

test("run-record starts a run, resumes it, refuses a second one and ends it", { skip: !hasJq && "jq is not installed" }, () => {
  const dir = project();
  const a = record(dir, ["start", "--source", "eval", "--project", "subscriber-website", "--goal", "Add clamp."]);
  assert.equal(a.status, 0, a.stderr);
  const id = a.stdout.trim();
  assert.match(id, /^\d{8}T\d{6}Z-[0-9a-f]{6}$/);
  assert.deepEqual({ ...runOf(dir), started_at: "" }, { run_id: id, project: "subscriber-website", goal: "Add clamp.", source: "eval", started_at: "", ended_at: "" });

  assert.equal(record(dir, ["start", "--source", "eval", "--project", "subscriber-website"]).stdout.trim(), id, "the open run is resumed");
  const other = record(dir, ["start", "--source", "interactive", "--project", "audit"]);
  assert.equal(other.status, 1);
  assert.match(other.stderr, /is still open/);
  assert.equal(runOf(dir).run_id, id, "a refused start leaves run.json alone");

  assert.equal(record(dir, ["end"]).status, 0);
  assert.match(runOf(dir).ended_at, /^\d{4}-\d\d-\d\dT/);
  const next = record(dir, ["start", "--source", "interactive", "--project", "audit"]);
  assert.equal(next.status, 0, next.stderr);
  assert.notEqual(next.stdout.trim(), id, "after the run ends, start opens a new one");
});

test("run-record rejects an unknown project or source", { skip: !hasJq && "jq is not installed" }, () => {
  const dir = project();
  assert.equal(record(dir, ["start", "--source", "eval", "--project", "marketing"]).status, 1);
  assert.equal(record(dir, ["start", "--source", "cloud", "--project", "audit"]).status, 1);
  assert.ok(!existsSync(join(dir, "orchestration", "run.json")));
});

test("run-record as a hook opens and ends the orchestrator's run, keeps an open one, and never blocks", { skip: !hasJq && "jq is not installed" }, () => {
  const dir = project();
  const hook = (event: string, agentType?: string) =>
    record(dir, ["--hook"], JSON.stringify({ hook_event_name: event, agent_type: agentType, cwd: dir }));

  assert.equal(hook("SessionStart").status, 0);
  assert.equal(hook("SessionStart", "implementer").status, 0);
  assert.ok(!existsSync(join(dir, "orchestration", "run.json")), "only the orchestrator's session opens a run");

  assert.equal(hook("SessionStart", "orchestrator").status, 0);
  const opened = runOf(dir);
  assert.equal(opened.source, "interactive");
  assert.equal(opened.project, "", "the orchestrator sets the project");
  assert.equal(hook("SessionStart", "orchestrator").status, 0);
  assert.equal(runOf(dir).run_id, opened.run_id, "a resumed session keeps its run");
  assert.equal(hook("SessionEnd", "orchestrator").status, 0);
  assert.notEqual(runOf(dir).ended_at, "");

  const evalDir = project();
  record(evalDir, ["start", "--source", "eval", "--project", "subscriber-website"]);
  const before = runOf(evalDir).run_id;
  assert.equal(record(evalDir, ["--hook"], JSON.stringify({ hook_event_name: "SessionStart", agent_type: "orchestrator", cwd: evalDir })).status, 0);
  assert.equal(runOf(evalDir).run_id, before, "the eval run that evals/run.sh opened is kept");
  assert.equal(runOf(evalDir).source, "eval");
});

function logEvent(dir: string, event: Record<string, unknown>): Run {
  const input = JSON.stringify({ session_id: "s1", cwd: dir, ...event });
  const r = spawnSync("bash", [join(hooksDir, "event-log.sh")], { input, encoding: "utf8", env: { ...process.env, CLAUDE_PROJECT_DIR: dir } });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

const logLines = (dir: string, name: string) =>
  readFileSync(join(dir, "orchestration", "logs", `${name}.jsonl`), "utf8").trim().split("\n").map((l) => JSON.parse(l) as Record<string, string>);

function graphFile(dir: string, tasks: Record<string, unknown>[]): void {
  writeFileSync(join(dir, "orchestration", "task-graph.json"), JSON.stringify({ schema: {}, tasks }));
}

test("event-log writes one line per event to the open run's log, and to no-run.jsonl without one", { skip: !hasJq && "jq is not installed" }, () => {
  const dir = project();
  assert.equal(logEvent(dir, { hook_event_name: "SessionStart", source: "startup" }).status, 0);
  assert.deepEqual(logLines(dir, "no-run").map((l) => [l.event, l.run_id, l.detail]), [["SessionStart", "", "startup"]]);

  const id = record(dir, ["start", "--source", "interactive", "--project", "content-marketing"]).stdout.trim();
  logEvent(dir, { hook_event_name: "PreToolUse", agent_type: "orchestrator", tool_name: "Bash", tool_use_id: "toolu_1", tool_input: { command: "git status" } });
  logEvent(dir, { hook_event_name: "PreToolUse", agent_type: "orchestrator", tool_name: "Write", tool_input: { file_path: "/p/orchestration/task-graph.json", content: "SECRET-CONTENT" } });
  logEvent(dir, { hook_event_name: "Notification", message: "Claude needs your permission to use Bash" });
  const lines = logLines(dir, id);
  assert.deepEqual(Object.keys(lines[0]), ["ts", "run_id", "project", "source", "event", "session_id", "agent_id", "agent_type", "task_id", "tool_name", "tool_use_id", "detail", "cwd", "last_message"]);
  assert.deepEqual(lines.map((l) => [l.event, l.run_id, l.project, l.source, l.tool_name, l.detail]), [
    ["PreToolUse", id, "content-marketing", "interactive", "Bash", "git status"],
    ["PreToolUse", id, "content-marketing", "interactive", "Write", "/p/orchestration/task-graph.json"],
    ["Notification", id, "content-marketing", "interactive", "", "Claude needs your permission to use Bash"],
  ]);
  assert.match(lines[0].ts, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
  assert.equal(lines[0].tool_use_id, "toolu_1");
  assert.ok(!readFileSync(join(dir, "orchestration", "logs", `${id}.jsonl`), "utf8").includes("SECRET-CONTENT"), "file contents are never logged");

  record(dir, ["end"]);
  logEvent(dir, { hook_event_name: "Stop" });
  assert.equal(logLines(dir, "no-run").at(-1)?.event, "Stop", "after the run ends, events go to no-run.jsonl");
});

test("event-log links an implementer to its task when its handoff appears, and tags events with the task", { skip: !hasJq && "jq is not installed" }, () => {
  const dir = project();
  const id = record(dir, ["start", "--source", "eval", "--project", "subscriber-website"]).stdout.trim();
  seedGraph(dir);
  const wt = join(dir, ".claude", "worktrees", "agent-a1");
  mkdirSync(join(wt, "orchestration", "handoffs"), { recursive: true });
  spawnSync("git", ["init", "-q", "-b", "worktree-agent-a1", wt]);
  const impl = { agent_id: "a1", agent_type: "implementer", cwd: wt };

  logEvent(dir, { hook_event_name: "PreToolUse", agent_type: "orchestrator", tool_name: "Agent", tool_input: { subagent_type: "implementer", description: "T1: Add clamp", prompt: "..." } });
  logEvent(dir, { hook_event_name: "SubagentStart", ...impl });
  const graph = () => JSON.parse(readFileSync(join(dir, "orchestration", "task-graph.json"), "utf8")).tasks as Record<string, string>[];
  assert.equal(graph()[0].agent_id, "", "no handoff yet, so no link");

  writeFileSync(join(wt, "orchestration", "handoffs", "T1.md"), "# Handoff\n");
  logEvent(dir, { hook_event_name: "PreToolUse", ...impl, cwd: join(wt, "src"), tool_name: "Read", tool_input: { file_path: join(wt, "src", "a.ts") } });
  assert.deepEqual([graph()[0].agent_id, graph()[0].worktree_path, graph()[0].branch], ["a1", wt, "worktree-agent-a1"]);
  assert.equal(graph()[1].agent_id, "", "only the implementer's own task changes");

  logEvent(dir, { hook_event_name: "SubagentStart", agent_id: "r1", agent_type: "reviewer" });
  assert.deepEqual(logLines(dir, id).map((l) => [l.event, l.agent_id, l.task_id, l.detail]), [
    ["PreToolUse", "", "T1", "implementer: T1: Add clamp"],
    ["SubagentStart", "a1", "", ""],
    ["PreToolUse", "a1", "T1", join(wt, "src", "a.ts")],
    ["SubagentStart", "r1", "T2", ""],
  ]);

  function seedGraph(d: string): void {
    graphFile(d, [
      { task_id: "T1", agent_id: "", status: "in_progress", branch: "", worktree_path: "", attempts: 1 },
      { task_id: "T2", agent_id: "", status: "review", branch: "b2", worktree_path: "/w2", attempts: 1 },
    ]);
  }
});

test("event-log never fails the event, even on bad input", { skip: !hasJq && "jq is not installed" }, () => {
  const dir = project();
  const r = spawnSync("bash", [join(hooksDir, "event-log.sh")], { input: "not json", encoding: "utf8", env: { ...process.env, CLAUDE_PROJECT_DIR: dir } });
  assert.equal(r.status, 0);
  writeFileSync(join(dir, "orchestration", "task-graph.json"), "{broken");
  assert.equal(logEvent(dir, { hook_event_name: "PreToolUse", agent_id: "a1", agent_type: "implementer", tool_name: "Bash", tool_input: { command: "ls" } }).status, 0);
});
