/**
 * Automatic music ducking: while someone speaks, the music and sound tracks chosen by the user go down by
 * `db` decibels (3–30), with a 150 ms attack before the speech and a 400 ms release after it. Pauses shorter than
 * 600 ms are bridged so the music does not pump. The same curve is applied by the preview (studioAudio.ts) and by
 * the Linux export (studiomp4.ts sends its breakpoints to render.py).
 *
 * This module must not import anything at run time (the editor and the export both use it).
 */
export interface StudioDucking {
  /** How much the ducked tracks go down during speech, in dB. */
  db: number;
  /** Tracks that go down: "music" (the soundtrack) and ids of sound clips. */
  tracks: string[];
}
export const DUCK_ATTACK = 0.15, DUCK_RELEASE = 0.4, DUCK_BRIDGE = 0.6;
export const DUCK_MIN_DB = 3, DUCK_MAX_DB = 30, DUCK_DEFAULT_DB = 12;

export function validDucking(value: unknown): value is StudioDucking | undefined {
  if (value === undefined) return true;
  const d = value as StudioDucking;
  return !!d && typeof d === "object" && typeof d.db === "number" && Number.isFinite(d.db) && d.db >= DUCK_MIN_DB && d.db <= DUCK_MAX_DB &&
    Array.isArray(d.tracks) && d.tracks.length <= 49 && new Set(d.tracks).size === d.tracks.length &&
    d.tracks.every(t => typeof t === "string" && /^[\w-]{1,64}$/.test(t));
}

type Span = { start: number; end: number };
interface DuckSource {
  words?: Span[];
  scenes: { seconds: number; speech?: unknown }[];
  clips?: { id: string; kind: string; start: number; inPoint: number; outPoint: number; speed?: number; off?: true }[];
}

/**
 * When someone speaks, in seconds of the film: the words, the recorded lines of the shots, and — without words —
 * the sound clips that are not ducked (voices). Spans closer than DUCK_BRIDGE are joined.
 */
export function speechSpans(story: DuckSource, ducked: readonly string[]): Span[] {
  const spans: Span[] = (story.words ?? []).map(w => ({ start: w.start, end: w.end }));
  let at = 0;
  for (const scene of story.scenes) {
    if (scene.speech) spans.push({ start: at, end: at + scene.seconds });
    at += scene.seconds;
  }
  if (!story.words?.length)
    for (const c of story.clips ?? [])
      if (c.kind === "audio" && !c.off && !ducked.includes(c.id)) spans.push({ start: c.start, end: c.start + (c.outPoint - c.inPoint) / (c.speed ?? 1) });
  spans.sort((a, b) => a.start - b.start);
  const joined: Span[] = [];
  for (const s of spans) {
    const last = joined.at(-1);
    if (last && s.start - last.end < DUCK_BRIDGE) last.end = Math.max(last.end, s.end);
    else joined.push({ ...s });
  }
  return joined;
}

/** How far down (0–1 of the full amount) the ducked tracks are at time `t`. */
export function duckDepth(spans: readonly Span[], t: number): number {
  let depth = 0;
  for (const s of spans) {
    if (s.start - DUCK_ATTACK > t) break;
    const d = t < s.start ? 1 - (s.start - t) / DUCK_ATTACK : t <= s.end ? 1 : 1 - (t - s.end) / DUCK_RELEASE;
    if (d > depth) depth = d;
    if (depth >= 1) return 1;
  }
  return Math.max(0, depth);
}

/** The gain (linear) of a ducked track at time `t`. The ramps are straight lines in decibels. */
export const duckGain = (spans: readonly Span[], db: number, t: number) => Math.pow(10, -db * duckDepth(spans, t) / 20);

/**
 * The gain changes of the curve, every 20 ms during a ramp (and once at each plateau), for the export:
 * [time, gain] pairs in ascending time, starting at 0.
 */
export function duckBreakpoints(spans: readonly Span[], db: number, total: number): [number, number][] {
  const points: [number, number][] = [[0, duckGain(spans, db, 0)]];
  const step = 0.02;
  for (let i = 1; i * step <= total + 1e-9; i++) {
    const t = Math.round(i * step * 1000) / 1000, g = duckGain(spans, db, t);
    if (Math.abs(g - points[points.length - 1][1]) > 0.0005) points.push([t, Math.round(g * 1e6) / 1e6]);
  }
  return points;
}

/** True when speech covers almost the whole film (the editor then says the music stays low). */
export const speechEverywhere = (spans: readonly Span[], total: number) =>
  total > 0 && spans.reduce((n, s) => n + Math.min(total, s.end) - Math.max(0, s.start), 0) >= total * 0.9;
