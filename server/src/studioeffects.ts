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
  // Procedural atmosphere and celebration
  "embers", "rain", "confetti",
  "exposure", "contrast", "saturation", "temperature", "snow", "dust",
  "grade-cinema", "grade-faded", "grade-cool", "grade-custom",
] as const;
export type StudioEffectId = (typeof studioEffectIds)[number];
/** The sliders each effect shows besides its strength. */
export const effectControls: Record<StudioEffectId, ("color" | "color2" | "speed")[]> = {
  grain: ["speed"], vignette: [], leaks: ["color", "speed"], glow: [], chroma: [], vhs: ["speed"], mosaic: [],
  duotone: ["color", "color2"], halftone: ["color"], poster: [], dream: [], mono: [], sharpen: [],
  blur: [], shine: ["color", "speed"], shadow: ["color"],
  "grade-cinema": [], "grade-faded": [], "grade-cool": [], "grade-custom": [],
  exposure: [], contrast: [], saturation: [], temperature: ["color"], snow: ["color", "speed"], dust: ["color", "speed"],
  embers: ["color", "speed"], rain: ["color", "speed"], confetti: ["color", "color2", "speed"],
};
/** Default strength and colours of an effect when it is added. */
export const effectDefaults: Record<StudioEffectId, { amount: number; color?: string; color2?: string; speed?: number }> = {
  grain: { amount: 0.35, speed: 1 }, vignette: { amount: 0.5 }, leaks: { amount: 0.5, color: "#ff8a3d", speed: 1 }, glow: { amount: 0.45 },
  chroma: { amount: 0.4 }, vhs: { amount: 0.5, speed: 1 }, mosaic: { amount: 0.4 }, duotone: { amount: 1, color: "#1d1647", color2: "#ffcf3d" },
  halftone: { amount: 0.6, color: "#111111" }, poster: { amount: 0.6 }, dream: { amount: 0.5 }, mono: { amount: 0.8 }, sharpen: { amount: 0.4 },
  blur: { amount: 0.4 }, shine: { amount: 0.6, color: "#ffffff", speed: 1 }, shadow: { amount: 0.5, color: "#000000" },
  "grade-cinema": { amount: .65 }, "grade-faded": { amount: .65 }, "grade-cool": { amount: .65 }, "grade-custom": { amount: 1 },
  exposure: { amount: 0.25 }, contrast: { amount: 0.35 }, saturation: { amount: 0.35 }, temperature: { amount: 0.3, color: "#ffb36b" },
  snow: { amount: 0.45, color: "#ffffff", speed: 1 }, dust: { amount: 0.35, color: "#f5d6a5", speed: 1 },
  embers: { amount: 0.4, color: "#ff9452", speed: 1 }, rain: { amount: 0.45, color: "#c5e1ff", speed: 1 }, confetti: { amount: 0.5, color: "#ffcb68", color2: "#67d2cf", speed: 1 },
};
/** Effects that only make sense on a drawn layer (text, shape): they use the layer's own outline. */
export const layerOnlyEffects: readonly StudioEffectId[] = ["shine", "shadow"];

export interface StudioEffect { id: StudioEffectId; amount: number; color?: string; color2?: string; speed?: number; seed: number; lut?: {size:number;rgb:string} }
export const MAX_EFFECTS = 6;

/** Stylised transitions between shots, added to the classic ones of studiopresets.ts. */
export const stylizedTransitions = ["wipe-circle", "wipe-diamond", "wipe-bars", "dissolve-noise", "glitch", "flash", "fold",
  "zoom-through", "pixelate", "ripple", "strips", "sweep", "soft-reveal"] as const;
export type StylizedTransition = (typeof stylizedTransitions)[number];

const between = (n: unknown, low: number, high: number): n is number => typeof n === "number" && Number.isFinite(n) && n >= low && n <= high;
const hex = (v: unknown) => typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v);

export function validCustomLut(v:unknown):v is {size:number;rgb:string}{
  if(!v||typeof v!=="object"||Array.isArray(v))return false;
  const x=v as {size:number;rgb:string};
  return Object.keys(x).sort().join(",")==="rgb,size"&&Number.isInteger(x.size)&&x.size>=2&&x.size<=17&&typeof x.rgb==="string"&&x.rgb.length===x.size**3*6&&/^[0-9a-f]+$/.test(x.rgb);
}
export function validEffects(input: unknown): input is StudioEffect[] | undefined {
  if (input === undefined) return true;
  if (!Array.isArray(input) || !input.length || input.length > MAX_EFFECTS) return false;
  return input.every((e: StudioEffect) => !!e && typeof e === "object" && studioEffectIds.includes(e.id) && between(e.amount, 0, 1) &&
    (e.color === undefined || hex(e.color)) && (e.color2 === undefined || hex(e.color2)) && (e.speed === undefined || between(e.speed, 0, 3)) &&
    Number.isInteger(e.seed) && between(e.seed, 0, 2 ** 31) && (e.id==="grade-custom"?validCustomLut(e.lut):e.lut===undefined));
}

/** Known fields only, in a fixed order. */
export const cleanEffects = (list: StudioEffect[]): StudioEffect[] => list.map(({ id, amount, color, color2, speed, seed, lut }) =>
  ({ id, amount, ...(color ? { color } : {}), ...(color2 ? { color2 } : {}), ...(speed !== undefined ? { speed } : {}), seed, ...(lut?{lut:{size:lut.size,rgb:lut.rgb}}:{}) }));

/** A new effect with its defaults and a seed. */
export function newEffect(id: StudioEffectId, seed: number): StudioEffect {
  return { id, ...effectDefaults[id], seed: Math.abs(Math.floor(seed)) % 2 ** 31 };
}
