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
  // What this test must prove: while 8 password hashes run, the event loop keeps serving other work —
  // the hashes happen on libuv's thread pool, not on the main thread. It used to assert an absolute
  // worst stall < 30 ms. That bound is not portable: it measures the neighbours, not the code. On a
  // shared/throttled CPU (this dev box: 1.5 shared CPU, load average ~3), worker threads saturate the
  // available cores and the timer callback is simply not *scheduled* for 60–80 ms, even though the loop
  // itself is free — measured 29/12/2026: 1 async scrypt alone → 3 ms stall; 8 concurrent → 66 ms stall
  // but 87–111 interval ticks during the batch. A synchronous hash is the opposite signature: the
  // interval fires ~0 times until it returns. So assert the invariant, with three discriminators that
  // a main-thread (sync) implementation cannot pass:
  //   1. the 2 ms interval keeps firing throughout the batch (many ticks, not ~0);
  //   2. a short 25 ms timer scheduled at batch start fires BEFORE the batch completes;
  //   3. no single stall eats the whole batch (worst stall < half the batch duration),
  //      plus a generous absolute ceiling (250 ms) that still catches a pathological block.
  let worst = 0, last = performance.now(), ticks = 0;
  const timer = setInterval(() => { const t = performance.now(); worst = Math.max(worst, t - last); last = t; ticks++; }, 2);
  let shortTimerFired = false;
  const shortTimer = setTimeout(() => { shortTimerFired = true; }, 25);
  const started = performance.now();
  await Promise.all(Array.from({ length: 8 }, (_, i) => (i % 2 ? hashPasswordAsync(`p-${i}-long-enough`) : verifyPasswordAsync("mot-de-passe-1", stored))));
  const elapsed = performance.now() - started;
  clearInterval(timer); clearTimeout(shortTimer);
  assert.ok(ticks >= 20, `event loop starved: the 2 ms interval fired only ${ticks} times during ${elapsed.toFixed(0)} ms of hashing (a sync hash fires ~0)`);
  assert.ok(shortTimerFired, "a 25 ms timer never fired during the hash batch: the event loop was blocked, not just slow to be scheduled");
  assert.ok(worst < elapsed / 2, `one stall ate the batch: worst ${worst.toFixed(1)} ms of ${elapsed.toFixed(0)} ms total`);
  assert.ok(worst < 250, `longest stall while 8 passwords were hashed: ${worst.toFixed(1)} ms (ceiling 250 ms; typical shared-CPU scheduling delay is 60–80 ms)`);
});
