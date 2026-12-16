import test from "node:test";
import assert from "node:assert/strict";
import { magicZones, placeZone, labelPixels } from "../src/lib/creative-graphics/magiclayers.ts";
// Fictional 40x30 picture: blue sky, a red disc, a yellow bar, one transparent corner, a one-pixel speck.
const W = 40, H = 30;
const make = () => {
  const px = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let c = [30, 60, 180, 255];
    if ((x - 20) ** 2 + (y - 12) ** 2 < 49) c = [200, 30, 40, 255];
    if (y >= 24 && x > 4 && x < 35) c = [240, 210, 40, 255];
    if (x < 5 && y < 5) c = [0, 0, 0, 0];
    if (x === 2 && y === 20) c = [10, 200, 10, 255];
    px.set(c, (y * W + x) * 4);
  }
  return px;
};
test("splits into colour zones, largest first, specks absorbed", () => {
  const z = magicZones(make(), W, H, 5);
  assert.equal(z.length, 3, z.map((q) => q.color).join());
  assert.ok(z[0].area > z[1].area && z[1].area >= z[2].area);
  assert.ok(z.every((q) => q.area > 1), "the green speck did not become a layer");
});
test("zones partition the picture: composited back they equal the original exactly", () => {
  const px = make(), out = new Uint8ClampedArray(px.length);
  for (const z of magicZones(px, W, H, 5)) for (let y = 0; y < z.height; y++) for (let x = 0; x < z.width; x++) {
    const o = (y * z.width + x) * 4; if (!z.rgba[o + 3]) continue;
    const i = ((z.y + y) * W + z.x + x) * 4; assert.equal(out[i + 3], 0, "no pixel in two zones"); out.set(z.rgba.subarray(o, o + 4), i);
  }
  for (let i = 0; i < px.length; i += 4) { if (px[i + 3] === 0) assert.equal(out[i + 3], 0); else assert.deepEqual([...out.subarray(i, i + 4)], [...px.subarray(i, i + 4)], "pixel " + i / 4 + " of the original is kept"); }
  // the specks are absorbed into a neighbour, so they keep the ORIGINAL colour inside that zone
});
test("deterministic", () => { assert.deepEqual(magicZones(make(), W, H, 4).map((z) => [z.x, z.y, z.area, z.color]), magicZones(make(), W, H, 4).map((z) => [z.x, z.y, z.area, z.color])); });
test("one flat colour gives a single layer; fully transparent gives none; bad input refused", () => {
  const flat = new Uint8ClampedArray(16 * 4).fill(120); for (let i = 3; i < 64; i += 4) flat[i] = 255;
  assert.equal(magicZones(flat, 4, 4, 6).length, 1);
  assert.equal(magicZones(new Uint8ClampedArray(16 * 4), 4, 4, 6).length, 0);
  assert.throws(() => labelPixels(new Uint8ClampedArray(10), 4, 4, 3), /Invalid image data/);
});
test("placeZone keeps scale and rotation about the source corner", () => {
  const p = placeZone({ x: 100, y: 50, width: 400, height: 300, rotation: 0 }, { x: 10, y: 5, width: 20, height: 10 }, 40, 30);
  assert.deepEqual([p.x, p.y, p.width, p.height], [200, 100, 200, 100]);
  const r = placeZone({ x: 0, y: 0, width: 40, height: 30, rotation: 90 }, { x: 10, y: 0, width: 5, height: 5 }, 40, 30);
  assert.ok(Math.abs(r.x) < 1e-9 && Math.abs(r.y - 10) < 1e-9 && r.rotation === 90);
});

test("faint edge pixels (alpha 1..15) are never lost, keep their own RGBA, and join the zone they touch", () => {
  const w = 30, h = 20, px = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) px.set(x < 12 ? [200, 30, 40, 255] : x === 12 ? [3, 1, 1, 7] : x === 13 ? [0, 0, 0, 1] : x < 26 ? [30, 60, 180, 255] : [0, 0, 0, 0], (y * w + x) * 4);
  const zones = magicZones(px, w, h, 3), out = new Uint8ClampedArray(px.length), owner = new Map();
  for (const z of zones) for (let y = 0; y < z.height; y++) for (let x = 0; x < z.width; x++) {
    const o = (y * z.width + x) * 4; if (!z.rgba[o + 3]) continue;
    const i = (z.y + y) * w + z.x + x; assert.equal(out[i * 4 + 3], 0, "no pixel in two zones"); out.set(z.rgba.subarray(o, o + 4), i * 4); owner.set(i, z.color);
  }
  for (let i = 0; i < w * h; i++) assert.deepEqual([...out.subarray(i * 4, i * 4 + 4)], [...px.subarray(i * 4, i * 4 + 4)], "pixel " + i);
  assert.equal(owner.get(5 * w + 12), owner.get(5 * w + 11), "the faint edge joins the red zone it touches, not a dark one");
});
test("a picture made only of faint pixels still keeps every pixel; an isolated faint island is kept too", () => {
  const faint = new Uint8ClampedArray(9 * 4); for (let i = 0; i < 9; i++) faint.set([50 + i, 60, 70, 1 + i], i * 4);
  const z = magicZones(faint, 3, 3, 4); assert.equal(z.reduce((s, q) => s + q.area, 0), 9);
  const px = new Uint8ClampedArray(10 * 1 * 4); for (let i = 0; i < 4; i++) px.set([255, 0, 0, 255], i * 4); px.set([9, 9, 9, 5], 9 * 4);
  assert.equal(magicZones(px, 10, 1, 3).reduce((s, q) => s + q.area, 0), 5);
});
