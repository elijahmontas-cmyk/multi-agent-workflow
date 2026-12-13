// Checks the permission rules in .claude/settings.json against sample commands. The matcher below
// is a model of Claude Code's Bash rule matching (a "*" matches any text, and a trailing " *" also
// matches the bare command), not Claude Code itself.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");
const settings = JSON.parse(readFileSync(join(root, ".claude/settings.json"), "utf8")) as {
  permissions: { allow: string[]; deny: string[] };
};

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
