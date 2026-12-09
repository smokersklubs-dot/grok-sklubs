// V1-052 « Graphiques interactifs » (lib/charthover.ts, components/ChatChart.tsx, docs/GRAPHIQUES.md): the point, slice
// or row under the pointer, the keys that move along them, and a tooltip that opens inwards on the edges.
//
//   npm test -w web
import { test } from "node:test";
import assert from "node:assert/strict";
import { bandAt, rowAt, sliceAt, stepTo, tipPlace } from "../src/lib/charthover.ts";
import { pieSlices } from "../src/lib/chartspec.ts";

test("bandAt: one band per label, nothing outside the plot", () => {
  assert.equal(bandAt(56, 56, 100, 5), 0);
  assert.equal(bandAt(155.9, 56, 100, 5), 0);
  assert.equal(bandAt(156, 56, 100, 5), 1);
  assert.equal(bandAt(555, 56, 100, 5), 4);
  assert.equal(bandAt(556, 56, 100, 5), null, "right of the last band");
  assert.equal(bandAt(40, 56, 100, 5), null, "over the axis ticks");
  assert.equal(bandAt(NaN, 56, 100, 5), null);
  assert.equal(bandAt(60, 56, 100, 0), null);
});

test("sliceAt: from 12 o'clock clockwise, the donut's hole and the outside give nothing", () => {
  const slices = pieSlices([1, 1, 2]); // 0–90°, 90–180°, 180–360°
  const cx = 100, cy = 100, r = 50;
  assert.equal(sliceAt(110, 70, cx, cy, r, 0, slices), 0, "top right");
  assert.equal(sliceAt(130, 110, cx, cy, r, 0, slices), 1, "bottom right");
  assert.equal(sliceAt(70, 100, cx, cy, r, 0, slices), 2, "left");
  assert.equal(sliceAt(100, 40, cx, cy, r, 0, slices), null, "outside the circle");
  assert.equal(sliceAt(102, 98, cx, cy, r, 29, slices), null, "in the donut's hole");
  assert.equal(sliceAt(100, 60, cx, cy, r, 29, slices), 0, "12 o'clock exactly is the first slice");
});

test("rowAt: one row per task", () => {
  assert.equal(rowAt(26, 26, 26, 3), 0);
  assert.equal(rowAt(52, 26, 26, 3), 1);
  assert.equal(rowAt(103, 26, 26, 3), 2);
  assert.equal(rowAt(104, 26, 26, 3), null);
  assert.equal(rowAt(10, 26, 26, 3), null, "the date line above");
});

test("stepTo: arrows move and stop at the ends, Home/End jump, Escape closes, other keys are left alone", () => {
  assert.equal(stepTo(null, "ArrowRight", 4), 0);
  assert.equal(stepTo(null, "ArrowLeft", 4), 3);
  assert.equal(stepTo(1, "ArrowDown", 4), 2);
  assert.equal(stepTo(3, "ArrowRight", 4), 3);
  assert.equal(stepTo(0, "ArrowUp", 4), 0);
  assert.equal(stepTo(2, "Home", 4), 0);
  assert.equal(stepTo(0, "End", 4), 3);
  assert.equal(stepTo(2, "Escape", 4), null);
  assert.equal(stepTo(2, "Tab", 4), undefined, "Tab still leaves the chart");
  assert.equal(stepTo(null, "ArrowRight", 0), undefined);
});

test("tipPlace: anchored in %, opens inwards near the edges, below near the top", () => {
  assert.deepEqual(tipPlace(280, 140, 560, 280), { left: 50, top: 50, h: "mid", v: "above" });
  assert.equal(tipPlace(20, 140, 560, 280).h, "start");
  assert.equal(tipPlace(540, 140, 560, 280).h, "end");
  assert.equal(tipPlace(280, 20, 560, 280).v, "below");
  assert.deepEqual(tipPlace(-10, 999, 560, 280), { left: 0, top: 100, h: "start", v: "above" }, "clamped inside");
});

test("tipPlace beside a column: on its right in the left half, on its left in the right half, never over it", () => {
  assert.deepEqual(tipPlace(100, 16, 560, 280, 35), { left: 24.1, top: 5.7, h: "right", v: "below" });
  assert.deepEqual(tipPlace(460, 16, 560, 280, 35), { left: 75.9, top: 5.7, h: "left", v: "below" });
});
