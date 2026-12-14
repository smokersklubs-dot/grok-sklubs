/**
 * Colour grading of the studio (phase 0 of docs/video-tools/PLAN-ETALONNAGE.md): exposure, contrast, saturation,
 * temperature, tint, highlights, shadows, whites and blacks. One pure function of the pixels, used by the preview and
 * by the export (same code in both). sRGB, 8 bits per channel; alpha is never touched. A neutral grade changes nothing.
 */
import type { StudioGrade, CurvePoint } from "../../../server/src/studioeffects.ts";
import { base64ToBytes } from "../../../server/src/studiolut.ts";

// Same names as `gradeKeys` of studioeffects.ts (no run-time import: the export inlines this file into a headless browser).
const KEYS = ["exposure", "contrast", "saturation", "temperature", "tint", "highlights", "shadows", "whites", "blacks"] as const;
const BANDS = ["red", "orange", "yellow", "green", "aqua", "blue", "purple", "magenta"] as const;
const BAND_HUE = [0, 30, 60, 120, 180, 240, 270, 300];

const hasBasic = (g: StudioGrade) => KEYS.some(k => !!g[k]);
const hasCurves = (g: StudioGrade) => !!g.curves && Object.keys(g.curves).length > 0;
const hasWheels = (g: StudioGrade) => !!g.wheels && Object.keys(g.wheels).length > 0;
const hasHsl = (g: StudioGrade) => !!g.hsl && Object.keys(g.hsl).length > 0;
const hasLut = (g: StudioGrade) => !!g.lut && (g.lut.amount ?? 1) > 0;
export const isNeutralGrade = (g: StudioGrade | undefined) => !g || !(hasBasic(g) || hasCurves(g) || hasWheels(g) || hasHsl(g) || hasLut(g));

const LUMA = [0.2126, 0.7152, 0.0722] as const;

/** The basic sliders (exposure … blacks) in one pass. Tables of 256 entries do most of the work. */
function basicStage(data: Uint8ClampedArray, g: StudioGrade) {
  const gain = 2 ** (g.exposure ?? 0), contrast = 1 + (g.contrast ?? 0), sat = 1 + (g.saturation ?? 0);
  const temp = g.temperature ?? 0, tint = g.tint ?? 0;
  const mul = [1 + 0.25 * temp + 0.1 * tint, 1 - 0.2 * tint, 1 - 0.25 * temp + 0.1 * tint];
  const [preR, preG, preB] = mul.map(m => Float32Array.from({ length: 256 }, (_, v) => v / 255 * gain * m));
  const hi = g.highlights ?? 0, sh = g.shadows ?? 0, wh = g.whites ?? 0, bl = g.blacks ?? 0;
  // Masks on the luminance: shadows below mid-grey, highlights above it, blacks and whites the extreme quarter.
  const sq = (v: number) => v > 0 ? v * v : 0;
  const tone = Float32Array.from({ length: 256 }, (_, v) => {
    const l = v / 255;
    return 0.3 * (sh * sq(1 - 2 * l) + hi * sq(2 * l - 1)) + 0.2 * (bl * sq(1 - 4 * l) + wh * sq(4 * l - 3));
  });
  const half = 0.5 - 0.5 * contrast;
  for (let i = 0; i < data.length; i += 4) {
    const r0 = data[i], g0 = data[i + 1], b0 = data[i + 2];
    const d = tone[(54 * r0 + 183 * g0 + 19 * b0) >> 8];
    let r = (preR[r0] + d) * contrast + half, gg = (preG[g0] + d) * contrast + half, b = (preB[b0] + d) * contrast + half;
    const y = 0.2126 * r + 0.7152 * gg + 0.0722 * b;
    data[i] = (y + (r - y) * sat) * 255; data[i + 1] = (y + (gg - y) * sat) * 255; data[i + 2] = (y + (b - y) * sat) * 255;
  }
}

/** A smooth (monotone cubic) curve through the points, as 256 output values. No overshoot between points. */
export function curveTable(points: readonly CurvePoint[]): Float32Array {
  const n = points.length, xs = points.map(p => p[0]), ys = points.map(p => p[1]);
  const slope: number[] = [], m: number[] = new Array(n).fill(0);
  for (let i = 0; i < n - 1; i++) slope.push((ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]));
  m[0] = slope[0]; m[n - 1] = slope[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = slope[i - 1] * slope[i] <= 0 ? 0 : (slope[i - 1] + slope[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (slope[i] === 0) { m[i] = 0; m[i + 1] = 0; continue; }
    const a = m[i] / slope[i], b = m[i + 1] / slope[i], h = Math.hypot(a, b);
    if (h > 3) { m[i] = 3 * a / h * slope[i]; m[i + 1] = 3 * b / h * slope[i]; }
  }
  const table = new Float32Array(256);
  for (let v = 0; v < 256; v++) {
    const x = v / 255;
    if (x <= xs[0]) { table[v] = ys[0]; continue; }
    if (x >= xs[n - 1]) { table[v] = ys[n - 1]; continue; }
    let i = 0; while (x > xs[i + 1]) i++;
    const h = xs[i + 1] - xs[i], t = (x - xs[i]) / h, t2 = t * t, t3 = t2 * t;
    table[v] = (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h * m[i + 1];
  }
  return table;
}

/** Lift, gamma and gain of one channel as a function of the value 0–1 (identity when the wheel is neutral). */
function wheelFn(g: StudioGrade, c: "r" | "g" | "b") {
  const w = g.wheels ?? {};
  const lift = ((w.lift?.[c] ?? 0) + (w.lift?.l ?? 0)) * 0.25;
  const gamma = 2 ** ((w.gamma?.[c] ?? 0) + (w.gamma?.l ?? 0));
  const gain = 1 + ((w.gain?.[c] ?? 0) + (w.gain?.l ?? 0)) * 0.5;
  return (v: number) => {
    const a = Math.min(1, Math.max(0, v * gain + lift * (1 - v)));
    return a ** (1 / gamma);
  };
}

/** Wheels then curves (master, then the channel's own), merged into one table of 256 entries per channel. */
function toneTables(g: StudioGrade): Uint8ClampedArray[] | null {
  if (!hasCurves(g) && !hasWheels(g)) return null;
  const master = g.curves?.master ? curveTable(g.curves.master) : null;
  return (["r", "g", "b"] as const).map(c => {
    const own = g.curves?.[c] ? curveTable(g.curves[c]!) : null, wheel = hasWheels(g) ? wheelFn(g, c) : null;
    return Uint8ClampedArray.from({ length: 256 }, (_, v) => {
      let x = v / 255;
      if (wheel) x = wheel(x);
      if (master) x = master[Math.round(Math.min(1, Math.max(0, x)) * 255)];
      if (own) x = own[Math.round(Math.min(1, Math.max(0, x)) * 255)];
      return x * 255;
    });
  });
}

/** Hue, saturation and lightness shifts of one colour (0–255 in, 0–255 out); grey pixels are left alone. */
function hslShift(shifts: { h?: number; s?: number; l?: number }[], r8: number, g8: number, b8: number, out: number[]) {
  const r = r8 / 255, gg = g8 / 255, b = b8 / 255;
  const max = Math.max(r, gg, b), min = Math.min(r, gg, b), d = max - min;
  out[0] = r8; out[1] = g8; out[2] = b8;
  if (d < 0.004) return;
  const l = (max + min) / 2, s = d / (1 - Math.abs(2 * l - 1) || 1);
  let h = max === r ? ((gg - b) / d + 6) % 6 : max === gg ? (b - r) / d + 2 : (r - gg) / d + 4;
  h *= 60;
  // Linear weights between the two neighbouring band centres (the band list wraps from magenta back to red).
  let k = BAND_HUE.length - 1; while (k > 0 && h < BAND_HUE[k]) k--;
  const next = (k + 1) % BAND_HUE.length, span = ((BAND_HUE[next] - BAND_HUE[k]) + 360) % 360 || 360, t = ((h - BAND_HUE[k]) + 360) % 360 / span;
  const A = shifts[k], B = shifts[next];
  const dh = ((A.h ?? 0) * (1 - t) + (B.h ?? 0) * t) * 30, ds = (A.s ?? 0) * (1 - t) + (B.s ?? 0) * t, dl = (A.l ?? 0) * (1 - t) + (B.l ?? 0) * t;
  if (!dh && !ds && !dl) return;
  const weight = Math.min(1, s * 2);
  const h2 = (h + dh * weight + 360) % 360, s2 = Math.min(1, Math.max(0, s * (1 + ds * weight))), l2 = Math.min(1, Math.max(0, l + dl * 0.25 * weight));
  const c2 = (1 - Math.abs(2 * l2 - 1)) * s2, x = c2 * (1 - Math.abs((h2 / 60) % 2 - 1)), m = l2 - c2 / 2;
  const [rr, g2, bb] = h2 < 60 ? [c2, x, 0] : h2 < 120 ? [x, c2, 0] : h2 < 180 ? [0, c2, x] : h2 < 240 ? [0, x, c2] : h2 < 300 ? [x, 0, c2] : [c2, 0, x];
  out[0] = (rr + m) * 255; out[1] = (g2 + m) * 255; out[2] = (bb + m) * 255;
}

const lutCache = new Map<string, Uint8Array>();
const lutBytes = (data: string) => {
  let bytes = lutCache.get(data);
  if (!bytes) { bytes = base64ToBytes(data); if (lutCache.size > 6) lutCache.clear(); lutCache.set(data, bytes); }
  return bytes;
};

/** One colour through a LUT (trilinear), 0–255 in and out. */
function lutSample(t: Uint8Array, n: number, r8: number, g8: number, b8: number, out: number[]) {
  const last = n - 1, fr = r8 / 255 * last, fg = g8 / 255 * last, fb = b8 / 255 * last;
  const r0 = Math.min(last - 1, fr | 0), g0 = Math.min(last - 1, fg | 0), b0 = Math.min(last - 1, fb | 0);
  const dr = fr - r0, dg = fg - g0, db = fb - b0;
  for (let c = 0; c < 3; c++) {
    const at = (r: number, g: number, b: number) => t[((b * n + g) * n + r) * 3 + c];
    const lerp = (a: number, z: number, u: number) => a + (z - a) * u;
    out[c] = lerp(lerp(lerp(at(r0, g0, b0), at(r0 + 1, g0, b0), dr), lerp(at(r0, g0 + 1, b0), at(r0 + 1, g0 + 1, b0), dr), dg),
      lerp(lerp(at(r0, g0, b0 + 1), at(r0 + 1, g0, b0 + 1), dr), lerp(at(r0, g0 + 1, b0 + 1), at(r0 + 1, g0 + 1, b0 + 1), dr), dg), db);
  }
}

/** The hue bands and the LUT folded into one table of colours (same order as a .cube: red fastest), 0–255 values. */
interface Baked { n: number; t: Float32Array }
const bakedCache = new Map<string, Baked>();
function bake(g: StudioGrade): Baked {
  const key = JSON.stringify([g.hsl ?? null, g.lut ?? null]);
  const hit = bakedCache.get(key);
  if (hit) return hit;
  const shifts = BANDS.map(b => g.hsl?.[b] ?? {}), lut = g.lut && (g.lut.amount ?? 1) > 0 ? g.lut : null;
  const lutData = lut ? lutBytes(lut.data) : null, n = hasHsl(g) ? 33 : lut!.size;
  const t = new Float32Array(n ** 3 * 3), c = [0, 0, 0], d = [0, 0, 0];
  for (let b = 0; b < n; b++) for (let gr = 0; gr < n; gr++) for (let r = 0; r < n; r++) {
    const r8 = r / (n - 1) * 255, g8 = gr / (n - 1) * 255, b8 = b / (n - 1) * 255;
    if (hasHsl(g)) hslShift(shifts, r8, g8, b8, c); else { c[0] = r8; c[1] = g8; c[2] = b8; }
    if (lut) {
      lutSample(lutData!, lut.size, c[0], c[1], c[2], d);
      const mix = lut.amount ?? 1;
      for (let k = 0; k < 3; k++) c[k] = c[k] + (d[k] - c[k]) * mix;
    }
    const i = ((b * n + gr) * n + r) * 3;
    t[i] = c[0]; t[i + 1] = c[1]; t[i + 2] = c[2];
  }
  if (bakedCache.size > 6) bakedCache.clear();
  const baked = { n, t };
  bakedCache.set(key, baked);
  return baked;
}

/** Tetrahedral lookup (four reads per colour) in the baked table, the usual way to apply a 3D LUT. */
function tableStage(data: Uint8ClampedArray, { n, t }: Baked) {
  const last = n - 1, sr = 3, sg = 3 * n, sb = 3 * n * n, k = last / 255;
  for (let i = 0; i < data.length; i += 4) {
    const fr = data[i] * k, fg = data[i + 1] * k, fb = data[i + 2] * k;
    const r0 = Math.min(last - 1, fr | 0), g0 = Math.min(last - 1, fg | 0), b0 = Math.min(last - 1, fb | 0);
    const dr = fr - r0, dg = fg - g0, db = fb - b0, o = r0 * sr + g0 * sg + b0 * sb;
    const o000 = o, o111 = o + sr + sg + sb;
    let o1: number, o2: number, w1: number, w2: number, w3: number;
    // The cube is cut into six tetrahedra along its diagonal; the largest fraction picks the path.
    if (dr >= dg) {
      if (dg >= db) { o1 = o + sr; o2 = o + sr + sg; w1 = dr - dg; w2 = dg - db; w3 = db; }
      else if (dr >= db) { o1 = o + sr; o2 = o + sr + sb; w1 = dr - db; w2 = db - dg; w3 = dg; }
      else { o1 = o + sb; o2 = o + sr + sb; w1 = db - dr; w2 = dr - dg; w3 = dg; }
    } else if (dr >= db) { o1 = o + sg; o2 = o + sr + sg; w1 = dg - dr; w2 = dr - db; w3 = db; }
    else if (dg >= db) { o1 = o + sg; o2 = o + sg + sb; w1 = dg - db; w2 = db - dr; w3 = dr; }
    else { o1 = o + sb; o2 = o + sg + sb; w1 = db - dg; w2 = dg - dr; w3 = dr; }
    const w0 = 1 - w1 - w2 - w3;
    data[i] = w0 * t[o000] + w1 * t[o1] + w2 * t[o2] + w3 * t[o111];
    data[i + 1] = w0 * t[o000 + 1] + w1 * t[o1 + 1] + w2 * t[o2 + 1] + w3 * t[o111 + 1];
    data[i + 2] = w0 * t[o000 + 2] + w1 * t[o1 + 2] + w2 * t[o2 + 2] + w3 * t[o111 + 2];
  }
}

/**
 * Grades RGBA bytes in place. `amount` (0–1) mixes the graded picture with the original. Order: basic sliders, wheels and
 * curves (one table per channel), hue bands, then the LUT.
 */
export function gradePixels(data: Uint8ClampedArray, grade: StudioGrade | undefined, amount = 1): void {
  if (isNeutralGrade(grade) || amount <= 0) return;
  const g = grade!, original = amount < 1 ? data.slice() : null;
  if (hasBasic(g)) basicStage(data, g);
  const tables = toneTables(g);
  if (tables) for (let i = 0; i < data.length; i += 4) { data[i] = tables[0][data[i]]; data[i + 1] = tables[1][data[i + 1]]; data[i + 2] = tables[2][data[i + 2]]; }
  if (hasHsl(g) || hasLut(g)) tableStage(data, bake(g));
  if (original) for (let i = 0; i < data.length; i += 4) for (let c = 0; c < 3; c++) data[i + c] = original[i + c] + (data[i + c] - original[i + c]) * amount;
}
