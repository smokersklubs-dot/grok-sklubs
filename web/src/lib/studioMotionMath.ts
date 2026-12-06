/**
 * The time model of the studio's renderer, written by the team from standard formulas: frames, sequences with
 * their own clock, interpolation with easing, physical springs, colours mixed in a perceptual colour space,
 * text fitting, and typed template inputs. Every function is pure: the look of a frame depends only on its number,
 * so any frame can be drawn alone, in any order (preview, export, stills, several workers).
 *
 * This module must not import anything at run time (the export inlines it as a data URL).
 */

export type Easing = (x: number) => number;
const clamp01 = (n: number) => (n <= 0 ? 0 : n >= 1 ? 1 : n);

/** Easing curves (input and output 0–1 at the ends; back and elastic overshoot in between). */
export const easings = {
  linear: (x: number) => x,
  cubicIn: (x: number) => x * x * x,
  cubicOut: (x: number) => 1 - Math.pow(1 - x, 3),
  cubicInOut: (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2),
  /** Ends a little past the target, then settles (overshoot ≈ 10 %). */
  backOut: (x: number) => { const c = 1.70158; return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2); },
  elasticOut: (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : Math.pow(2, -10 * x) * Math.sin((x * 10 - 0.75) * (2 * Math.PI) / 3) + 1),
} satisfies Record<string, Easing>;
/** A staircase of `n` equal steps. */
export const steps = (n: number): Easing => x => Math.min(1, Math.floor(clamp01(x) * n) / n);

/** The frame number of time `t` at `fps` (frame 0 is the first one; a frame shows from its start). */
export const frameAt = (t: number, fps: number) => Math.floor(t * fps + 1e-6);
export const timeOf = (frame: number, fps: number) => frame / fps;

/**
 * Maps `value` from the range `input` to the range `output` (both ascending lists of the same length, at least 2),
 * with an easing on each piece. Outside the input range it is clamped unless `extrapolate` is set.
 */
export function interpolate(value: number, input: readonly number[], output: readonly number[],
  options: { easing?: Easing; extrapolate?: boolean } = {}): number {
  if (input.length < 2 || input.length !== output.length) throw new Error("interpolate: ranges of the same length (2 or more)");
  for (let i = 1; i < input.length; i++) if (!(input[i] > input[i - 1])) throw new Error("interpolate: input must rise");
  let i = 1;
  while (i < input.length - 1 && value > input[i]) i++;
  const a = input[i - 1], b = input[i];
  let u = (value - a) / (b - a);
  if (!options.extrapolate) u = clamp01(u);
  const e = options.easing ? (u >= 0 && u <= 1 ? options.easing(u) : u) : u;
  return output[i - 1] + (output[i] - output[i - 1]) * e;
}

/** A sequence: the local frame of an item that starts at `from` (null before it starts or once it has ended). */
export function localFrame(frame: number, from: number, length = Infinity): number | null {
  const local = frame - from;
  return local < 0 || local >= length ? null : local;
}
/** A series: sequences laid end to end; returns where each one starts. */
export function series(lengths: readonly number[], overlap: readonly number[] = []): number[] {
  const starts: number[] = [];
  let at = 0;
  lengths.forEach((n, i) => { starts.push(at); at += n - (overlap[i] ?? 0); });
  return starts;
}

/**
 * A damped spring from 0 to 1 (stiffness, damping and mass as in physics), sampled at `frame`.
 * With `settle`, time is scaled so that the spring stays within 0.5 % of its target after that many frames.
 */
export function spring(frame: number, fps: number, config: { stiffness?: number; damping?: number; mass?: number; settle?: number } = {}): number {
  const k = config.stiffness ?? 100, c = config.damping ?? 10, m = config.mass ?? 1;
  const value = (t: number) => {
    if (t <= 0) return 0;
    const w0 = Math.sqrt(k / m), zeta = c / (2 * Math.sqrt(k * m));
    if (zeta < 1) {
      const wd = w0 * Math.sqrt(1 - zeta * zeta);
      return 1 - Math.exp(-zeta * w0 * t) * (Math.cos(wd * t) + (zeta * w0 / wd) * Math.sin(wd * t));
    }
    if (zeta === 1) return 1 - Math.exp(-w0 * t) * (1 + w0 * t);
    const r1 = -w0 * (zeta - Math.sqrt(zeta * zeta - 1)), r2 = -w0 * (zeta + Math.sqrt(zeta * zeta - 1));
    return 1 - (r2 * Math.exp(r1 * t) - r1 * Math.exp(r2 * t)) / (r2 - r1);
  };
  let t = frame / fps;
  if (config.settle) {
    const key = k + "/" + c + "/" + m;
    const natural = settled.get(key) ?? settleTime(value);
    settled.set(key, natural);
    t *= natural / (config.settle / fps);
    if (frame >= config.settle && Math.abs(value(t) - 1) > 0.005) return 1;
  }
  return value(t);
}
const settled = new Map<string, number>();
/** The time after which a spring curve stays within 0.5 % of 1 (searched on a fine grid). */
function settleTime(value: (t: number) => number) {
  let last = 0;
  for (let t = 0; t < 60; t += 0.002) if (Math.abs(value(t) - 1) > 0.005) last = t;
  return last + 0.002;
}

// Colours: mixed in Oklab (a perceptual space), so a mix never turns muddy or too dark in the middle.
type Rgb = [number, number, number];
const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
const toGamma = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);
export function hexToRgb(hex: string): Rgb {
  const n = parseInt(hex.replace("#", ""), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function rgbToOklab([r, g, b]: Rgb): Rgb {
  const [R, G, B] = [r, g, b].map(v => toLinear(v / 255));
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
function oklabToRgb([L, a, b]: Rgb): Rgb {
  const l = Math.pow(L + 0.3963377774 * a + 0.2158037573 * b, 3);
  const m = Math.pow(L - 0.1055613458 * a - 0.0638541728 * b, 3);
  const s = Math.pow(L - 0.0894841775 * a - 1.291485548 * b, 3);
  const rgb = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
  return rgb.map(v => Math.round(clamp01(toGamma(v)) * 255)) as Rgb;
}
/** The colour `p` (0–1) of the way from `from` to `to` (#rrggbb), as a CSS colour. */
export function mixColor(from: string, to: string, p: number): string {
  const a = rgbToOklab(hexToRgb(from)), b = rgbToOklab(hexToRgb(to)), u = clamp01(p);
  const [r, g, bl] = oklabToRgb([a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u]);
  return `rgb(${r},${g},${bl})`;
}

/** The largest font size (from `max` down to `min`) at which `text` fits `width`, measured with `measure`. */
export function fitText(measure: (size: number) => number, width: number, max: number, min: number): number {
  // Whole sizes only: the same text gets the same size on every machine.
  let low = Math.ceil(min), high = Math.floor(max);
  if (measure(high) <= width) return high;
  if (measure(low) > width) return low;
  while (high - low > 1) {
    const mid = Math.floor((low + high) / 2);
    if (measure(mid) <= width) low = mid; else high = mid;
  }
  return low;
}

/** A typed input of a composition template, with its default and limits. */
export type TemplateInput =
  | { kind: "text"; default: string; max: number }
  | { kind: "color"; default: string }
  | { kind: "number"; default: number; min: number; max: number }
  | { kind: "media"; default: string }
  | { kind: "list"; default: string[]; max: number; itemMax: number };
export type TemplateValues = Record<string, string | number | string[]>;

/**
 * The inputs of one render of a template: missing ones take their default, wrong ones are refused with a message
 * naming the input (in English for the bot; the editor shows its own words).
 */
export function templateValues(schema: Record<string, TemplateInput>, given: Record<string, unknown>): { values: TemplateValues } | { error: string } {
  const values: TemplateValues = {};
  for (const key of Object.keys(given)) if (!(key in schema)) return { error: `Unknown input "${key}".` };
  for (const [key, input] of Object.entries(schema)) {
    const v = given[key] ?? input.default;
    if (input.kind === "text" && (typeof v !== "string" || v.length > input.max)) return { error: `"${key}" must be a text of at most ${input.max} characters.` };
    if (input.kind === "color" && (typeof v !== "string" || !/^#[0-9a-f]{6}$/i.test(v))) return { error: `"${key}" must be a colour like #ff8800.` };
    if (input.kind === "number" && (typeof v !== "number" || !Number.isFinite(v) || v < input.min || v > input.max)) return { error: `"${key}" must be a number from ${input.min} to ${input.max}.` };
    if (input.kind === "media" && (typeof v !== "string" || (v !== "" && !/^uploads\/[^/\\]{1,180}$/.test(v)))) return { error: `"${key}" must be a file of the library.` };
    if (input.kind === "list" && (!Array.isArray(v) || v.length > input.max || v.some(item => typeof item !== "string" || item.length > input.itemMax))) return { error: `"${key}" must be a list of at most ${input.max} texts.` };
    values[key] = v as string | number | string[];
  }
  return { values };
}
