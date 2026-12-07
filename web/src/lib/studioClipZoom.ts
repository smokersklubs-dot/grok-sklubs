/**
 * Zooms and punch-ins inside a picture layer: steps (source time, scale 1–3, centre) with an easing between them
 * (straight, smooth, or with a slight overshoot). Before the first step and after the last one the zoom holds.
 * Also the automatic punch-in: a 115 % zoom on emphasised words, never more than once every 2 seconds.
 *
 * This module must import nothing at run time except the motion maths (the export inlines both as data URLs).
 */
import { easings } from "./studioMotionMath.ts";
import type { StudioZoomKey } from "../../../server/src/studioclips";
import type { StudioWord } from "../../../server/src/studiowords";

export function zoomAt(keys: readonly StudioZoomKey[], t: number): { scale: number; x: number; y: number } {
  if (!keys.length) return { scale: 1, x: 0.5, y: 0.5 };
  const after = keys.findIndex(k => k.t > t);
  const only = (k: StudioZoomKey) => ({ scale: Math.max(1, k.scale), x: k.x, y: k.y });
  if (after === 0) return only(keys[0]);
  if (after < 0) return only(keys[keys.length - 1]);
  const a = keys[after - 1], b = keys[after], u = (t - a.t) / (b.t - a.t);
  const e = b.ease === "linear" ? u : b.ease === "bounce" ? easings.backOut(u) : easings.cubicInOut(u);
  return { scale: Math.max(1, a.scale + (b.scale - a.scale) * e), x: a.x + (b.x - a.x) * e, y: a.y + (b.y - a.y) * e };
}

export const PUNCH_SCALE = 1.15, PUNCH_GAP = 2, PUNCH_RAMP = 0.12;
const ends = (text: string) => /[.!?…]["»”)]*$/u.test(text);

/**
 * Emphasised words: marked by the user, said after a pause (≥ 0.35 s) or ending with « ! ». A punch-in starts
 * on each chosen word and goes back out at the next change; changes are at least PUNCH_GAP seconds apart.
 * `toSource` turns a film time into a source time of the layer (null outside it). Returns zoom steps.
 */
export function punchIns(words: readonly StudioWord[], toSource: (t: number) => number | null, focus = { x: 0.5, y: 0.4 }): StudioZoomKey[] {
  const keys: StudioZoomKey[] = [];
  let lastChange = -Infinity, zoomed = false;
  words.forEach((w, i) => {
    const previous = words[i - 1];
    const emphasised = w.em || /!$/.test(w.text) || (previous && (w.start - previous.end >= 0.35 || ends(previous.text)));
    if (!emphasised || w.start - lastChange < PUNCH_GAP || keys.length >= 118) return;
    const at = toSource(w.start);
    if (at === null) return;
    const scale = zoomed ? 1 : PUNCH_SCALE;
    const before = keys.at(-1);
    const hold = Math.max(at - PUNCH_RAMP, before ? before.t + 0.001 : 0);
    keys.push({ t: Math.round(hold * 1000) / 1000, scale: zoomed ? PUNCH_SCALE : 1, ...focus });
    keys.push({ t: Math.round(Math.max(at, hold + 0.001) * 1000) / 1000, scale, ...focus, ease: "smooth" });
    zoomed = !zoomed;
    lastChange = w.start;
  });
  return keys;
}
