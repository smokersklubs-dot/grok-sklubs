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

import { curveTable } from "../src/lib/studioGrade.ts";
import { parseCube } from "../../server/src/studiolut.ts";

const cube = (size, f, extra = "") => {
  const lines = [`TITLE "test"`, `LUT_3D_SIZE ${size}`, extra];
  for (let b = 0; b < size; b++) for (let g = 0; g < size; g++) for (let r = 0; r < size; r++) lines.push(f(r / (size - 1), g / (size - 1), b / (size - 1)).join(" "));
  return lines.join("\n");
};
const lutOf = (text, amount) => ({ ...parseCube(text), ...(amount === undefined ? {} : { amount }) });

test("curves: a straight line changes nothing, a lifted midpoint brightens without overshoot, one channel moves alone, an inversion inverts", () => {
  const same = grade(px(10, 128, 250, 255), { curves: { master: [[0, 0], [0.5, 0.5], [1, 1]] } });
  assert.ok(same.slice(0, 3).every((v, i) => Math.abs(v - [10, 128, 250][i]) <= 1), same.join());
  const lift = [[0, 0], [0.5, 0.7], [1, 1]];
  const mid = grade(px(128, 128, 128, 255), { curves: { master: lift } });
  assert.ok(mid[0] > 170 && mid[0] < 190, String(mid[0]));
  const table = curveTable(lift);
  for (let v = 1; v < 256; v++) assert.ok(table[v] >= table[v - 1] - 1e-6 && table[v] <= 1 + 1e-6, "monotone, no overshoot at " + v);
  const red = grade(px(100, 100, 100, 255), { curves: { r: lift } });
  assert.ok(red[0] > 100 && red[1] === 100 && red[2] === 100);
  const inv = grade(px(30, 200, 90, 255), { curves: { master: [[0, 1], [1, 0]] } });
  assert.deepEqual(inv.slice(0, 3), [225, 55, 165]);
});

test("wheels: lift tints the darks, gain brightens the lights, gamma moves the mids and keeps black and white", () => {
  const dark = grade(px(30, 30, 30, 255), { wheels: { lift: { r: 1 } } });
  assert.ok(dark[0] > dark[1] + 10 && dark[1] === 30 && dark[2] === 30, dark.join());
  assert.ok(grade(px(200, 200, 200, 255), { wheels: { gain: { l: 1 } } })[0] > 220);
  const gamma = { wheels: { gamma: { l: 1 } } };
  assert.ok(grade(px(128, 128, 128, 255), gamma)[0] > 150);
  assert.equal(grade(px(0, 0, 0, 255), gamma)[0], 0);
  assert.equal(grade(px(255, 255, 255, 255), gamma)[0], 255);
  assert.deepEqual(grade(px(10, 128, 250, 255), { wheels: { lift: { r: 0 } } }).slice(0, 3), [10, 128, 250]);
});

test("HSL: a band changes its own colours, not the others, never grey; the hue shift turns red towards orange", () => {
  const redPush = { hsl: { red: { s: 1 } } };
  const red = grade(px(180, 90, 90, 255), redPush), blue = grade(px(90, 90, 180, 255), redPush), grey = grade(px(120, 120, 120, 255), redPush);
  assert.ok(red[0] - red[1] > 180 - 90 + 10, `red ${red.join()}`);
  assert.deepEqual(blue.slice(0, 3), [90, 90, 180]);
  assert.deepEqual(grey.slice(0, 3), [120, 120, 120]);
  const turned = grade(px(220, 40, 40, 255), { hsl: { red: { h: 1 } } });
  assert.ok(turned[1] > 80 && turned[0] > 180, turned.join());
  const dark = grade(px(180, 90, 90, 255), { hsl: { red: { l: -1 } } });
  assert.ok(dark[0] < 180);
});

test("LUT: an identity table keeps the picture, an inverting one inverts it, the amount mixes, the grid of a 33 table resamples to the same", () => {
  const src = [10, 128, 250, 255, 200, 40, 90, 255];
  const identity = grade(px(...src), { lut: lutOf(cube(2, (r, g, b) => [r, g, b])) });
  assert.ok(identity.every((v, i) => Math.abs(v - src[i]) <= 1), identity.join());
  const big = grade(px(...src), { lut: lutOf(cube(33, (r, g, b) => [r, g, b])) });
  assert.ok(big.every((v, i) => Math.abs(v - src[i]) <= 1), big.join());
  const inv = lutOf(cube(5, (r, g, b) => [1 - r, 1 - g, 1 - b]));
  const flipped = grade(px(...src), { lut: inv });
  assert.ok([245, 127, 5].every((v, i) => Math.abs(flipped[i] - v) <= 3), flipped.join());
  const half = grade(px(0, 0, 0, 255), { lut: { ...inv, amount: 0.5 } });
  assert.ok(Math.abs(half[0] - 128) <= 3);
  assert.equal(flipped[3], 255);
  assert.deepEqual(grade(px(...src), { lut: { ...inv, amount: 0 } }), src, "amount 0 is neutral");
});

test("parseCube refuses files it cannot use, with a plain sentence", () => {
  for (const [text, message] of [["", /empty/], ["LUT_1D_SIZE 4\n0 0 0", /1D/], ["TITLE x\n0 0 0", /LUT_3D_SIZE/], ["LUT_3D_SIZE 2\n0 0 0\n1 1 1", /announces 8/],
    ["LUT_3D_SIZE 2\n" + Array(8).fill("0 0 x").join("\n"), /three numbers/], ["LUT_3D_SIZE 2\nDOMAIN_MIN 1 1 1\nDOMAIN_MAX 0 0 0\n" + Array(8).fill("0 0 0").join("\n"), /DOMAIN_MAX/]])
    assert.throws(() => parseCube(text), message);
});

test("LUT: all six tetrahedra give the exact result on a linear table (identity and inversion on random colours)", () => {
  let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
  const colours = Array.from({ length: 4000 }, () => [rnd() * 256, rnd() * 256, rnd() * 256, 255]).flat();
  const identity = grade(new Uint8ClampedArray(colours), { lut: lutOf(cube(5, (r, g, b) => [r, g, b])) });
  const inverse = grade(new Uint8ClampedArray(colours), { lut: lutOf(cube(5, (r, g, b) => [1 - r, 1 - g, 1 - b])) });
  const source = new Uint8ClampedArray(colours);
  for (let i = 0; i < source.length; i += 4) for (let c = 0; c < 3; c++) {
    assert.ok(Math.abs(identity[i + c] - source[i + c]) <= 1, `identity at ${i}`);
    assert.ok(Math.abs(inverse[i + c] - (255 - source[i + c])) <= 2, `inverse at ${i}`);
  }
});
