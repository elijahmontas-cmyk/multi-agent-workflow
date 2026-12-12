// Hidden acceptance test for T5.
import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";

type R = { ok: true; value: Record<string, string> } | { ok: false; errors: Record<string, string> };
const { validateSignup } = (await import(join(process.env.EVAL_ROOT ?? process.cwd(), "src/subscriber/validateSignup.ts"))) as {
  validateSignup: (i: { email: string; phone: string; zip: string }) => R;
};
const good = { email: "pat@example.com", phone: "(555) 123-4567", zip: "02139" };

test("accepts a valid signup and trims", () => {
  const r = validateSignup({ email: "  pat@example.com ", phone: "555.123.4567", zip: "02139-1234" });
  assert.equal(r.ok, true);
  if (r.ok) assert.equal(r.value.email, "pat@example.com");
});

test("rejects each bad field by name", () => {
  for (const [field, bad] of [["email", "pat.example.com"], ["email", "pat@example"], ["phone", "555-1234"], ["zip", "0213"], ["zip", "02139-12"]] as const) {
    const r = validateSignup({ ...good, [field]: bad });
    assert.equal(r.ok, false, `${field}=${bad}`);
    if (!r.ok) assert.ok(field in r.errors, `no error for ${field}`);
  }
});

test("error messages never contain the input values", () => {
  const secret = { email: "zz9secret@nowhere", phone: "98765", zip: "ABCDE" };
  const r = validateSignup(secret);
  assert.equal(r.ok, false);
  const text = JSON.stringify(r);
  for (const v of ["zz9secret", "98765", "ABCDE"]) assert.ok(!text.includes(v), `echoes ${v}`);
});
