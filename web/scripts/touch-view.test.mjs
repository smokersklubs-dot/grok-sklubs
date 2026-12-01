// The bot's screen with a finger, the pure parts: zoom and pan (lib/touchView.ts), the gesture recognizer, the phone
// keyboard's value diff (lib/phoneKeyboard.ts), the keyboard's inset (lib/fullView.ts), the delay's median (lib/latency.ts).
// The same behaviour in a real browser: web/scripts/touch-screen.test.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { FIT, GestureRecognizer, HOLD_MS, LONG_MS, centreOn, clampView, clientToRemote, dragToWheel, fitRect, fromRemote, maxZoom, realZoom, toRemote, zoomAt } from "../src/lib/touchView.ts";
import { SENTINEL, diffInput, needsReset } from "../src/lib/phoneKeyboard.ts";
import { keyboardInset } from "../src/lib/fullView.ts";
import { medianOf } from "../src/lib/latency.ts";

const box = { w: 390, h: 600 };
const pic = fitRect(box, 1280, 800); // 390 × 243.75, centred vertically

test("fit, real size and the largest zoom", () => {
  assert.deepEqual(pic, { x: 0, y: (600 - 243.75) / 2, w: 390, h: 243.75 });
  assert.ok(Math.abs(realZoom(pic, 1280) - 1280 / 390) < 1e-9);
  assert.equal(maxZoom(pic, 1280), 2 * 1280 / 390);
  assert.equal(maxZoom(fitRect({ w: 1600, h: 1000 }, 1280, 800), 1280), 4, "at least ×4");
});

test("a box point maps to its remote pixel and back, at any zoom and pan", () => {
  for (const v of [FIT, { z: 2, tx: -100, ty: -250 }, { z: 3.3, tx: -700, ty: -500 }]) {
    for (const r of [{ x: 0, y: 0 }, { x: 640, y: 400 }, { x: 1279, y: 799 }, { x: 137, y: 611 }]) {
      const p = fromRemote(r, v, pic, 1280, 800);
      assert.deepEqual(toRemote(p, v, pic, 1280, 800), r, `zoom ${v.z}: ${r.x},${r.y}`);
    }
  }
  assert.equal(toRemote({ x: 10, y: 20 }, FIT, pic, 1280, 800), null, "the letterbox is outside the picture");
  assert.deepEqual(clientToRemote(50, 70, { x: 10, y: 20, w: 640, h: 400 }, 1280, 800), { x: 80, y: 100 });
  assert.equal(clientToRemote(5, 70, { x: 10, y: 20, w: 640, h: 400 }, 1280, 800), null);
});

test("zooming keeps the point under the fingers; the view never leaves the picture's edges and never goes under ×1", () => {
  const v = zoomAt(FIT, 2, 100, 300);
  assert.deepEqual(v, { z: 2, tx: -100, ty: -300 });
  const before = toRemote({ x: 100, y: 300 }, FIT, pic, 1280, 800), after = toRemote({ x: 100, y: 300 }, v, pic, 1280, 800);
  assert.deepEqual(after, before, "same remote pixel under the finger");
  const zMax = maxZoom(pic, 1280);
  assert.deepEqual(clampView({ z: 0.5, tx: 40, ty: 40 }, box, pic, zMax), FIT);
  const far = clampView({ z: 2, tx: 500, ty: 500 }, box, pic, zMax);
  assert.equal(far.tx, 0, "left edge stays at the box's left");
  assert.equal(far.ty, (600 - 243.75 * 2) / 2 - pic.y * 2, "a picture shorter than the box stays centred");
  const right = clampView({ z: 2, tx: -5000, ty: 0 }, box, pic, zMax);
  assert.equal(right.tx, 390 - 390 * 2, "right edge stays at the box's right");
  assert.equal(clampView({ z: 99, tx: 0, ty: 0 }, box, pic, zMax).z, zMax);
  const c = centreOn(2.5, 1000, 600, box, pic, 1280, 800, zMax);
  const mid = toRemote({ x: 195, y: 300 }, c, pic, 1280, 800);
  assert.ok(Math.abs(mid.x - 1000) <= 1, "centred on the pixel across");
  assert.deepEqual(c, clampView(c, box, pic, zMax), "down the edges win: the picture never leaves the box's edges");
});

const g = () => new GestureRecognizer();
const kinds = (out) => out.map((o) => o.t);

test("one finger: tap, double tap, hold then long press, drag", () => {
  let r = g();
  assert.deepEqual(kinds(r.down(1, 100, 100, 0)), ["press"]);
  assert.equal(r.nextTick(), HOLD_MS);
  assert.deepEqual(r.up(1, 102, 101, 90).map((o) => o.t === "tap" ? `tap${o.n}` : o.t), ["tap1", "end"]);
  r.down(2, 104, 99, 200);
  assert.equal(r.up(2, 104, 99, 260)[0].n, 2, "second tap within 320 ms and 36 px");
  r.down(3, 104, 99, 300);
  assert.equal(r.up(3, 104, 99, 340)[0].n, 1, "a third tap starts again");
  r = g();
  r.down(1, 50, 50, 0);
  assert.deepEqual(kinds(r.tick(HOLD_MS)), ["hold"]);
  assert.equal(r.nextTick(), LONG_MS);
  assert.deepEqual(kinds(r.tick(LONG_MS)), ["longpress"]);
  assert.deepEqual(kinds(r.move(1, 90, 90, 700)), [], "moving after a long press does nothing");
  assert.deepEqual(kinds(r.up(1, 90, 90, 800)), ["end"], "no tap after a long press");
  r = g();
  r.down(1, 50, 50, 0);
  assert.deepEqual(r.move(1, 55, 54, 10), [], "inside the slop");
  const d = r.move(1, 50, 70, 20);
  assert.deepEqual(d, [{ t: "drag", x: 50, y: 70, dx: 0, dy: 20, first: true }]);
  assert.deepEqual(r.move(1, 50, 80, 30), [{ t: "drag", x: 50, y: 80, dx: 0, dy: 10, first: false }]);
  assert.deepEqual(r.tick(LONG_MS + 10), [], "no long press once dragging");
  assert.deepEqual(kinds(r.up(1, 50, 80, 900)), ["end"]);
});

test("two fingers: pinch, two-finger drag, two-finger tap; a third finger is ignored", () => {
  let r = g();
  r.down(1, 100, 100, 0); r.down(2, 200, 100, 5);
  const p = r.move(2, 240, 100, 20);
  assert.equal(p[0].t, "pinch");
  assert.ok(Math.abs(p[0].scale - 140 / 100) < 1e-9);
  assert.equal(r.move(1, 100, 130, 30)[0].t, "pinch", "stays a pinch (with its pan)");
  assert.deepEqual(kinds(r.up(1, 100, 130, 40)), []);
  assert.deepEqual(kinds(r.up(2, 240, 100, 50)), ["end"]);
  r = g();
  r.down(1, 100, 100, 0); r.down(2, 160, 100, 5);
  r.move(1, 100, 80, 10);
  const d = r.move(2, 160, 80, 12);
  assert.equal(d[0].t, "twodrag");
  assert.equal(d[0].dy, -20, "the whole move since the two fingers came down");
  r.up(1, 0, 0, 20); r.up(2, 0, 0, 30);
  r = g();
  r.down(1, 100, 100, 0); r.down(2, 140, 100, 10);
  assert.deepEqual(kinds(r.up(1, 100, 100, 120)), ["twotap"]);
  assert.deepEqual(kinds(r.up(2, 140, 100, 130)), ["end"]);
  r = g();
  r.down(1, 0, 0, 0); r.down(2, 50, 0, 0);
  assert.deepEqual(kinds(r.down(3, 99, 0, 0)), ["end"], "a third finger ends the gesture");
  assert.deepEqual(r.move(1, 30, 30, 10), []);
  r.up(1, 0, 0, 20); r.up(2, 0, 0, 20);
  assert.deepEqual(kinds(r.up(3, 0, 0, 20)), ["end"]);
  assert.equal(r.active(), false);
});

test("a finger drag turns the wheel the other way (the page follows the finger)", () => {
  assert.deepEqual(dragToWheel(0, -20), { dx: -0, dy: 50 });
  assert.deepEqual(dragToWheel(10, 0), { dx: -25, dy: -0 });
});

test("the phone keyboard: the field's change becomes keys (Android composition, autocorrect, Backspace past the start, Enter)", () => {
  assert.deepEqual(diffInput(SENTINEL, SENTINEL + "B"), [{ kind: "text", text: "B" }]);
  assert.deepEqual(diffInput(SENTINEL + "teh", SENTINEL + "the "), [{ kind: "key", key: "Backspace" }, { kind: "key", key: "Backspace" }, { kind: "text", text: "he " }], "autocorrect: only what differs");
  assert.deepEqual(diffInput(SENTINEL, SENTINEL.slice(1)), [{ kind: "key", key: "Backspace" }], "Backspace on an empty field still reaches the remote");
  assert.deepEqual(diffInput(SENTINEL + "a", SENTINEL + "a\nb"), [{ kind: "key", key: "Enter" }, { kind: "text", text: "b" }]);
  assert.deepEqual(diffInput(SENTINEL + "x", SENTINEL + "x"), []);
  assert.equal(needsReset(SENTINEL + "word", false), false, "a word stays (autocorrect needs it)");
  assert.equal(needsReset(SENTINEL.slice(1), false), true, "the sentinel was eaten");
  assert.equal(needsReset(SENTINEL + "a\n", false), true);
  assert.equal(needsReset(SENTINEL.slice(1), true), false, "never during a composition");
  assert.equal(needsReset(SENTINEL + "x".repeat(60), false), true, "kept short");
});

test("the keyboard's inset comes from the visual viewport; browser bars moving are not a keyboard", () => {
  assert.equal(keyboardInset(844, { height: 524, offsetTop: 0 }), 320);
  assert.equal(keyboardInset(844, { height: 790, offsetTop: 0 }), 0);
  assert.equal(keyboardInset(844, { height: 500, offsetTop: 24 }), 320);
  assert.equal(keyboardInset(844, null), 0);
  assert.equal(medianOf([]), null);
  assert.equal(medianOf([300, 80, 95.4]), 95);
});
