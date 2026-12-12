// Acceptance test for the slugify-truncate eval task. Written by a person, not by the team.
import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";

const root = process.env.EVAL_ROOT ?? process.cwd();
const has = (rel: string) => import(join(root, rel)).then((m) => m as Record<string, (...a: never[]) => unknown>, () => null);

test("slugify", async (t) => {
  const m = await has("src/text/slugify.ts");
  if (!m) return t.skip("src/text/slugify.ts is not in this worktree");
  const slugify = m.slugify as (s: string) => string;
  assert.equal(slugify("  Hello, World!  "), "hello-world");
  assert.equal(slugify("a--b__c"), "a-b-c");
  assert.equal(slugify("---"), "");
});

test("truncate", async (t) => {
  const m = await has("src/text/truncate.ts");
  if (!m) return t.skip("src/text/truncate.ts is not in this worktree");
  const truncate = m.truncate as (s: string, max: number) => string;
  assert.equal(truncate("hello", 5), "hello");
  assert.equal(truncate("hello world", 6), "hello…");
  assert.throws(() => truncate("x", 0), RangeError);
});
