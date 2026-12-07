/**
 * F12 — start from a reference video, for its PACING only (docs/STUDIO-VIDEO.md).
 *
 * The owner uploads a video they like into the bot's library; the bot's Linux desktop measures it
 * (templates/moneyprinter/pacing.py: FFmpeg, NumPy, librosa — no model): where the cuts are, how often the text on
 * screen changes, the music's tempo, how much of the sound is probably a voice. What is kept is numbers only — shot
 * lengths, cuts per minute, text changes per minute, the length of the opening (hook) and closing (call to action)
 * shots — never a picture, a word, a sound or the file's name. The project may keep these numbers as `pace`, a guide
 * the bot reads when it plans; the owner may also give the film's own still shots the same rhythm (paceScenes).
 *
 * No runtime import: the editor uses this module directly to show the proposals and apply one as an undoable change.
 */

/** What pacing.py reports (times in seconds of the analysed passage). */
export interface PacingReport {
  duration: number;
  cuts: number[];
  textChanges: number[];
  bpm: number | null;
  onBeat: number | null;
  voiceShare: number | null;
}

export interface StudioPace {
  /** Length of the analysed passage (s) and its number of shots. */
  seconds: number;
  shots: number;
  /** Average shot, the shots of the first 3 s (hook), the median of the body, the last shot (call to action). */
  avgShot: number;
  hookShot: number;
  bodyShot: number;
  ctaShot: number;
  cutsPerMin: number;
  textPerMin: number;
  /** Music tempo, share of cuts on a beat, share of the sound that is probably a voice (0–1), when measured. */
  bpm?: number;
  onBeat?: number;
  voiceShare?: number;
  /** The shot lengths in order (s, one decimal, at most 60): the rhythm itself. */
  rhythm: number[];
}

export const paceVariants = [
  { id: "same", factor: 1 },
  { id: "calm", factor: 1.3 },
  { id: "lively", factor: 0.75 },
] as const;
export type PaceVariant = (typeof paceVariants)[number]["id"];

const HOOK = 3, MIN_SHOT = 0.5, MAX_SHOT = 60, MAX_RHYTHM = 60;
const r1 = (n: number) => Math.round(n * 10) / 10;
const r2 = (n: number) => Math.round(n * 100) / 100;
const finite = (n: unknown, lo: number, hi: number): n is number => typeof n === "number" && Number.isFinite(n) && n >= lo && n <= hi;
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : 0;
};

/** The numbers kept from a report (null when it is not usable: too short, or not one shot). */
export function paceFrom(report: PacingReport): StudioPace | null {
  if (!report || !finite(report.duration, 2, 600) || !Array.isArray(report.cuts) || !Array.isArray(report.textChanges)) return null;
  const d = report.duration;
  const cuts = report.cuts.filter(t => finite(t, 0.2, d - 0.2)).sort((a, b) => a - b);
  const bounds = [0, ...cuts, d];
  const lengths = bounds.slice(1).map((t, i) => t - bounds[i]).filter(x => x > 0.05);
  if (!lengths.length) return null;
  const starts = bounds.slice(0, -1);
  const hook = lengths.filter((_, i) => starts[i] < HOOK);
  const body = lengths.length > 2 ? lengths.slice(hook.length, -1) : lengths;
  const text = report.textChanges.filter(t => finite(t, 0, d)).length;
  const pace: StudioPace = {
    seconds: r1(d), shots: lengths.length,
    avgShot: r2(d / lengths.length),
    hookShot: r2(hook.reduce((a, b) => a + b, 0) / Math.max(1, hook.length)),
    bodyShot: r2(median(body.length ? body : lengths)),
    ctaShot: r2(lengths[lengths.length - 1]),
    cutsPerMin: r1(cuts.length / d * 60),
    textPerMin: r1(text / d * 60),
    ...(finite(report.bpm, 30, 300) ? { bpm: Math.round(report.bpm) } : {}),
    ...(finite(report.onBeat, 0, 1) ? { onBeat: r2(report.onBeat) } : {}),
    ...(finite(report.voiceShare, 0, 1) ? { voiceShare: r2(report.voiceShare) } : {}),
    rhythm: lengths.slice(0, MAX_RHYTHM).map(x => Math.max(0.1, r1(x))),
  };
  return pace;
}

/** A pace saved in a project: numbers only, in range. */
export function validPace(p: unknown): p is StudioPace | undefined {
  if (p === undefined) return true;
  const v = p as StudioPace;
  return !!v && typeof v === "object" && finite(v.seconds, 2, 600) && Number.isInteger(v.shots) && v.shots >= 1 && v.shots <= 2000 &&
    [v.avgShot, v.hookShot, v.bodyShot, v.ctaShot].every(x => finite(x, 0.05, 600)) &&
    finite(v.cutsPerMin, 0, 600) && finite(v.textPerMin, 0, 600) &&
    (v.bpm === undefined || finite(v.bpm, 30, 300)) && (v.onBeat === undefined || finite(v.onBeat, 0, 1)) &&
    (v.voiceShare === undefined || finite(v.voiceShare, 0, 1)) &&
    Array.isArray(v.rhythm) && v.rhythm.length >= 1 && v.rhythm.length <= MAX_RHYTHM && v.rhythm.every(x => finite(x, 0.05, 600)) &&
    Object.keys(v).every(k => ["seconds", "shots", "avgShot", "hookShot", "bodyShot", "ctaShot", "cutsPerMin", "textPerMin", "bpm", "onBeat", "voiceShare", "rhythm"].includes(k));
}

/** A copy with only the known fields (what storyFor keeps). */
export function cleanPace(p: StudioPace): StudioPace {
  const { seconds, shots, avgShot, hookShot, bodyShot, ctaShot, cutsPerMin, textPerMin, bpm, onBeat, voiceShare, rhythm } = p;
  return { seconds, shots, avgShot, hookShot, bodyShot, ctaShot, cutsPerMin, textPerMin,
    ...(bpm !== undefined ? { bpm } : {}), ...(onBeat !== undefined ? { onBeat } : {}), ...(voiceShare !== undefined ? { voiceShare } : {}), rhythm: [...rhythm] };
}

const isVideo = (media: string) => /\.(?:mp4|mov|webm)$/i.test(media);
interface PaceScene { seconds: number; media: string }

/** The scenes that may take the new rhythm: pictures, graphics and text cards (a video shot keeps its own length). */
export const paceableScenes = (scenes: PaceScene[]) => scenes.map((s, i) => isVideo(s.media) ? -1 : i).filter(i => i >= 0);

/**
 * Gives the film's still shots the reference's rhythm (× the variant's factor): the first shot the hook length, the
 * last one the call-to-action length, the others the body's shot lengths in order. Video shots, layers, captions and
 * sounds are not moved. `keepUntil`: the film never gets shorter than this (the end of its words and captions): the
 * last still shot is lengthened when needed. Returns null when fewer than two shots can take it. The pace is kept.
 */
export function paceScenes<T extends { scenes: S[]; pace?: StudioPace }, S extends PaceScene>(story: T, pace: StudioPace, variant: PaceVariant, keepUntil = 0): T | null {
  const factor = paceVariants.find(v => v.id === variant)?.factor ?? 1;
  const free = paceableScenes(story.scenes);
  if (free.length < 2) return null;
  const hookCount = Math.max(1, pace.rhythm.findIndex((_, i) => pace.rhythm.slice(0, i + 1).reduce((a, b) => a + b, 0) >= HOOK) + 1);
  const body = pace.rhythm.length > hookCount + 1 ? pace.rhythm.slice(hookCount, -1) : [pace.bodyShot];
  const fit = (x: number) => Math.min(MAX_SHOT, Math.max(MIN_SHOT, r1(x * factor)));
  const lengths = new Map(free.map((index, k) => [index,
    fit(k === 0 ? pace.hookShot : k === free.length - 1 ? pace.ctaShot : body[(k - 1) % body.length])]));
  const total = story.scenes.reduce((n, s, i) => n + (lengths.get(i) ?? s.seconds), 0);
  const last = free[free.length - 1];
  if (total < keepUntil) lengths.set(last, Math.min(MAX_SHOT, r1(lengths.get(last)! + keepUntil - total + 0.05)));
  return { ...story, pace: cleanPace(pace), scenes: story.scenes.map((s, i) => lengths.has(i) ? { ...s, seconds: lengths.get(i)! } : s) };
}
