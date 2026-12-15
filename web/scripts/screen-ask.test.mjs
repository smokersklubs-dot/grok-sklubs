import test from "node:test";
import assert from "node:assert/strict";
import { clampRect, normalizeRect, toCropSpace, translatePoints } from "../src/lib/screenAskGeom.ts";

test("normalizeRect handles drags in every direction", () => {
  assert.deepEqual(normalizeRect({ x: 10, y: 20 }, { x: 40, y: 5 }), { x: 10, y: 5, w: 30, h: 15 });
  assert.deepEqual(normalizeRect({ x: 7, y: 7 }, { x: 7, y: 7 }), { x: 7, y: 7, w: 0, h: 0 });
});

test("clampRect stays inside the frame", () => {
  assert.deepEqual(clampRect({ x: -5, y: 10, w: 50, h: 20 }, 100, 80), { x: 0, y: 10, w: 50, h: 20 });
  assert.deepEqual(clampRect({ x: 90, y: 70, w: 50, h: 50 }, 100, 80), { x: 90, y: 70, w: 10, h: 10 });
});

test("masks and strokes shift into crop space", () => {
  const crop = { x: 100, y: 50, w: 200, h: 100 };
  assert.deepEqual(toCropSpace([{ x: 120, y: 70, w: 30, h: 10 }], crop), [{ x: 20, y: 20, w: 30, h: 10 }]);
  assert.deepEqual(translatePoints([{ x: 110, y: 60 }, { x: 130, y: 90 }], -crop.x, -crop.y), [
    { x: 10, y: 10 },
    { x: 30, y: 40 },
  ]);
});
