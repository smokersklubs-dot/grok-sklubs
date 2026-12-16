import { test } from "node:test";
import assert from "node:assert/strict";
import { createReading, type WordBox } from "../src/relay-reading-core.js";
import { readWords, textBoxes } from "../src/relay-reading-ocr.js";
import type { LivePicture } from "../src/relay-live-observation.js";

const word = { text: "Save", x: 2, y: 1, w: 40, h: 12 };
function fixture(owner: string, read?: (p: LivePicture, signal: AbortSignal) => Promise<WordBox[]>) {
  const events: Record<string, unknown>[] = [];
  const f = { allowed: true, session: {}, view: {}, now: 0, calls: 0, present: true, data: "one", seq: 1 };
  const r = createReading({
    owner, now: () => f.now, allowed: () => f.allowed,
    scope: b => b === "bot" ? { session: f.session, view: f.view } : null,
    frame: () => f.present ? { width: 120, height: 40, seq: f.seq, at: f.now, data: f.data } : null,
    read: async (p, signal) => { f.calls++; return read ? read(p, signal) : [word]; },
    send: m => events.push(m),
  });
  const probe = () => { r.message({ op: "probe", bot: "bot" }); return events.at(-1)?.id; };
  const start = () => r.message({ op: "start", id: probe() });
  return { f, r, events, start, probe };
}
test("a viewer cannot turn an old or foreign observation offer into consent", async () => {
  const a = fixture("owner"), b = fixture("other");
  const id = a.probe();
  b.probe(); b.r.message({ op: "start", id });
  a.f.session = {}; a.r.message({ op: "start", id });
  await Promise.all([a.r.tick(), b.r.tick()]);
  assert.equal(a.f.calls + b.f.calls, 0);
  assert.equal(a.r.active() || b.r.active(), false);
});
test("reading is explicit, deduplicated and bounded to 90 seconds", async () => {
  const { r, f, events, start } = fixture("one");
  await r.tick(); assert.equal(f.calls, 0);
  start(); await r.tick(); assert.equal(f.calls, 1);
  f.now = 1800; f.seq++; await r.tick(); assert.equal(f.calls, 1);
  f.data = "two"; f.seq++; f.now += 1300; await r.tick();
  assert.equal(f.calls, 2); assert.deepEqual(events.at(-1)?.words, [word]);
  f.now = 90_000; await r.tick(); assert.equal(r.active(), false);
});
test("a static display can start between keepalives without reading an old picture", async () => {
  const { r, f, events, probe } = fixture("static");
  const id = probe(); f.present = false; r.message({ op: "start", id });
  for (let i = 0; i < 10; i++) { f.now += 500; await r.tick(); }
  assert.equal(f.calls, 0); assert.equal(r.active(), true);
  f.present = true; f.seq++; await r.tick();
  assert.equal(events.at(-1)?.seq, 2); r.close();
});
test("one read at a time, late output never reaches a new image or view", async () => {
  let release!: () => void;
  const { r, f, start, events } = fixture("late", async () => { await new Promise<void>(resolve => { release = resolve; }); return [word]; });
  start(); const p = r.tick(); f.now = 1600; await r.tick(); assert.equal(f.calls, 1);
  f.data = "different"; release(); await p;
  assert.equal(events.some(e => e.state === "words"), false);
  f.view = {}; await r.tick(); assert.equal(r.active(), false);
});
test("revoked authorization discards OCR output and the socket cannot self-restart", async () => {
  const { r, f, start, events } = fixture("revoke");
  start(); const p = r.tick(); f.allowed = false; await p;
  assert.equal(events.at(-1)?.state, "expired"); f.allowed = true; await r.tick();
  assert.equal(r.active(), false); assert.ok(!events.some(m => m.words));
});
test("Stop cancels reading even with another viewer and releases the account limit", async () => {
  let cancelled = false;
  const a = fixture("same", (_, signal) => new Promise(resolve => signal.addEventListener("abort", () => { cancelled = true; resolve([word]); })));
  const b = fixture("same");
  a.start(); const p = a.r.tick(); b.start(); assert.equal(b.events.at(-1)?.state, "busy");
  a.r.message({ op: "stop" }); await p;
  assert.equal(cancelled, true); assert.ok(!a.events.some(m => m.words));
  b.f.now += 1100; b.start(); assert.equal(b.r.active(), true); b.r.close();
});
test("OCR text and geometry are bounded and invalid image data is rejected", async () => {
  const row = (x: number, conf: number) => ["5","1","1","1","1","1",x,1,40,12,conf,"Save"].join("\t");
  assert.deepEqual(textBoxes([row(2, 92), row(2, 23), row(99, 90)].join("\n"), 120, 40), [word]);
  assert.equal(textBoxes((row(2, 92) + "\n").repeat(300), 120, 40).length, 200);
  await assert.rejects(readWords({ data: "invalid", at: 1, seq: 1, width: 100, height: 30 }, new AbortController().signal));
});
