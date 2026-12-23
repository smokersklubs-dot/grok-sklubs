import type { CompanionMood } from "./companionAnimation.js";

/** Attention is presentation only. Never let a playful gesture cover real work, a reply or an approval. */
export function companionAttention(state: string): "play" | "listen" | "locked" {
  return state === "idle" ? "play" : state === "listening" ? "listen" : "locked";
}

/** Existing per-bot preferences determine attention rhythm without changing identity or autonomy. */
export interface PresencePreferences {
  /** Stable catalog identity, not a random personality assigned on every mount. */
  id?: string;
  idle?: string;
  compact?: boolean;
  blink?: boolean;
}

/** Small focused portraits use quiet expressions at a shorter, varied cadence. */
export function companionPlayProfile(intensity: number, still: boolean, preferences: PresencePreferences = {}) {
  const energy = Number.isFinite(intensity) ? Math.min(1, Math.max(0, intensity)) : 0.6;
  const rhythm = preferences.idle === "bounce" ? 0.85 : preferences.idle === "float" ? 1.15 : 1;
  // A bounded stable offset keeps different companions from reacting in lockstep.
  let hash = 0;
  for (const char of preferences.id ?? "") hash = (Math.imul(hash, 31) + char.charCodeAt(0)) >>> 0;
  const offset = preferences.id ? (hash % 1601) - 800 : 0;
  const compact = preferences.compact === true;
  return {
    autonomous: !still && preferences.blink !== false && energy > 0.08,
    minDelay: Math.round((compact ? 12_000 - energy * 6_000 : 54_000 - energy * 36_000) * rhythm + offset),
    jitter: Math.round(compact ? 7_000 - energy * 2_000 : 28_000 - energy * 12_000),
  };
}

/** Quiet, original idle gestures. The elaborate gestures remain available for intentional touch.
 * Choose only from this exact companion's assets and avoid repeating the last reaction. */
const AMBIENT: readonly CompanionMood[] = ["look_left", "look_right", "wink", "curious", "wave", "peekaboo"];
const SHORT = new Set<CompanionMood>(["look_left", "look_right", "wink", "curious"]);
export function companionAmbientReaction(moods: readonly CompanionMood[], previous?: CompanionMood | null, random = Math.random, preferences: PresencePreferences = {}): { mood: CompanionMood; duration: number } | null {
  if (preferences.blink === false) return null;
  const gentle = preferences.compact || preferences.idle === "float";
  const available = AMBIENT.filter(mood => moods.includes(mood) && (!gentle || SHORT.has(mood)));
  const distinct = available.length > 1 ? available.filter(mood => mood !== previous) : available;
  if (!distinct.length) return null;
  // Preferences affect presentation, never the companion's abilities or decisions.
  const favored = preferences.idle === "bounce" ? ["wave", "peekaboo", "wink"] :
    preferences.idle === "sway" ? ["look_left", "look_right"] :
    preferences.idle === "float" ? ["curious", "wink"] : [];
  const weighted = [...distinct, ...distinct.filter(mood => favored.includes(mood))];
  const sample = random();
  const index = Math.min(weighted.length - 1, Math.max(0, Math.floor((Number.isFinite(sample) ? sample : 0) * weighted.length)));
  const mood = weighted[index];
  return { mood, duration: SHORT.has(mood) ? 1600 : 2400 };
}

