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
