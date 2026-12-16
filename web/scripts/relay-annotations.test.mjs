import { test } from "node:test";
import assert from "node:assert/strict";
import { arrowPath, cueFor, extendMark, finishMark, keyboardPoint } from "../src/lib/relayAnnotations.ts";
import { matchedWords } from "../src/lib/relayReading.ts";

const a = { x: 0.1, y: 0.3 }, b = { x: 0.9, y: 0.8 };
test("an arrow or circle is anchored in screen fractions and never grows with pointer events", () => {
  for (const tool of ["arrow", "circle"]) {
    const start = { tool, points: [a] };
    assert.equal(finishMark(start), null);
    assert.equal(finishMark(extendMark(start, a)), null);
    assert.deepEqual(finishMark(extendMark(extendMark(start, { x: 0.4, y: 0.5 }), b)), { tool, points: [a, b] });
  }
  assert.equal(arrowPath(a, a), "");
  assert.match(arrowPath({ x: 12, y: 18 }, { x: 55, y: 40 }), /^M12,18L55,40M/);
});
test("notes and geometric input are bounded and invalid marks are rejected", () => {
  assert.equal(finishMark({ tool: "label", points: [a], label: "   " }), null);
  const mark = finishMark(extendMark({ tool: "label", points: [a], label: "x".repeat(500) }, b));
  assert.deepEqual(mark, { tool: "label", label: "x".repeat(32), points: [b] });
  for (const x of [NaN, Infinity, -1, 1.01]) {
    assert.equal(finishMark({ tool: "pen", points: [a, { x, y: 0 }] }), null);
  }
});
test("long freehand strokes preserve both endpoints without unbounded growth", () => {
  let stroke = { tool: "pen", points: [a] };
  for (let i = 1; i < 2048; i++) stroke = extendMark(stroke, { x: i % 2, y: (i % 32) / 32 });
  stroke = finishMark(extendMark(stroke, b));
  assert.ok(stroke.points.length <= 256);
  assert.deepEqual(stroke.points[0], a);
  assert.deepEqual(stroke.points.at(-1), b);
});
test("keyboard movement supports fine positioning and clamps to the visible picture", () => {
  assert.deepEqual(keyboardPoint({ x: 0, y: 1 }, "ArrowLeft", false), { x: 0, y: 1 });
  assert.deepEqual(keyboardPoint({ x: 0, y: 1 }, "ArrowDown", true), { x: 0, y: 1 });
  assert.deepEqual(keyboardPoint({ x: 0, y: 1 }, "ArrowRight", true), { x: 0.005, y: 1 });
  assert.deepEqual(keyboardPoint({ x: 0, y: 1 }, "ArrowUp", false), { x: 0, y: 0.975 });
});
test("the viewer chooses a cue from speech or search and matches only words on the displayed frame", () => {
  const box = { x: 20, y: 15, w: 80, h: 12, text: "Réglages" };
  const query = "Entoure Réglages";
  assert.equal(cueFor(query), "circle");
  assert.deepEqual(matchedWords([box], query, ""), [box]);
  assert.deepEqual(matchedWords([box], "", query), [box]);
  assert.deepEqual(matchedWords([], "", query), []);
  assert.equal(cueFor("Réglages"), null);
  for (const s of ["flèche", "arrow", "flecha", "Pfeil", "freccia", "seta", "箭头"]) assert.equal(cueFor(s), "arrow");
  for (const s of ["cercle", "circle", "círculo", "umkreise", "cerchia", "circule", "画圈"]) assert.equal(cueFor(s), "circle");
});
