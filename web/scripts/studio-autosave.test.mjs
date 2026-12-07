// The video editor's autosave (web/src/lib/studioAutosave.ts) and its friendly clock (web/src/lib/studioClock.ts):
// edits are written after a quiet moment, never on every keystroke, one save at a time, nothing lost on a failure.
import assert from "node:assert/strict";
import { test } from "node:test";
import { autosaver } from "../src/lib/studioAutosave.ts";
import { clock, length, position } from "../src/lib/studioClock.ts";

/** A fake clock and timer queue, so a minute of editing runs in a blink. */
function fakeTime() {
  let t = 0, seq = 0;
  const timers = new Map();
  const advance = async (ms) => {
    const end = t + ms;
    for (;;) {
      const next = [...timers.entries()].sort((a, b) => a[1].at - b[1].at)[0];
      if (!next || next[1].at > end) break;
      t = next[1].at; timers.delete(next[0]); next[1].fn();
      await new Promise(r => setImmediate(r));
    }
    t = end;
    await new Promise(r => setImmediate(r));
  };
  return { now: () => t, setTimer: (fn, ms) => { timers.set(++seq, { fn, at: t + ms }); return seq; }, clearTimer: id => timers.delete(id), advance };
}
function rig({ fail = () => false, slow = 0 } = {}) {
  const time = fakeTime();
  const saves = [], states = [];
  const saver = autosaver({
    delay: 1500, maxWait: 10_000, now: time.now, setTimer: time.setTimer, clearTimer: time.clearTimer,
    onState: (s) => states.push(s),
    save: (note) => new Promise((resolve, reject) => {
      saves.push({ at: time.now(), note });
      const done = () => fail(saves.length) ? reject(new Error("réseau")) : resolve();
      if (slow) time.setTimer(done, slow); else done();
    }),
  });
  return { saver, saves, states, time };
}

test("a burst of edits is saved once, 1.5 s after the last one", async () => {
  const { saver, saves, states, time } = rig();
  for (let i = 0; i < 20; i++) { saver.change(); await time.advance(100); }
  assert.equal(saves.length, 0, "nothing while typing");
  await time.advance(1500);
  assert.equal(saves.length, 1);
  assert.equal(saves[0].note, undefined, "an autosave is a draft");
  assert.equal(states.at(-1), "saved");
  assert.equal(saver.pending(), false);
  await time.advance(60_000);
  assert.equal(saves.length, 1, "no change, no save");
});

test("edits that never stop are still written every 10 s at most, not more", async () => {
  const { saver, saves, time } = rig();
  for (let i = 0; i < 300; i++) { saver.change(); await time.advance(200); } // a minute of dragging
  assert.ok(saves.length >= 5 && saves.length <= 7, `${saves.length} saves in a minute`);
  for (let i = 1; i < saves.length; i++) assert.ok(saves[i].at - saves[i - 1].at >= 10_000 - 1);
});

test("a change made while saving is written right after; never two saves at once", async () => {
  const { saver, saves, states, time } = rig({ slow: 800 });
  saver.change();
  await time.advance(1500);
  assert.equal(saves.length, 1);
  saver.change(); saver.change();
  await time.advance(800); // the first save ends
  assert.equal(saves.length, 1, "still one: the follow-up waits for a quiet moment");
  assert.equal(states.at(-1), "pending");
  await time.advance(1500 + 800);
  assert.equal(saves.length, 2);
  assert.equal(states.at(-1), "saved");
});

test("a failed save keeps the work pending, does not loop, and is retried by hand or by the next change", async () => {
  const { saver, saves, states, time } = rig({ fail: (n) => n === 1 });
  saver.change();
  await time.advance(1500);
  assert.equal(states.at(-1), "error");
  assert.equal(saver.pending(), true, "the work is still to save");
  await time.advance(60_000);
  assert.equal(saves.length, 1, "no retry storm");
  await saver.retry();
  assert.equal(saves.length, 2);
  assert.equal(states.at(-1), "saved");
  assert.equal(saver.pending(), false);
});

test("flush writes at once (leaving the page); keep writes a named version even with nothing pending", async () => {
  const { saver, saves, time } = rig();
  saver.change();
  await saver.flush();
  assert.equal(saves.length, 1);
  await time.advance(5000);
  assert.equal(saves.length, 1, "the timer was cancelled by the flush");
  await saver.keep("Avant la musique");
  assert.deepEqual(saves.map(s => s.note), [undefined, "Avant la musique"]);
  saver.change();
  saver.dispose();
  await time.advance(5000);
  assert.equal(saves.length, 2, "nothing after dispose");
});

test("the friendly clock: m:ss, tenths only when asked, hours from one hour, never ahead of the real moment", () => {
  assert.equal(clock(0), "0:00");
  assert.equal(clock(7.96), "0:07");
  assert.equal(clock(7.96, true), "0:07.9");
  assert.equal(clock(65), "1:05");
  assert.equal(clock(1.4, true), "0:01.4");
  assert.equal(clock(0.3, true), "0:00.3");
  assert.equal(clock(3600 + 2 * 60 + 9), "1:02:09");
  assert.equal(clock(-3), "0:00");
  assert.equal(clock(2.0000001, true), "0:02.0");
  assert.equal(clock(0.7 * 3, true), "0:02.1", "no floating-point drift");
  assert.equal(length(13), "0:13");
  assert.equal(length(12.96), "0:13");
  assert.equal(length(0.4), "0:01");
  assert.equal(length(0), "0:00");
  assert.deepEqual(position(1.48, 13, true), { text: "0:01.4", total: "0:13", exact: "00:00:01:12 / 00:00:13:00" });
  assert.equal(position(20, 13).text, "0:13", "never past the end");
});
