import { test } from "node:test";
import assert from "node:assert/strict";
import { lastObservation, noteObservation, observeAfterAction, screenDigest } from "../src/agent/post-action-observation.js";

function fixture(frames: string[], fast = true) {
  let time = 0, reads = 0, current = true;
  const waits: number[] = [];
  const controller = new AbortController();
  const options = {
    fast, signal: controller.signal, current: () => current, now: () => time,
    wait: async (ms: number) => { waits.push(ms); time += ms; },
    read: async () => frames[reads++],
    usable: (f: string) => f !== "error",
    changed: (f: string) => f !== "old",
  };
  return { options, waits, controller, stop: () => { current = false; }, reads: () => reads };
}

test("fast mode returns new imagery after one 120ms wait, not after 600ms", async () => {
  const f = fixture(["new"]);
  assert.deepEqual(await observeAfterAction(f.options), { value: "new", early: true });
  assert.deepEqual(f.waits, [120]);
  assert.equal(f.reads(), 1);
});
test("unchanged first image uses the original settle delay and at most one more read", async () => {
  const f = fixture(["old", "new", "unused"]);
  assert.deepEqual(await observeAfterAction(f.options), { value: "new", early: false });
  assert.deepEqual(f.waits, [120, 480]);
  assert.equal(f.reads(), 2);
});
test("default mode performs only the original settled read", async () => {
  const f = fixture(["new"], false);
  assert.deepEqual(await observeAfterAction(f.options), { value: "new", early: false });
  assert.deepEqual(f.waits, [600]);
  assert.equal(f.reads(), 1);
});
test("failed read is returned without retry", async () => {
  const f = fixture(["error", "new"]);
  assert.deepEqual(await observeAfterAction(f.options), { value: "error", early: false });
  assert.equal(f.reads(), 1);
});
test("stop before observation performs no capture", async () => {
  const f = fixture(["new"]);
  f.stop();
  assert.equal(await observeAfterAction(f.options), null);
  assert.equal(f.reads(), 0);
});
test("stop during delay performs no capture", async () => {
  const f = fixture(["new"]);
  assert.equal(await observeAfterAction({ ...f.options, wait: async () => { f.controller.abort(); } }), null);
  assert.equal(f.reads(), 0);
});
test("session loss during capture discards the returned picture", async () => {
  const f = fixture(["new"]);
  assert.equal(await observeAfterAction({ ...f.options, read: async () => { f.stop(); return "new"; } }), null);
});
test("session loss between unchanged capture and fallback prevents another capture", async () => {
  const f = fixture(["old", "new"]);
  let waits = 0;
  assert.equal(await observeAfterAction({ ...f.options, wait: async (ms) => { await f.options.wait(ms); if (++waits === 2) f.stop(); } }), null);
  assert.equal(f.reads(), 1);
});
test("digests cannot leak between device sessions, including re-admission of the same bot", () => {
  const old = {}, next = {};
  noteObservation(old, "screen");
  assert.equal(lastObservation(old), screenDigest("screen"));
  assert.equal(lastObservation(next), undefined);
  assert.notEqual(lastObservation(old), "screen");
});
