// Browser calls on iOS Safari (web/src/lib/callSettle.ts): the recognition there rarely marks a phrase final, so the
// call stayed on « T'écoute » and nothing reached the bot (21/12/2026). Words still « partial » after a silence count
// as said, once.
//
//   node --experimental-strip-types --no-warnings --test scripts/call-settle.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { PartialSettle, readResults, SETTLE_MS } from "../src/lib/callSettle.ts";

/** Fake clock: timers fire only when the test moves time forward. */
function clock() {
  let now = 0, id = 0;
  const due = new Map();
  return {
    timers: { set: (fn, ms) => { due.set(++id, { at: now + ms, fn }); return id; }, clear: (i) => { due.delete(i); } },
    advance(ms) { now += ms; for (const [i, t] of [...due]) if (t.at <= now) { due.delete(i); t.fn(); } },
  };
}
/** One recognition event the way Safari sends it: the whole phrase so far, never final. */
const safari = (text, isFinal = false) => { const r = [{ transcript: text }]; r.isFinal = isFinal; return { resultIndex: 0, results: [r] }; };

test("Safari-style recognition (never final): the phrase is said once, after the silence", () => {
  const c = clock(), said = [];
  const s = new PartialSettle((t) => said.push(t), SETTLE_MS, c.timers);
  for (const words of ["Bonjour", "Bonjour Juno", "Bonjour Juno tu m'entends"]) {
    const { finals, partial } = readResults(safari(words));
    assert.deepEqual(finals, []);
    s.settle(partial);
    c.advance(300);
  }
  assert.deepEqual(said, [], "still talking: nothing sent yet");
  c.advance(SETTLE_MS);
  assert.deepEqual(said, ["Bonjour Juno tu m'entends"]);
  c.advance(10_000);
  assert.equal(said.length, 1, "sent once");
});

test("Chrome-style recognition (final results): no extra phrase from the silence rule", () => {
  const c = clock(), said = [];
  const s = new PartialSettle((t) => said.push(t), SETTLE_MS, c.timers);
  s.settle(readResults(safari("Bonjour")).partial);
  const { finals, partial } = readResults(safari("Bonjour Juno", true));
  assert.deepEqual(finals, ["Bonjour Juno"]);
  s.settle(partial);
  c.advance(SETTLE_MS * 3);
  assert.deepEqual(said, [], "the final result was the phrase; nothing doubled");
});

test("hanging up or muting during the silence sends nothing", () => {
  const c = clock(), said = [];
  const s = new PartialSettle((t) => said.push(t), SETTLE_MS, c.timers);
  s.settle("Annule ça");
  c.advance(SETTLE_MS - 100);
  s.stop();
  c.advance(SETTLE_MS);
  assert.deepEqual(said, []);
});

test("the silence is short enough for a call and long enough for a pause between words", () => {
  assert.ok(SETTLE_MS >= 800 && SETTLE_MS <= 2000, String(SETTLE_MS));
});
