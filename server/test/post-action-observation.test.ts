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

async function observe(session: object, frames = ["old", "new"], start = 0) {
  const f = fixture(frames);
  const result = await observeAfterAction({ ...f.options, session, now: () => start + f.options.now() });
  return { waits: f.waits, reads: f.reads(), result };
}

test("a burst of delayed updates probes three times then once per five actions, without repeating input", async () => {
  const session = {}, probes: number[] = [];
  let reads = 0;
  for (let i = 1; i <= 20; i++) {
    const { waits, reads: n, result } = await observe(session);
    if (waits[0] === 120) probes.push(i);
    assert.equal(waits.reduce((sum, ms) => sum + ms, 0), 600);
    assert.equal(result?.early, false);
    assert.equal(n, waits.length);
    reads += n;
  }
  assert.deepEqual(probes, [1, 2, 3, 8, 13, 18]);
  assert.equal(reads, 26);
});

test("a new session, a 15s idle gap or a successful periodic probe restores preview speed", async () => {
  const session = {};
  for (let i = 0; i < 3; i++) await observe(session);
  assert.deepEqual((await observe({}, ["new"])).waits, [120]);
  for (let i = 0; i < 4; i++) assert.deepEqual((await observe(session, ["new"])).waits, [600]);
  assert.equal((await observe(session, ["new"])).result?.early, true);
  for (let i = 0; i < 3; i++) assert.equal((await observe(session)).reads, 2);
  assert.deepEqual((await observe(session, ["new"], 15_000)).waits, [120]);
});

test("unusable previews and failed settled captures never count toward three consecutive misses", async () => {
  for (const frames of [["error"], ["old", "error"]]) {
    const session = {};
    for (let i = 0; i < 2; i++) await observe(session);
    assert.deepEqual((await observe(session, frames)).result, { value: "error", early: false });
    for (let i = 0; i < 3; i++) assert.equal((await observe(session)).reads, 2);
  }
});

test("Stop during cooldown discards the result and does not advance the next probe", async () => {
  const session = {};
  for (let i = 0; i < 3; i++) await observe(session);
  const f = fixture(["new"]);
  assert.equal(await observeAfterAction({ ...f.options, session, read: async () => {
    f.controller.abort();
    return "new";
  } }), null);
  assert.deepEqual(f.waits, [600]);
  for (let i = 0; i < 4; i++) assert.deepEqual((await observe(session, ["new"])).waits, [600]);
  assert.deepEqual((await observe(session, ["new"])).waits, [120]);
});

test("a superseded fallback cannot slow a later action in the same session", async () => {
  const session = {};
  for (let i = 0; i < 2; i++) await observe(session);
  const f = fixture(["old", "new"]);
  await observeAfterAction({ ...f.options, session, read: async () => {
    if (f.reads()) assert.equal((await observe(session, ["new"])).result?.early, true);
    return f.options.read();
  } });
  assert.equal(f.reads(), 2);
  assert.equal((await observe(session, ["new"])).result?.early, true);
});
