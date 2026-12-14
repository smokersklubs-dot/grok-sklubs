/**
 * The check before export: problems found in the montage itself, said in plain words, each with its moment and,
 * when the studio can do it alone, a fix. Pure functions of the montage (and, for black or frozen pictures, of
 * sampled frames measured by the preview). Nothing blocks the export: these are warnings.
 */
import { clipLength, type StudioClip } from "./studioclips.ts";
import { platformSpecs, safeAreaOf, type StudioPlatform } from "./studioplatforms.ts";

/** What the checks read of a montage: the server's story and the editor's both fit. */
export interface Story {
  scenes: { text: string; seconds: number; style?: string; media: string; camera?: string; technique?: unknown; transition?: string; textStyle?: string }[];
  clips?: StudioClip[];
  captions?: { start: number; end: number; text?: string }[];
  words?: { start: number; end: number }[];
  wordStyle?: unknown;
  platform?: StudioPlatform;
}
const duration = (s: Story) => Math.max(s.scenes.reduce((n, c) => n + c.seconds, 0), ...(s.clips ?? []).map(c => c.start + clipLength(c)));

export type QualityKind = "black" | "frozen" | "covered" | "gap" | "hook" | "slideshow" | "length" | "loudness";
export type QualityFix = "animatedCaptions" | "cameraMoves" | "platform";
export interface QualityProblem { kind: QualityKind; time: number; severity: "warning" | "info"; fix?: QualityFix; score?: number }

const isVideo = (path: string) => /\.(mp4|webm|mov)$/i.test(path);
const speechOf = (s: Story): { start: number; end: number }[] => s.words?.length ? s.words : s.captions ?? [];

/** 0–100: how much the film risks looking like a slideshow (stills, no motion, text everywhere, same transition…). */
export function slideshowScore(s: Story): number {
  const total = duration(s) || 1;
  const visualClips = (s.clips ?? []).filter(c => c.kind === "visual" && !c.off);
  const videoClipTime = visualClips.filter(c => isVideo(c.path)).reduce((n, c) => n + clipLength(c), 0);
  const moving = (scene: Story["scenes"][number]) => !!scene.camera || !!scene.technique || isVideo(scene.media);
  const stillTime = s.scenes.filter(c => !moving(c)).reduce((n, c) => n + c.seconds, 0);
  const stillShare = Math.max(0, Math.min(1, (stillTime - videoClipTime) / total));
  const animated = visualClips.some(c => c.keys?.length || c.zoom?.length) || s.scenes.some(c => c.camera || c.technique);
  const textShare = s.scenes.filter(c => c.text.trim() && !c.media).reduce((n, c) => n + c.seconds, 0) / total;
  const transitions = s.scenes.slice(1).map(c => c.transition ?? "");
  const sameTransition = transitions.length >= 3 && transitions.every(t => t && t === transitions[0]);
  const longStatic = s.scenes.filter(c => c.seconds > 4 && !moving(c)).length / Math.max(1, s.scenes.length);
  let repeated = 0;
  for (let i = 1; i < s.scenes.length; i++) if (s.scenes[i].style === s.scenes[i - 1].style && !s.scenes[i].media && !s.scenes[i - 1].media) repeated++;
  // Still pictures without any movement weigh most: a film of photos only is past the warning line (60) on its own.
  const score = 45 * stillShare + (animated ? 0 : 20) + 10 * Math.min(1, textShare * 1.5) + (sameTransition ? 10 : 0) +
    10 * longStatic + 5 * Math.min(1, repeated / Math.max(1, s.scenes.length - 1));
  return Math.round(Math.max(0, Math.min(100, score)));
}

/** Problems found in the montage itself (without looking at pictures). */
export function checkMontage(s: Story): QualityProblem[] {
  const problems: QualityProblem[] = [];
  const total = duration(s);
  const safe = safeAreaOf(s.platform);
  // Classic subtitles sit in the bottom tenth, titles end 9 % above the bottom: under a platform's buttons?
  if (s.platform && safe.bottom > 0.1) {
    const animated = !!(s.wordStyle && s.words?.length);
    const first = !animated ? s.captions?.[0] : undefined;
    if (first) problems.push({ kind: "covered", time: first.start, severity: "warning", ...(s.words?.length ? { fix: "animatedCaptions" as const } : {}) });
    let at = 0;
    for (const scene of s.scenes) {
      if (scene.text.trim() && scene.textStyle !== "lower-third" && safe.bottom > 0.09 + 0.02) { problems.push({ kind: "covered", time: at, severity: "warning" }); break; }
      at += scene.seconds;
    }
  }
  const speech = speechOf(s);
  if (speech.length) {
    for (let i = 1; i < speech.length; i++)
      if (speech[i].start - speech[i - 1].end > 2) { problems.push({ kind: "gap", time: speech[i - 1].end, severity: "warning" }); break; }
  }
  // The hook: something must happen in the first second (speech, text or motion).
  const first = s.scenes[0];
  const spoken = speech.some(w => w.start < 1);
  const text = !!first?.text.trim() || (s.captions ?? []).some(c => c.start < 1);
  const motion = !!first && (!!first.camera || !!first.technique || isVideo(first.media)) ||
    (s.clips ?? []).some(c => c.kind === "visual" && !c.off && c.start < 1 && (isVideo(c.path) || c.keys?.length || c.zoom?.length));
  if (!spoken && !text && !motion) problems.push({ kind: "hook", time: 0, severity: "warning" });
  const score = slideshowScore(s);
  if (score > 60) problems.push({ kind: "slideshow", time: 0, severity: "warning", score, fix: "cameraMoves" });
  const limit = s.platform ? platformSpecs[s.platform].maxSeconds : null;
  if (limit && total > limit) problems.push({ kind: "length", time: limit, severity: "warning" });
  if (!s.platform) problems.push({ kind: "loudness", time: 0, severity: "info", fix: "platform" });
  return problems;
}

/** One sampled frame: its time, mean brightness (0–255), and how much it differs from the frame before (0–255). */
export interface FrameSample { t: number; luma: number; change: number; video: boolean }
/** Black pictures (≥ 0.5 s) and frozen video (≥ 1 s) in sampled frames. */
export function checkFrames(samples: readonly FrameSample[]): QualityProblem[] {
  const problems: QualityProblem[] = [];
  const runs = (test: (f: FrameSample) => boolean, min: number, kind: QualityKind) => {
    let from: number | null = null;
    for (const [i, f] of samples.entries()) {
      if (test(f)) from ??= f.t;
      if (from !== null && (!test(f) || i === samples.length - 1)) {
        const end = test(f) ? f.t : samples[i - 1].t;
        if (end - from >= min - 1e-6) { problems.push({ kind, time: from, severity: "warning" }); return; }
        from = null;
      }
    }
  };
  runs(f => f.luma < 10, 0.5, "black");
  runs(f => f.video && f.change < 0.4, 1, "frozen");
  return problems;
}

/** Still shots get a slow camera move (the fix of a slideshow risk). */
export function addCameraMoves<T extends Story>(s: T): T {
  return { ...s, scenes: s.scenes.map((c, i) => c.media && !isVideo(c.media) && !c.camera && !c.technique ? { ...c, camera: i % 2 ? "push-in" : "ken-burns" } : c) };
}
