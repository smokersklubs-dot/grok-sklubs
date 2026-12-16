import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// Coupe-circuit du relecteur automatique (agent/reviewbreaker.ts).
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-breaker-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";

const { BREAKER_REFUSALS, noteOwnerAnswer, reviewerPaused, resetBreakers, pausedWhy } = await import("../src/agent/reviewbreaker.js");

test("after BREAKER_REFUSALS refusals in a row the reviewer pauses in that conversation only", () => {
  resetBreakers();
  const t0 = 1_000_000;
  for (let i = 1; i < BREAKER_REFUSALS; i++) assert.equal(noteOwnerAnswer("b1", 0, false, null, t0 + i), false);
  assert.equal(reviewerPaused("b1", 0, t0), false);
  assert.equal(noteOwnerAnswer("b1", 0, false, null, t0 + 10), true, "the refusal that trips it says so once");
  assert.equal(noteOwnerAnswer("b1", 0, false, null, t0 + 11), false, "and only once");
  assert.equal(reviewerPaused("b1", 0, t0), true);
  assert.equal(reviewerPaused("b1", 7, t0), false, "another conversation keeps its reviewer");
  assert.equal(reviewerPaused("b2", 0, t0), false, "another bot too");
});

test("a granted approval resets the count; the owner's next message lifts the pause", () => {
  resetBreakers();
  noteOwnerAnswer("b1", 0, false, null, 1); noteOwnerAnswer("b1", 0, false, null, 2);
  noteOwnerAnswer("b1", 0, true, null, 3);
  assert.equal(noteOwnerAnswer("b1", 0, false, null, 4), false, "count started again");
  noteOwnerAnswer("b1", 0, false, null, 5);
  assert.equal(noteOwnerAnswer("b1", 0, false, 6, 7), false, "the owner wrote between two refusals: not in a row");
  for (let i = 0; i < BREAKER_REFUSALS; i++) noteOwnerAnswer("b1", 0, false, 6, 10 + i);
  assert.equal(reviewerPaused("b1", 0, 5), true, "a message from before the pause does not lift it");
  assert.equal(reviewerPaused("b1", 0, 100), false, "a message after it does");
  assert.equal(reviewerPaused("b1", 0, null), false, "and it stays lifted");
});

test("the card's reason exists in every language", () => {
  for (const loc of ["fr", "en", "es", "de", "it", "pt", "zh", "ja", "ar", "hi"]) {
    const s = pausedWhy(loc);
    assert.match(s, new RegExp(String(BREAKER_REFUSALS)));
    if (loc !== "en") assert.notEqual(s, pausedWhy("en"), loc);
  }
});
