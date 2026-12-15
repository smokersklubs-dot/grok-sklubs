/**
 * The studio's own effects and stylised transitions (written by the team from general image-processing knowledge:
 * value noise, distance fields, blend formulas). An effect sits on the whole film, on a picture layer, on a motion
 * layer or on an adjustment layer (it then changes everything below it). Each one has a strength, sometimes a colour
 * or a speed, and a stored random seed so that the same project always draws the same frames.
 * The drawing is in web/src/lib/studioEffects.ts and studioStylized.ts (same code in the preview and the export).
 *
 * This module must not import anything at run time (the export runs it in a browser).
 */
export const studioEffectIds = [
  // Looks
  "grain", "vignette", "leaks", "glow", "chroma", "vhs", "mosaic", "duotone", "halftone", "poster", "dream", "mono", "sharpen",
  // Light and depth
  "blur", "shine", "shadow",
  // Weather and particles (FilmCraft-style simulation effects, drawn from the stored seed)
  "rain", "snow", "dust", "sparks",
  // Motion distortions
  "wave", "shake",
  // Colour grading (the sliders are in the effect's `grade`)
  "grade",
] as const;
export type StudioEffectId = (typeof studioEffectIds)[number];
/** The sliders each effect shows besides its strength. */
export const effectControls: Record<StudioEffectId, ("color" | "color2" | "speed")[]> = {
  grain: ["speed"], vignette: [], leaks: ["color", "speed"], glow: [], chroma: [], vhs: ["speed"], mosaic: [],
  duotone: ["color", "color2"], halftone: ["color"], poster: [], dream: [], mono: [], sharpen: [],
  blur: [], shine: ["color", "speed"], shadow: ["color"], grade: [],
  rain: ["speed"], snow: ["speed"], dust: ["speed"], sparks: ["color", "speed"], wave: ["speed"], shake: ["speed"],
};
/** Default strength and colours of an effect when it is added. */
export const effectDefaults: Record<StudioEffectId, { amount: number; color?: string; color2?: string; speed?: number }> = {
  grain: { amount: 0.35, speed: 1 }, vignette: { amount: 0.5 }, leaks: { amount: 0.5, color: "#ff8a3d", speed: 1 }, glow: { amount: 0.45 },
  chroma: { amount: 0.4 }, vhs: { amount: 0.5, speed: 1 }, mosaic: { amount: 0.4 }, duotone: { amount: 1, color: "#1d1647", color2: "#ffcf3d" },
  halftone: { amount: 0.6, color: "#111111" }, poster: { amount: 0.6 }, dream: { amount: 0.5 }, mono: { amount: 0.8 }, sharpen: { amount: 0.4 },
  blur: { amount: 0.4 }, shine: { amount: 0.6, color: "#ffffff", speed: 1 }, shadow: { amount: 0.5, color: "#000000" }, grade: { amount: 1 },
  rain: { amount: 0.5, speed: 1 }, snow: { amount: 0.6, speed: 1 }, dust: { amount: 0.45, speed: 1 },
  sparks: { amount: 0.5, color: "#ffd27a", speed: 1 }, wave: { amount: 0.5, speed: 1 }, shake: { amount: 0.35, speed: 1 },
};
/** Effects that only make sense on a drawn layer (text, shape): they use the layer's own outline. */
export const layerOnlyEffects: readonly StudioEffectId[] = ["shine", "shadow"];

/** Colour grading sliders, each from -1 to 1 (0 or absent = untouched). Drawn by web/src/lib/studioGrade.ts, same code in preview and export. */
export const gradeKeys = ["exposure", "contrast", "saturation", "temperature", "tint", "highlights", "shadows", "whites", "blacks"] as const;
export type StudioGradeKey = (typeof gradeKeys)[number];
export const hueBands = ["red", "orange", "yellow", "green", "aqua", "blue", "purple", "magenta"] as const;
export type HueBand = (typeof hueBands)[number];
export const wheelNames = ["lift", "gamma", "gain"] as const;
export type WheelName = (typeof wheelNames)[number];
export const curveNames = ["master", "r", "g", "b"] as const;
export type CurveName = (typeof curveNames)[number];
/** A point of a curve: input then output, both from 0 to 1. */
export type CurvePoint = [number, number];
/** A colour lookup table (3D LUT): `size`³ RGB triplets, red varying fastest, as base64 bytes. Made by parseCube (studiolut.ts). */
export interface StudioLut { name: string; size: number; data: string; amount?: number }
export const LUT_MAX_SIZE = 33;
export interface StudioGrade extends Partial<Record<StudioGradeKey, number>> {
  /** Tone curves (2 to 8 points each, input increasing): the whole picture (master) and each channel. */
  curves?: Partial<Record<CurveName, CurvePoint[]>>;
  /** Hue, saturation and lightness shifts of each hue band, from -1 to 1. */
  hsl?: Partial<Record<HueBand, { h?: number; s?: number; l?: number }>>;
  /** Lift (darks), gamma (mids) and gain (lights): a shift per channel and a common lightness, from -1 to 1. */
  wheels?: Partial<Record<WheelName, { r?: number; g?: number; b?: number; l?: number }>>;
  lut?: StudioLut;
}

export interface StudioEffect { id: StudioEffectId; amount: number; color?: string; color2?: string; speed?: number; seed: number; grade?: StudioGrade }
export const MAX_EFFECTS = 6;

/** Stylised transitions between shots, added to the classic ones of studiopresets.ts. */
export const stylizedTransitions = ["wipe-circle", "wipe-diamond", "wipe-bars", "dissolve-noise", "glitch", "flash", "fold",
  "zoom-through", "pixelate", "ripple", "strips"] as const;
export type StylizedTransition = (typeof stylizedTransitions)[number];

const between = (n: unknown, low: number, high: number): n is number => typeof n === "number" && Number.isFinite(n) && n >= low && n <= high;
const hex = (v: unknown) => typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v);

const only = (o: unknown, keys: readonly string[]): o is Record<string, unknown> =>
  !!o && typeof o === "object" && !Array.isArray(o) && Object.keys(o).every(k => keys.includes(k));
const sliders = (o: unknown, keys: readonly string[]) => only(o, keys) && Object.values(o).every(v => between(v, -1, 1));
const validCurve = (c: unknown) => Array.isArray(c) && c.length >= 2 && c.length <= 8 &&
  c.every((p, i) => Array.isArray(p) && p.length === 2 && between(p[0], 0, 1) && between(p[1], 0, 1) && (i === 0 || p[0] > c[i - 1][0]));
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;
export const validLut = (l: unknown): l is StudioLut => only(l, ["name", "size", "data", "amount"]) &&
  typeof l.name === "string" && l.name.length <= 80 && Number.isInteger(l.size) && between(l.size, 2, LUT_MAX_SIZE) &&
  typeof l.data === "string" && BASE64.test(l.data) && l.data.length === Math.ceil((l.size as number) ** 3 * 3 / 3) * 4 &&
  (l.amount === undefined || between(l.amount, 0, 1));

export function validGrade(g: unknown): g is StudioGrade {
  if (!only(g, [...gradeKeys, "curves", "hsl", "wheels", "lut"])) return false;
  return Object.entries(g).every(([k, v]) => {
    if ((gradeKeys as readonly string[]).includes(k)) return between(v, -1, 1);
    if (k === "curves") return only(v, curveNames) && Object.values(v).every(validCurve);
    if (k === "hsl") return only(v, hueBands) && Object.values(v).every(b => sliders(b, ["h", "s", "l"]));
    if (k === "wheels") return only(v, wheelNames) && Object.values(v).every(w => sliders(w, ["r", "g", "b", "l"]));
    return validLut(v);
  });
}

const r3 = (n: number) => Math.round(n * 1000) / 1000;
const keep = <T extends object>(o: T): T | undefined => Object.keys(o).length ? o : undefined;

/** Known fields only, in a fixed order, neutral ones dropped. */
export function cleanGrade(g: StudioGrade): StudioGrade {
  const out: StudioGrade = {};
  for (const k of gradeKeys) if (g[k]) out[k] = r3(g[k]!);
  const curves: NonNullable<StudioGrade["curves"]> = {};
  for (const n of curveNames) {
    const c = g.curves?.[n];
    // A straight line from corner to corner changes nothing.
    if (c && !(c.length === 2 && c[0][0] === 0 && c[0][1] === 0 && c[1][0] === 1 && c[1][1] === 1)) curves[n] = c.map(([x, y]) => [r3(x), r3(y)] as CurvePoint);
  }
  const hsl: NonNullable<StudioGrade["hsl"]> = {};
  for (const b of hueBands) {
    const v = g.hsl?.[b];
    const band = v && keep({ ...(v.h ? { h: r3(v.h) } : {}), ...(v.s ? { s: r3(v.s) } : {}), ...(v.l ? { l: r3(v.l) } : {}) });
    if (band) hsl[b] = band;
  }
  const wheels: NonNullable<StudioGrade["wheels"]> = {};
  for (const n of wheelNames) {
    const v = g.wheels?.[n];
    const wheel = v && keep({ ...(v.r ? { r: r3(v.r) } : {}), ...(v.g ? { g: r3(v.g) } : {}), ...(v.b ? { b: r3(v.b) } : {}), ...(v.l ? { l: r3(v.l) } : {}) });
    if (wheel) wheels[n] = wheel;
  }
  const c = keep(curves), h = keep(hsl), w = keep(wheels);
  if (c) out.curves = c;
  if (h) out.hsl = h;
  if (w) out.wheels = w;
  if (g.lut) out.lut = { name: g.lut.name, size: g.lut.size, data: g.lut.data, ...(g.lut.amount !== undefined && g.lut.amount !== 1 ? { amount: r3(g.lut.amount) } : {}) };
  return out;
}

export function validEffects(input: unknown): input is StudioEffect[] | undefined {
  if (input === undefined) return true;
  if (!Array.isArray(input) || !input.length || input.length > MAX_EFFECTS) return false;
  return input.every((e: StudioEffect) => !!e && typeof e === "object" && studioEffectIds.includes(e.id) && between(e.amount, 0, 1) &&
    (e.color === undefined || hex(e.color)) && (e.color2 === undefined || hex(e.color2)) && (e.speed === undefined || between(e.speed, 0, 3)) &&
    Number.isInteger(e.seed) && between(e.seed, 0, 2 ** 31) &&
    (e.grade === undefined || (e.id === "grade" && validGrade(e.grade))));
}

/** Known fields only, in a fixed order. */
export const cleanEffects = (list: StudioEffect[]): StudioEffect[] => list.map(({ id, amount, color, color2, speed, seed, grade }) =>
  ({ id, amount, ...(color ? { color } : {}), ...(color2 ? { color2 } : {}), ...(speed !== undefined ? { speed } : {}), seed, ...(grade ? { grade: cleanGrade(grade) } : {}) }));

/** A new effect with its defaults and a seed. */
export function newEffect(id: StudioEffectId, seed: number): StudioEffect {
  return { id, ...effectDefaults[id], seed: Math.abs(Math.floor(seed)) % 2 ** 31 };
}
