/**
 * Motion layers of the video studio (code-composed scenes): text, shapes, solid colours, procedural backgrounds,
 * adjustment layers and groups with their own local clock, each with keyframes on any animatable property, effects
 * from the studio's own list (studioeffects.ts) and an optional mask. A preset of the catalogue (studiomotionpresets.ts)
 * is stored as a group of these layers. Every field is optional on the project: a montage without `layers` renders
 * exactly as before. The drawing is in web/src/lib/studioLayers.ts (the same code in the preview and the export).
 *
 * Positions and sizes are shares of the frame (x, w of its width; y, h of its height), times are seconds: a layer's
 * `start` is in seconds of the film, or of its group's own clock when it has a parent; keyframe times are seconds
 * from the layer's own start.
 *
 * This module must not import anything at run time (the export runs it in a browser, and the web tests in plain Node):
 * the effects checker of studioeffects.ts is passed in by the callers.
 */
import type { StudioEffect } from "./studioeffects.js";

export const layerKinds = ["text", "shape", "solid", "background", "adjust", "group"] as const;
export type StudioLayerKind = (typeof layerKinds)[number];
export const layerShapes = ["rect", "ellipse", "polygon", "star", "line", "ring", "arrow"] as const;
export const layerFonts = ["sans", "serif", "mono", "rounded", "condensed"] as const;
export const layerBlends = ["normal", "multiply", "screen", "overlay", "lighten", "darken", "add"] as const;
export const layerReveals = ["letters", "words", "rise", "wipe"] as const;
export const layerBackgrounds = ["gradient", "clouds", "waves", "grid", "dots", "stars", "shapes"] as const;
export const layerEases = ["linear", "ease", "in", "out", "back", "elastic", "spring", "steps"] as const;
/** Numeric properties that keyframes may animate. */
export const numericProps = ["x", "y", "w", "h", "scale", "rotation", "opacity", "trim", "progress", "size", "strokeWidth", "radius"] as const;
/** Colour properties that keyframes may animate (mixed in a perceptual colour space). */
export const colorProps = ["color", "fill", "stroke"] as const;
export type StudioLayerEase = (typeof layerEases)[number];
export type NumericProp = (typeof numericProps)[number];
export type ColorProp = (typeof colorProps)[number];
/** A colour: #rrggbb, or @1, @2, @3 for the project's brand colours (so a brand change updates every layer). */
export type StudioColor = string;

export interface StudioLayerKey { p: NumericProp | ColorProp; t: number; v: number | StudioColor; e?: StudioLayerEase }
/** The preset a group was made from: changing its inputs or length rebuilds the group (break apart removes this). */
export interface StudioLayerPreset { id: string; values: Record<string, string | number | string[]> }
export interface StudioCount { from: number; to: number; decimals?: number; prefix?: string; suffix?: string }

export interface StudioLayer {
  id: string;
  kind: StudioLayerKind;
  name?: string;
  start: number;
  length: number;
  parent?: string;
  off?: true;
  x?: number; y?: number; w?: number; h?: number;
  ax?: number; ay?: number;
  scale?: number; rotation?: number; opacity?: number;
  blend?: (typeof layerBlends)[number];
  /** Another layer of the same group used as a mask (its shape and opacity cut this one); `maskInvert` keeps the outside. */
  mask?: string;
  maskInvert?: true;
  /** Feather radius as a share of the shorter frame dimension. */
  maskFeather?: number;
  // Text
  text?: string;
  font?: (typeof layerFonts)[number];
  weight?: number;
  /** Text size as a share of the frame height (shrinks to fit `w`, then wraps). */
  size?: number;
  color?: StudioColor;
  align?: "left" | "center" | "right";
  upper?: true;
  /** How `progress` (0–1) reveals the text; without it the text is fully shown. */
  reveal?: (typeof layerReveals)[number];
  progress?: number;
  /** A number rolling from `from` to `to` as `progress` goes from 0 to 1 (replaces the text). */
  count?: StudioCount;
  // Shapes, solids, backgrounds
  shape?: (typeof layerShapes)[number];
  sides?: number;
  radius?: number;
  fill?: StudioColor | "none";
  stroke?: StudioColor;
  strokeWidth?: number;
  /** Share of the outline drawn (a line drawing itself, a ring filling): 0–1. */
  trim?: number;
  /** Points of a line, in shares of the layer's box (0–1). */
  points?: [number, number][];
  bg?: (typeof layerBackgrounds)[number];
  speed?: number;
  seed?: number;
  /** Audio-reactive: how much the layer swells on each beat of the music (0–1). */
  pulse?: number;
  effects?: StudioEffect[];
  keys?: StudioLayerKey[];
  preset?: StudioLayerPreset;
}
export interface StudioBrand { colors: [StudioColor, StudioColor, StudioColor] }

export const MAX_LAYERS = 240;
export const MAX_LAYER_KEYS = 96;
export const MAX_LAYER_DEPTH = 3;
export const MAX_LINE_POINTS = 48;
export const defaultBrand: StudioBrand = { colors: ["#6c4cf5", "#ffcf3d", "#ffffff"] };

const between = (n: unknown, low: number, high: number): n is number => typeof n === "number" && Number.isFinite(n) && n >= low && n <= high;
const among = <T extends string>(list: readonly T[], v: unknown): v is T => typeof v === "string" && (list as readonly string[]).includes(v);
const hex = /^#[0-9a-f]{6}$/i;
export const validColor = (v: unknown): v is StudioColor => typeof v === "string" && (hex.test(v) || /^@[123]$/.test(v));
const optional = (v: unknown, check: (v: unknown) => boolean) => v === undefined || check(v);
const text = (max: number) => (v: unknown) => typeof v === "string" && v.length <= max;

export function validBrand(v: unknown): v is StudioBrand | undefined {
  if (v === undefined) return true;
  const b = v as StudioBrand;
  return !!b && typeof b === "object" && Array.isArray(b.colors) && b.colors.length === 3 && b.colors.every(c => typeof c === "string" && hex.test(c));
}

function validKeys(l: StudioLayer): boolean {
  if (l.keys === undefined) return true;
  if (!Array.isArray(l.keys) || !l.keys.length || l.keys.length > MAX_LAYER_KEYS) return false;
  const last = new Map<string, number>();
  for (const k of l.keys) {
    if (!k || typeof k !== "object" || !between(k.t, 0, l.length + 0.000001) || !optional(k.e, v => among(layerEases, v))) return false;
    if (among(numericProps, k.p)) { if (!between(k.v, -3600, 3600)) return false; }
    else if (among(colorProps, k.p)) { if (!validColor(k.v)) return false; }
    else return false;
    // Keyframes of one property go forward in time.
    if ((last.get(k.p) ?? -1) >= k.t) return false;
    last.set(k.p, k.t);
  }
  return true;
}

function validCount(c: unknown) {
  const n = c as StudioCount;
  return !!n && typeof n === "object" && between(n.from, -1e12, 1e12) && between(n.to, -1e12, 1e12) &&
    optional(n.decimals, v => Number.isInteger(v) && between(v, 0, 3)) && optional(n.prefix, text(12)) && optional(n.suffix, text(12));
}

function validPreset(p: unknown) {
  const v = p as StudioLayerPreset;
  if (!v || typeof v !== "object" || typeof v.id !== "string" || !/^[a-z0-9-]{1,40}$/.test(v.id) || !v.values || typeof v.values !== "object") return false;
  const entries = Object.entries(v.values);
  return entries.length <= 16 && entries.every(([k, x]) => /^[a-z][a-zA-Z0-9]{0,23}$/.test(k) &&
    (typeof x === "string" ? x.length <= 300 : typeof x === "number" ? Number.isFinite(x) : Array.isArray(x) && x.length <= 12 && x.every(i => typeof i === "string" && i.length <= 120)));
}

/** One layer's own fields (not its place in the tree). */
function validLayer(l: StudioLayer, duration: number, validEffects: (v: unknown) => boolean): boolean {
  return !!l && typeof l === "object" && typeof l.id === "string" && /^[\w-]{1,64}$/.test(l.id) && among(layerKinds, l.kind) &&
    optional(l.name, text(80)) && between(l.start, 0, duration + 0.000001) && between(l.length, 0.04, 300) &&
    optional(l.off, v => v === true) &&
    optional(l.x, v => between(v, -2, 3)) && optional(l.y, v => between(v, -2, 3)) &&
    optional(l.w, v => between(v, 0, 4)) && optional(l.h, v => between(v, 0, 4)) &&
    optional(l.ax, v => between(v, 0, 1)) && optional(l.ay, v => between(v, 0, 1)) &&
    optional(l.scale, v => between(v, 0, 20)) && optional(l.rotation, v => between(v, -3600, 3600)) && optional(l.opacity, v => between(v, 0, 1)) &&
    optional(l.blend, v => among(layerBlends, v)) && optional(l.maskInvert, v => v === true) && optional(l.maskFeather,v=>!!l.mask&&between(v,0,.1)) &&
    optional(l.text, text(300)) && optional(l.font, v => among(layerFonts, v)) &&
    optional(l.weight, v => Number.isInteger(v) && between(v, 100, 900)) && optional(l.size, v => between(v, 0.005, 0.6)) &&
    optional(l.color, validColor) && optional(l.align, v => v === "left" || v === "center" || v === "right") &&
    optional(l.upper, v => v === true) && optional(l.reveal, v => among(layerReveals, v)) && optional(l.progress, v => between(v, 0, 1)) &&
    optional(l.count, validCount) &&
    optional(l.shape, v => among(layerShapes, v)) && optional(l.sides, v => Number.isInteger(v) && between(v, 3, 12)) &&
    optional(l.radius, v => between(v, 0, 0.5)) && optional(l.fill, v => v === "none" || validColor(v)) && optional(l.stroke, validColor) &&
    optional(l.strokeWidth, v => between(v, 0, 0.2)) && optional(l.trim, v => between(v, 0, 1)) &&
    optional(l.points, v => Array.isArray(v) && v.length >= 2 && v.length <= MAX_LINE_POINTS &&
      v.every(p => Array.isArray(p) && p.length === 2 && between(p[0], -1, 2) && between(p[1], -1, 2))) &&
    optional(l.bg, v => among(layerBackgrounds, v)) && optional(l.speed, v => between(v, 0, 4)) &&
    optional(l.seed, v => Number.isInteger(v) && between(v, 0, 2 ** 31)) && optional(l.pulse, v => between(v, 0, 1)) &&
    validEffects(l.effects) && validKeys(l) && optional(l.preset, validPreset) &&
    (l.preset === undefined || l.kind === "group");
}

/**
 * The motion layers of a montage: unique ids, parents that are groups listed before their children (at most three
 * levels), masks that point at a layer of the same group, and every layer inside the film (children inside their group).
 */
export function validLayers(input: unknown, duration: number, validEffects: (v: unknown) => boolean): input is StudioLayer[] | undefined {
  if (input === undefined) return true;
  if (!Array.isArray(input) || !input.length || input.length > MAX_LAYERS) return false;
  const seen = new Map<string, StudioLayer>();
  const depth = new Map<string, number>();
  for (const l of input as StudioLayer[]) {
    if (!validLayer(l, duration, validEffects) || seen.has(l.id)) return false;
    if (l.parent !== undefined) {
      const parent = seen.get(l.parent);
      if (!parent || parent.kind !== "group" || l.start + l.length > parent.length + 0.000001) return false;
      depth.set(l.id, depth.get(l.parent)! + 1);
      if (depth.get(l.id)! > MAX_LAYER_DEPTH) return false;
    } else {
      if (l.start + l.length > duration + 0.000001) return false;
      depth.set(l.id, 1);
    }
    seen.set(l.id, l);
  }
  for (const l of input as StudioLayer[]) {
    if (l.mask === undefined) continue;
    const m = seen.get(l.mask);
    if (typeof l.mask !== "string" || !m || m.id === l.id || m.parent !== l.parent || m.kind === "group" || m.kind === "adjust") return false;
  }
  return true;
}

const fields = ["id", "kind", "name", "start", "length", "parent", "off", "x", "y", "w", "h", "ax", "ay", "scale", "rotation", "opacity", "blend",
  "mask", "maskInvert", "maskFeather", "text", "font", "weight", "size", "color", "align", "upper", "reveal", "progress", "count", "shape", "sides", "radius",
  "fill", "stroke", "strokeWidth", "trim", "points", "bg", "speed", "seed", "pulse"] as const;

/** A clean copy of valid layers: known fields only, in a fixed order (the same project always gives the same file). */
export function cleanLayers(layers: StudioLayer[], cleanEffects: (e: StudioEffect[]) => StudioEffect[]): StudioLayer[] {
  return layers.map(l => {
    const out: Record<string, unknown> = {};
    for (const f of fields) {
      const v = l[f];
      if (v === undefined) continue;
      out[f] = f === "points" ? (v as [number, number][]).map(([a, b]) => [a, b])
        : f === "count" ? { ...(v as StudioCount) } : typeof v === "string" && (f === "text" || f === "name") ? v.slice(0, 300) : v;
    }
    if (l.effects?.length) out.effects = cleanEffects(l.effects);
    if (l.keys?.length) out.keys = l.keys.map(({ p, t, v, e }) => ({ p, t, v, ...(e ? { e } : {}) }));
    if (l.preset) out.preset = { id: l.preset.id, values: { ...l.preset.values } };
    return out as unknown as StudioLayer;
  });
}

/** The ids of a layer and all the layers inside it (a group's children, theirs, and so on). */
export function layerFamily(layers: StudioLayer[], id: string): Set<string> {
  const family = new Set([id]);
  for (const l of layers) if (l.parent && family.has(l.parent)) family.add(l.id);
  return family;
}

/** A colour of a layer, with the brand colours resolved (@1, @2, @3). */
export function resolveColor(c: StudioColor | undefined, brand: StudioBrand | undefined, fallback: string): string {
  if (!c) return fallback;
  if (c[0] === "@") return (brand ?? defaultBrand).colors[Number(c[1]) - 1] ?? fallback;
  return c;
}
