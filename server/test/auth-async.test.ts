import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// Load fix 5 (docs/CAPACITE.md, problème 5): sign-up and sign-in hash the password off the main thread (crypto.scrypt,
// same parameters as before), so ~50 ms of hashing no longer stops everyone else. Old hashes still verify, new ones
// verify with the old function too.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-authasync-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.DEFAULT_MODEL = "demo:demo";

const { hashPassword, verifyPassword, hashPasswordAsync, verifyPasswordAsync } = await import("../src/auth.js");

test("load fix 5: the async hash is the same scrypt: old and new hashes verify both ways, wrong passwords do not", async () => {
  const old = hashPassword("mot-de-passe-1");
  const fresh = await hashPasswordAsync("mot-de-passe-1");
  assert.match(fresh, /^scrypt\$[A-Za-z0-9+/=]+\$[A-Za-z0-9+/]{86}==$/);
  assert.equal(await verifyPasswordAsync("mot-de-passe-1", old), true);
  assert.equal(verifyPassword("mot-de-passe-1", fresh), true);
  assert.equal(await verifyPasswordAsync("mot-de-passe-2", old), false);
  assert.equal(await verifyPasswordAsync("x", "google$not-a-password"), false);
  assert.equal(await verifyPasswordAsync("x", "scrypt$$"), false);
});

test("load fix 5: hashing does not stop the event loop", async () => {
  const stored = hashPassword("mot-de-passe-1");
  let worst = 0, last = performance.now();
  const timer = setInterval(() => { const t = performance.now(); worst = Math.max(worst, t - last); last = t; }, 2);
  await Promise.all(Array.from({ length: 8 }, (_, i) => (i % 2 ? hashPasswordAsync(`p-${i}-long-enough`) : verifyPasswordAsync("mot-de-passe-1", stored))));
  clearInterval(timer);
  assert.ok(worst < 30, `longest stall while 8 passwords were hashed: ${worst.toFixed(1)} ms (one scryptSync alone is ~50 ms)`);
});
