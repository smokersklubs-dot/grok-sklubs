import type { StudioStory } from "./videostudio.js";
import type { StudioClip } from "./studioclips.js";

import { remapWords } from "./studiowords.js";

/** Why a span is proposed for removal: silence (start, end, or by loudness), pause, filler word, abandoned sentence
 * (restart), earlier attempt of a repeated take (retake), stutter, or words the user deleted in the transcript. */
export const cutReasons = ["silence", "filler", "restart", "pause", "retake", "stutter", "manual"] as const;
export type CutReason = (typeof cutReasons)[number];
export interface RoughProposal { start: number; end: number; reason: CutReason; confidence?: number }
export type RoughHighlight = { time: number; excerpt: string } | { time: number; visual: true };
export interface RoughReview {
  cuts: RoughProposal[];
  highlights: RoughHighlight[];
}
type Timeline = Pick<StudioStory, "scenes" | "clips" | "audio">;
type Source = { visual: StudioClip; audio?: StudioClip; duration: number };

/** The longest rush the assistant works on: the whole project length. */
export const MAX_ROUGH_SECONDS = 300;
export const MAX_ROUGH_CUTS = 400;
/** The shortest span that can be cut, and the shortest piece kept between two cuts. */
export const MIN_CUT = 0.06, MIN_KEPT = 0.12;
const intervalsMatch = (a: number, b: number) => Math.abs(a - b) < .00101;

export function roughSource(story: Timeline): Source | null {
  const scene = story.scenes[0];
  const clips = story.clips ?? [];
  if (story.audio || story.scenes.length !== 1 || scene?.style !== "capture" ||
    scene.media || scene.text || scene.speech || scene.technique || (clips.length !== 1 && clips.length !== 2)) return null;
  const visual = clips.find(clip => clip.kind === "visual");
  const audio = clips.find(clip => clip.kind === "audio");
  if (!visual || visual.speed || audio?.speed || !/^uploads\/[^/\\\x00-\x1f]{1,180}\.(mp4|mov|webm)$/i.test(visual.path) ||
    visual.start !== 0 || scene.seconds < .5 || scene.seconds > MAX_ROUGH_SECONDS ||
    !intervalsMatch(visual.outPoint - visual.inPoint, scene.seconds)) return null;
  if (clips.length === 2 && (!audio || audio.path !== visual.path || audio.start !== 0
    || !intervalsMatch(audio.inPoint, visual.inPoint) || !intervalsMatch(audio.outPoint, visual.outPoint))) return null;
  return { visual, ...(audio ? { audio } : {}), duration: scene.seconds };
}

export function validRoughReview(value: unknown, length: number): value is RoughReview {
  if (!value || typeof value !== "object") return false;
  const { cuts, highlights } = value as RoughReview;
  if (!Array.isArray(cuts) || cuts.length > MAX_ROUGH_CUTS || !Array.isArray(highlights) || highlights.length > 4) return false;
  let previous = 0;
  for (const cut of cuts) {
    if (!cut || !Number.isFinite(cut.start) || !Number.isFinite(cut.end) ||
      cut.start < previous || cut.end > length + .000001 || cut.end - cut.start < MIN_CUT - .000001 ||
      !cutReasons.includes(cut.reason) ||
      (cut.confidence !== undefined && (!Number.isFinite(cut.confidence) || cut.confidence < 0 || cut.confidence > 1))) return false;
    previous = cut.end;
  }
  return highlights.every(highlight => highlight && Number.isFinite(highlight.time) && highlight.time >= 0
    && highlight.time < length && ("visual" in highlight ? highlight.visual === true :
      typeof highlight.excerpt === "string" && !!highlight.excerpt.trim() && highlight.excerpt.length <= 110));
}

export const roughRound = (value: number) => Math.round(value * 1000) / 1000;

export function applyRoughCuts<T extends Timeline & Pick<StudioStory, "captions" | "motion" | "roughCut" | "words">>(
  story: T, review: RoughReview, indexes: ReadonlySet<number>, extra: readonly RoughProposal[] = [],
): T | null {
  const source = roughSource(story);
  if (!source || !validRoughReview(review, source.duration) || (!indexes.size && !extra.length)) return null;
  const chosen = review.cuts.filter((_, index) => indexes.has(index));
  if (chosen.length !== indexes.size) return null;
  const removed = joinCuts([...chosen, ...extra]);
  const kept: { from: number; to: number; at: number }[] = [];
  let from = 0, at = 0;
  for (const cut of [...removed, { start: source.duration, end: source.duration }]) {
    const length = roughRound(cut.start - from);
    if (length >= MIN_KEPT - .000001) {
      kept.push({ from, to: cut.start, at });
      at = roughRound(at + length);
    } else if (length > .000001) return null;
    from = cut.end;
  }
  if (at < .5) return null;
  const clips = kept.flatMap(({ from, to, at }, index) =>
    [source.visual, ...(source.audio ? [source.audio] : [])].map(clip => ({
      ...clip, id: "rough-" + clip.kind + "-" + index, start: at,
      inPoint: roughRound(clip.inPoint + from), outPoint: roughRound(clip.inPoint + to),
    })),
  );
  // A cut inside a subtitle closes the gap without duplicating text on the edit point.
  const projectTime = (time: number) => roughRound(time - removed.reduce(
    (removedSeconds, cut) => removedSeconds + Math.max(0, Math.min(time, cut.end) - cut.start), 0,
  ));
  const captions = story.captions?.flatMap(cue => {
    const start = projectTime(cue.start);
    const end = projectTime(cue.end);
    return end - start >= .08 ? [{ ...cue, start, end }] : [];
  });
  const inside = (time: number) => removed.some(cut => time > cut.start + .000001 && time < cut.end - .000001);
  const words = remapWords(story.words, time => inside(time) ? null : projectTime(time));
  const motionStart = story.motion ? Math.min(at - .5, projectTime(story.motion.start)) : 0;
  const motion = story.motion && {
    ...story.motion, start: roughRound(motionStart),
    end: roughRound(Math.max(motionStart + .5, projectTime(story.motion.end))),
  };
  return {
    ...story,
    clips,
    scenes: [{ ...story.scenes[0], seconds: at }],
    captions,
    motion,
    words,
    roughCut: undefined,
  };
}

/** Cuts in order, overlapping or nearly touching ones (less than MIN_KEPT apart) joined into one. */
export function joinCuts(cuts: readonly RoughProposal[]): RoughProposal[] {
  const sorted = [...cuts].sort((a, b) => a.start - b.start);
  const out: RoughProposal[] = [];
  for (const cut of sorted) {
    const last = out.at(-1);
    if (last && cut.start - last.end < MIN_KEPT) last.end = Math.max(last.end, cut.end);
    else out.push({ ...cut });
  }
  return out;
}
