import type { CompanionMood } from "./companionAnimation.js";

/** Attention is presentation only. Never let a playful gesture cover real work, a reply or an approval. */
export function companionAttention(state: string): "play" | "listen" | "locked" {
  return state === "idle" ? "play" : state === "listening" ? "listen" : "locked";
}

/** Existing per-bot preferences determine attention rhythm without changing identity or autonomy. */
export function companionPlayProfile(intensity: number, still: boolean) {
  const energy = Number.isFinite(intensity) ? Math.min(1, Math.max(0, intensity)) : 0.6;
  return {
    autonomous: !still && energy > 0.08,
    minDelay: Math.round(54_000 - energy * 36_000),
    jitter: Math.round(28_000 - energy * 12_000),
  };
}

/** Quiet, original idle gestures. The elaborate gestures remain available for intentional touch.
 * Choose only from this exact companion's assets and avoid repeating the last reaction. */
const AMBIENT: readonly CompanionMood[] = ["look_left", "look_right", "wink", "curious", "wave", "peekaboo"];
const SHORT = new Set<CompanionMood>(["look_left", "look_right", "wink", "curious"]);
export function companionAmbientReaction(moods: readonly CompanionMood[], previous?: CompanionMood | null, random = Math.random): { mood: CompanionMood; duration: number } | null {
  const available = AMBIENT.filter(mood => moods.includes(mood));
  const distinct = available.length > 1 ? available.filter(mood => mood !== previous) : available;
  if (!distinct.length) return null;
  const sample = random();
  const index = Math.min(distinct.length - 1, Math.max(0, Math.floor((Number.isFinite(sample) ? sample : 0) * distinct.length)));
  const mood = distinct[index];
  return { mood, duration: SHORT.has(mood) ? 1600 : 2400 };
}
