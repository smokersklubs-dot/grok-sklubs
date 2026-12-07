/**
 * F4 — reframing that follows the subject. A video shot shown in another format (16:9 rush in a 9:16 film, 1:1, 4:5…)
 * keeps its subject in view: the rush is analysed on the bot's Linux desktop (templates/moneyprinter/reframe.py,
 * 6 analysis frames per second), then the subject positions are turned here into a calm camera path: a dead zone
 * (no move while the subject stays in the middle 20 % of the crop), a speed limit, eased glides, and hard cuts for
 * big jumps. Keyframes the user places by dragging the frame are kept, and the smoothing goes through them.
 *
 * The path is what is drawn (web/src/lib/studioPresets.ts trackAt, same code in the preview and the export). The
 * server recomputes it from `seen` and `manual` on every save, so a stored path always matches its inputs.
 *
 * This module has no runtime import: the editor uses it directly to redraw the path while the user drags.
 */

export const studioTrackModes = ["auto", "glide", "cut"] as const;
export type StudioTrackMode = (typeof studioTrackModes)[number];
/** One point of the camera path: the subject position (0–1 of the source) at `t` seconds of the rush. `cut`: it jumps there. */
export interface StudioTrackKey { t: number; x: number; y: number; cut?: true }
/** A frame position the user chose by dragging the box, at `t` seconds of the rush. */
export interface StudioTrackManual { t: number; x: number; y: number }
export interface StudioTrack {
  /** The rush the track was made for: a shot whose media changed loses its track. */
  of: string;
  /** auto: glide for a move shorter than 30 % of the picture width, cut otherwise; glide or cut: always. */
  mode: StudioTrackMode;
  /** The visible part of the source on each axis (0–1), from the sizes of the rush and of the film. */
  crop: [number, number];
  /** The subject per analysis frame: [t, x, y] (seconds of the rush, position 0–1); x = -1 when nobody was found. Times are
   * in the rush, not in the shot, so trimming or splitting the shot keeps the path in place. */
  seen: [number, number, number][];
  manual?: StudioTrackManual[];
  path: StudioTrackKey[];
  /** Split view (two people): the frame shows two stacked crops of the rush, each half of the film's height. The
   * track above is the top half (the person on the left at the start); `split` follows the other person in the
   * bottom half, with the same crop (made for a half-height frame) and mode. */
  split?: StudioTrackSplit;
}
export interface StudioTrackSplit { seen: [number, number, number][]; manual?: StudioTrackManual[]; path: StudioTrackKey[] }

export const MAX_TRACK_SEEN = 1200, MAX_TRACK_MANUAL = 60, MAX_TRACK_KEYS = 400;
/** Half the dead zone, as a share of the crop (the middle 20 % of the crop). */
export const DEAD_ZONE = 0.1;
/** Seconds the subject must stay out of the dead zone before the camera moves (a quick head turn does not move it). */
export const SETTLE = 0.3;
export const GLIDE_MIN = 0.4, GLIDE_SPEED = 0.5, CUT_FROM = 0.3;
/** Seconds a frame placed by the user holds before the tracking takes over again. */
export const MANUAL_HOLD = 1.5;

const r3 = (n: number) => Math.round(n * 1000) / 1000;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const median = (values: number[]) => [...values].sort((a, b) => a - b)[values.length >> 1];

/** The visible share of the source on each axis when a `sw`×`sh` rush fills a `fw`×`fh` film (cover). */
export function cropOf(sw: number, sh: number, fw: number, fh: number): [number, number] {
  const s = Math.max(fw / sw, fh / sh);
  return [r3(clamp(fw / (sw * s), 0.01, 1)), r3(clamp(fh / (sh * s), 0.01, 1))];
}

/**
 * The camera path (in seconds of the rush) from the subject positions `seen`, the user's frames `manual`, the
 * follow `mode` and the visible share `crop`. With nobody seen, the shot's fixed focus point (or the centre) is used.
 */
export function trackPath(seen: readonly (readonly number[])[], manual: readonly StudioTrackManual[] | undefined, mode: StudioTrackMode,
  crop: readonly [number, number], fallback?: { x: number; y: number }): StudioTrackKey[] {
  const [cw, ch] = crop;
  const fit = (x: number, y: number) => ({ x: r3(cw >= 1 ? 0.5 : clamp(x, cw / 2, 1 - cw / 2)), y: r3(ch >= 1 ? 0.5 : clamp(y, ch / 2, 1 - ch / 2)) });
  const samples = seen;
  // Gaps (nobody seen) hold the last position; before the first sighting, the first one; nobody at all: the fixed focus.
  const firstSeen = samples.find(s => s[1] >= 0);
  let last = firstSeen ? { x: firstSeen[1], y: firstSeen[2] } : (fallback ?? { x: 0.5, y: 0.45 });
  const raw = samples.map(s => { if (s[1] >= 0) last = { x: s[1], y: s[2] }; return { t: s[0], ...last }; });
  // A median of 5 frames removes single wrong detections.
  const target = raw.map((s, i) => {
    const near = raw.slice(Math.max(0, i - 2), i + 3);
    return { t: s.t, ...fit(median(near.map(n => n.x)), median(near.map(n => n.y))) };
  });
  const marks = [...(manual ?? [])].sort((a, b) => a.t - b.t).map(m => ({ t: m.t, ...fit(m.x, m.y) }));
  const begin = target[0]?.t ?? marks[0]?.t ?? 0;
  const start = marks[0] && marks[0].t <= begin + 0.05 ? marks[0] : target[0] ?? { t: begin, ...fit(last.x, last.y) };
  const keys: StudioTrackKey[] = [{ t: r3(Math.min(begin, start.t)), x: start.x, y: start.y }];
  let cam = { x: start.x, y: start.y }, busyUntil = 0, holdUntil = marks[0] === start ? MANUAL_HOLD : 0, outSince = -1, m = marks[0] === start ? 1 : 0;
  const push = (k: StudioTrackKey) => {
    const prev = keys[keys.length - 1];
    k = { ...k, t: r3(Math.max(k.t, prev.t + 0.001)) };
    if (prev.x === k.x && prev.y === k.y) return;
    keys.push(k);
  };
  // The camera stays where it is until `t` (the start of a glide).
  const hold = (t: number) => { if (t - keys[keys.length - 1].t > 0.001) keys.push({ t: r3(t), x: cam.x, y: cam.y }); };
  const moveTo = (t: number, to: { x: number; y: number }, how: "glide" | "cut") => {
    if (to.x === cam.x && to.y === cam.y) return;
    if (how === "cut") push({ t, x: to.x, y: to.y, cut: true });
    else {
      const d = Math.hypot(to.x - cam.x, to.y - cam.y), length = Math.max(GLIDE_MIN, d / GLIDE_SPEED);
      hold(t);
      push({ t: t + length, x: to.x, y: to.y });
      busyUntil = t + length;
    }
    cam = { x: to.x, y: to.y };
  };
  const howFor = (to: { x: number; y: number }) => mode === "cut" ? "cut" : mode === "glide" ? "glide" : Math.abs(to.x - cam.x) < CUT_FROM && Math.abs(to.y - cam.y) < CUT_FROM ? "glide" : "cut";
  for (const s of target) {
    // A frame placed by the user: the camera reaches it at its time (a glide of GLIDE_MIN), then holds it a moment.
    while (m < marks.length && marks[m].t <= s.t) {
      const mark = marks[m++];
      if (mark.x !== cam.x || mark.y !== cam.y) {
        const from = Math.max(keys[keys.length - 1].t, mark.t - GLIDE_MIN);
        hold(from);
        push({ t: mark.t, x: mark.x, y: mark.y });
        cam = { x: mark.x, y: mark.y };
      }
      holdUntil = mark.t + MANUAL_HOLD; busyUntil = Math.max(busyUntil, mark.t); outSince = -1;
    }
    if (s.t < busyUntil || s.t < holdUntil) continue;
    const out = Math.abs(s.x - cam.x) > DEAD_ZONE * cw || Math.abs(s.y - cam.y) > DEAD_ZONE * ch;
    if (!out) { outSince = -1; continue; }
    if (outSince < 0) outSince = s.t;
    if (s.t - outSince + 1e-9 < SETTLE) continue;
    moveTo(s.t, s, howFor(s));
    outSince = -1;
    if (keys.length >= MAX_TRACK_KEYS - 3) break;
  }
  while (m < marks.length && keys.length < MAX_TRACK_KEYS - 2) {
    const mark = marks[m++];
    const from = Math.max(keys[keys.length - 1].t, mark.t - GLIDE_MIN);
    hold(from);
    push({ t: mark.t, x: mark.x, y: mark.y });
    cam = { x: mark.x, y: mark.y };
  }
  return keys.slice(0, MAX_TRACK_KEYS);
}

const unitOr = (n: unknown, lo = 0) => typeof n === "number" && Number.isFinite(n) && n >= lo && n <= 1;
const time = (n: unknown) => typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= 86400;

/**
 * A stored track, checked and with its path recomputed (null when invalid; undefined when it was made for another rush,
 * after the shot's media was replaced: it is dropped). Fields are copied in a fixed order.
 */
export function validTrack(value: unknown, media: string, fallback?: { x: number; y: number }): StudioTrack | null | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  if (typeof v.of !== "string") return null;
  if (v.of !== media) return undefined;
  if (!studioTrackModes.includes(v.mode as StudioTrackMode)) return null;
  const crop = v.crop;
  if (!Array.isArray(crop) || crop.length !== 2 || !crop.every(c => unitOr(c) && (c as number) >= 0.01)) return null;
  if (!validSeen(v.seen) || !validManual(v.manual)) return null;
  const sp = v.split as Record<string, unknown> | undefined;
  if (sp !== undefined && (!sp || typeof sp !== "object" || Array.isArray(sp) || !validSeen(sp.seen) || !validManual(sp.manual) ||
    Object.keys(sp).some(k => !["seen", "manual", "path"].includes(k)))) return null;
  const mode = v.mode as StudioTrackMode, cropPair: [number, number] = [crop[0], crop[1]];
  const { seen, manual } = copied(v), half = sp && copied(sp);
  return { of: media, mode, crop: cropPair, seen, ...(manual?.length ? { manual } : {}), path: trackPath(seen, manual, mode, cropPair, fallback),
    ...(half ? { split: { seen: half.seen, ...(half.manual?.length ? { manual: half.manual } : {}), path: trackPath(half.seen, half.manual, mode, cropPair, fallback) } } : {}) };
}

function validSeen(value: unknown) {
  if (!Array.isArray(value) || value.length > MAX_TRACK_SEEN) return false;
  let previous = -1;
  for (const s of value) {
    if (!Array.isArray(s) || s.length !== 3 || !time(s[0]) || s[0] <= previous) return false;
    if (!(s[1] === -1 && s[2] === -1) && !(unitOr(s[1]) && unitOr(s[2]))) return false;
    previous = s[0];
  }
  return true;
}
function validManual(value: unknown) {
  return value === undefined || (Array.isArray(value) && value.length <= MAX_TRACK_MANUAL &&
    value.every(k => !!k && typeof k === "object" && time(k.t) && unitOr(k.x) && unitOr(k.y) && Object.keys(k).length === 3));
}
function copied(v: Record<string, unknown>) {
  return {
    seen: (v.seen as number[][]).map(s => [s[0], s[1], s[2]] as [number, number, number]),
    manual: (v.manual as StudioTrackManual[] | undefined)?.map(k => ({ t: k.t, x: k.x, y: k.y })).sort((a, b) => a.t - b.t),
  };
}
