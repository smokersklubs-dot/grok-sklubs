// The colour grade (web/src/lib/studioGrade.ts): pure maths on pixels, checked on known colours.
import assert from "node:assert/strict";
import { test } from "node:test";
import { gradePixels, isNeutralGrade } from "../src/lib/studioGrade.ts";

const px = (...rgba) => new Uint8ClampedArray(rgba);
const grade = (data, g, amount) => { gradePixels(data, g, amount); return [...data]; };

test("a neutral grade, a zero amount and no grade change nothing, byte for byte", () => {
  const src = [12, 200, 77, 255, 0, 0, 0, 0, 255, 255, 255, 128];
  for (const [g, a] of [[undefined, 1], [{}, 1], [{ exposure: 0, contrast: 0 }, 1], [{ exposure: 0.5 }, 0]])
    assert.deepEqual(grade(px(...src), g, a), src);
  assert.ok(isNeutralGrade({ exposure: 0 }) && !isNeutralGrade({ tint: 0.1 }));
});

test("exposure lightens and darkens; alpha is never touched", () => {
  const up = grade(px(100, 100, 100, 77), { exposure: 0.5 });
  const down = grade(px(100, 100, 100, 77), { exposure: -0.5 });
  assert.ok(up[0] > 100 && down[0] < 100);
  assert.equal(up[3], 77); assert.equal(down[3], 77);
});

test("saturation -1 gives grey; contrast pushes away from mid-grey", () => {
  const [r, g, b] = grade(px(200, 40, 40, 255), { saturation: -1 });
  assert.ok(Math.abs(r - g) <= 1 && Math.abs(g - b) <= 1, `${r},${g},${b}`);
  const hi = grade(px(180, 180, 180, 255), { contrast: 0.5 }), lo = grade(px(80, 80, 80, 255), { contrast: 0.5 });
  assert.ok(hi[0] > 180 && lo[0] < 80);
  const mid = grade(px(128, 128, 128, 255), { contrast: 0.5 });
  assert.ok(Math.abs(mid[0] - 128) <= 1);
});

test("temperature warms or cools, tint shifts green against magenta", () => {
  const warm = grade(px(128, 128, 128, 255), { temperature: 0.6 });
  assert.ok(warm[0] > 128 && warm[2] < 128);
  const cool = grade(px(128, 128, 128, 255), { temperature: -0.6 });
  assert.ok(cool[0] < 128 && cool[2] > 128);
  const magenta = grade(px(128, 128, 128, 255), { tint: 0.6 });
  assert.ok(magenta[1] < 128 && magenta[0] > 128);
});

test("shadows lift the dark end and leave the bright end; highlights the other way round; blacks and whites reach the extremes", () => {
  const dark = [60, 60, 60, 255], bright = [220, 220, 220, 255];
  assert.ok(grade(px(...dark), { shadows: 1 })[0] > 60 && grade(px(...bright), { shadows: 1 })[0] - 220 < 3);
  assert.ok(grade(px(...bright), { highlights: -1 })[0] < 220 && Math.abs(grade(px(...dark), { highlights: -1 })[0] - 60) < 3);
  assert.ok(grade(px(10, 10, 10, 255), { blacks: 1 })[0] > 10);
  assert.ok(grade(px(250, 250, 250, 255), { whites: -1 })[0] < 250);
});

test("amount mixes the graded picture with the original; values stay inside 0–255", () => {
  const full = grade(px(100, 100, 100, 255), { exposure: 1 })[0], half = grade(px(100, 100, 100, 255), { exposure: 1 }, 0.5)[0];
  assert.ok(half > 100 && half < full);
  const out = grade(px(250, 5, 128, 255), { exposure: 1, contrast: 1, saturation: 1 });
  assert.ok(out.every(v => v >= 0 && v <= 255));
});
