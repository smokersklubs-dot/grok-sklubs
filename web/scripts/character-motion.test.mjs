// The characters' motion helpers (web/src/lib/characterMotion.ts): spring curves, the speaking level's attack and
// release, natural blink timing, the hand-over between two expressions and the one shared frame loop.
import { test } from "node:test";
import assert from "node:assert/strict";
import { SPRING, blinkPlan, carryKeyframes, envelope, onFrame, springEasing } from "../src/lib/characterMotion.ts";

const points = (easing) => /^linear\((.*)\)$/.exec(easing)[1].split(",").map((p) => Number(p.trim().split(/\s+/)[0]));

test("springs: a CSS linear() curve from 0 to 1, with follow-through when underdamped and none when critical", () => {
  const bouncy = springEasing({ stiffness: 260, damping: 14 });
  const v = points(bouncy.easing);
  assert.equal(v[0], 0);
  assert.equal(v.at(-1), 1);
  assert.ok(Math.max(...v) > 1.05, "overshoots: follow-through");
  assert.ok(bouncy.duration > 200 && bouncy.duration < 2000, `settles in a usable time (${bouncy.duration} ms)`);
  const critical = points(springEasing({ stiffness: 200, damping: 2 * Math.sqrt(200) }).easing);
  assert.ok(Math.max(...critical) <= 1.0005, "a critically damped spring never overshoots");
  for (let i = 1; i < critical.length; i++) assert.ok(critical[i] >= critical[i - 1] - 1e-9, "and only goes forward");
  // The presets are valid strings, short enough for an inline style.
  for (const s of Object.values(SPRING)) { assert.match(s.easing, /^linear\(0, .*1\)$/); assert.ok(s.easing.length < 900); }
});

test("speaking level: fast attack, softer release, frame-rate independent, and real silence closes the mouth", () => {
  let up = 0, t = 0;
  while (up < 0.9) { up = envelope(up, 1, 16, 30, 110); t += 16; }
  let down = 1, r = 0;
  while (down > 0.1) { down = envelope(down, 0, 16, 30, 110); r += 16; }
  assert.ok(t < r, `opens (${t} ms) faster than it closes (${r} ms)`);
  assert.ok(t <= 96 && r <= 320, "both stay quick enough to follow syllables");
  const twoSteps = envelope(envelope(0, 1, 8, 30, 110), 1, 8, 30, 110);
  assert.ok(Math.abs(twoSteps - envelope(0, 1, 16, 30, 110)) < 1e-9, "the same after two short frames as after one long one");
  let v = 1;
  for (let i = 0; i < 40; i++) v = envelope(v, 0, 16, 30, 110);
  assert.equal(v, 0, "snaps to exactly 0 once nearly silent");
  assert.equal(envelope(0.4, 0.4, 16, 30, 110), 0.4);
});

test("blinks: irregular intervals within human ranges, sometimes twice, quick to close and slower to open", () => {
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const plans = Array.from({ length: 2000 }, () => blinkPlan(rand));
  const delays = plans.map((p) => p.delay);
  assert.ok(Math.min(...delays) >= 1200 && Math.max(...delays) <= 9000, "between 1.2 and 9 s");
  const mean = delays.reduce((a, b) => a + b, 0) / delays.length;
  assert.ok(mean > 3000 && mean < 4800, `about every 3–5 s on average (${Math.round(mean)} ms)`);
  const sd = Math.sqrt(delays.reduce((a, d) => a + (d - mean) ** 2, 0) / delays.length);
  assert.ok(sd > 900, "not a metronome");
  const doubles = plans.filter((p) => p.double).length / plans.length;
  assert.ok(doubles > 0.08 && doubles < 0.25, `a double blink now and then (${(doubles * 100).toFixed(0)} %)`);
  for (const p of plans) {
    assert.ok(p.duration >= 110 && p.duration <= 200);
    assert.ok(p.closeAt > 0.25 && p.closeAt < 0.5, "the lid closes in the first third, then reopens more slowly");
  }
});

test("hand-over between expressions: starts exactly where the old motion was, ends at rest, anticipates by state", () => {
  const from = "matrix(1.02, 0, 0, 0.97, 0, -3.5)";
  for (const state of ["idle", "listening", "thinking", "working", "speaking", "waiting", "happy", "sleeping", "euphoric"]) {
    const k = carryKeyframes(from, state, 0.6, 1.44);
    assert.equal(k[0].transform, from, state);
    assert.equal(k.at(-1).transform, "none", state);
    assert.equal(k[0].offset, 0);
    assert.equal(k.at(-1).offset, 1);
  }
  const working = carryKeyframes("none", "working", 1, 1);
  assert.ok(working.length >= 3, "an anticipation pose before getting busy");
  assert.match(working[1].transform, /scale\(/);
  const calm = carryKeyframes("none", "sleeping", 1, 1);
  assert.equal(calm.length, 2, "falling asleep just settles");
});

test("one shared frame loop for every speaking character, stopped as soon as nobody needs it", () => {
  const queued = [];
  globalThis.requestAnimationFrame = (fn) => { queued.push(fn); return queued.length; };
  globalThis.cancelAnimationFrame = () => { queued.length = 0; };
  const seen = [];
  const a = onFrame((t, dt) => seen.push(["a", dt]));
  const b = onFrame(() => seen.push(["b"]));
  assert.equal(queued.length, 1, "one loop, not one per character");
  queued.shift()(1000);
  queued.shift()(1016);
  assert.deepEqual(seen.map((s) => s[0]), ["a", "b", "a", "b"]);
  assert.equal(seen[2][1], 16, "each listener gets the time since the last frame");
  a(); b();
  assert.equal(queued.length, 0, "no frame requested once the last one stops");
  delete globalThis.requestAnimationFrame;
  delete globalThis.cancelAnimationFrame;
});
