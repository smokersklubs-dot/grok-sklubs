/**
 * « Compagnons »: the plush companions of the official collection (server/src/companions.ts, docs/COMPAGNONS.md).
 * Each is a static picture served by the app (/companions/<px>/<id>.webp, never bundled into the scripts); Character.tsx
 * puts it in the same moving layers as the other characters, so it breathes, works, hops and sleeps the same way.
 *
 * Animated companions (8 December 2026): a companion listed in ANIMATED_COMPANIONS also has one looping animated WebP
 * per mood (/companions/anim/<px>/<id>-<mood>.webp): the states' moods (breathes and blinks, waves, laughs, thinks,
 * sleeps, talks), plus gaze and emotion loops that companionPlay.ts plays when the person touches or clicks it.
 * Without a loop, or when the device asks for less motion, the still picture is shown.
 */
import { COMPANION_IDS, companionFor } from "../../types";
import type { CharacterState } from "../../lib/characterState";

/** The two sizes built (scripts/companions/build-companions.mjs). */
export const COMPANION_PX = [96, 256] as const;

export const companionSrc = (id: string, px: (typeof COMPANION_PX)[number] = 96) => `/companions/${px}/${id}.webp`;

/** Every loop an animated companion can have: the states' moods, then the gaze, the emotions, the speaking mouth, and the fun gestures (street poses, little-ninja seals). */
export const COMPANION_MOODS = [
  "idle", "wave", "joy", "think", "sleep",
  "look_left", "look_right", "look_up", "look_down",
  "surprised", "love", "laugh", "shy", "curious", "sad", "pout", "wink", "dizzy", "yawn", "excited", "peekaboo", "giggle",
  "talk", "talk_happy",
  "peace", "rock", "finger_guns", "shaka", "dab", "swagger", "heart_hands", "ninja_seals", "ninja_poof", "ninja_zen",
] as const;
export type CompanionMood = (typeof COMPANION_MOODS)[number];

/** The companions whose loops are built (web/public/companions/anim), with the loops each has. */
/** The 16 key loops every other companion gets (owner decision, 8 December 2026): states, gaze, the main reactions. */
export const KEY_MOODS: readonly CompanionMood[] = [
  "idle", "wave", "joy", "think", "sleep", "talk", "look_left", "look_right",
  "surprised", "love", "laugh", "wink", "giggle", "dizzy", "peace", "ninja_poof",
];
/**
 * Where the loops live. All 177 companions have their 16 key loops (8 December 2026; the mint heart, the pilot, has all 34),
 * but the full set (~450 MB) is too heavy for git: it goes to a storage bucket (Cloudflare R2) and the build points here with
 * VITE_COMPANION_ANIM_URL. Without it, only the four companions whose loops are committed under web/public are animated.
 */
const ANIM_BASE = ((import.meta.env.VITE_COMPANION_ANIM_URL as string | undefined) ?? "").replace(/\/$/, "");
const COMMITTED = ["coeur-menthe", "boule-violet", "flamme-orange", "etoile-jaune"];
export const ANIMATED_COMPANIONS: Readonly<Record<string, readonly CompanionMood[]>> = Object.fromEntries(
  (ANIM_BASE ? COMPANION_IDS : COMMITTED).map((id) => [id, id === "coeur-menthe" ? COMPANION_MOODS : KEY_MOODS]),
);
export const isAnimatedCompanion = (id: string) => id in ANIMATED_COMPANIONS;

/** Which loop a character state plays: euphoria laughs (and the CSS adds the rainbow), a fresh reply waves, a voice talks. */
export function companionMood(state: CharacterState): CompanionMood {
  switch (state) {
    case "euphoric": return "joy";
    case "happy": return "wave";
    case "thinking": case "working": return "think";
    case "sleeping": return "sleep";
    case "speaking": return "talk";
    default: return "idle";
  }
}

const animSrc = (id: string, mood: CompanionMood, px: (typeof COMPANION_PX)[number]) => `${ANIM_BASE || "/companions/anim"}/${px}/${id}-${mood}.webp`;
/** The loop actually played: the one asked if this companion has it, else its idle loop. */
const loopOf = (id: string, mood: CompanionMood): CompanionMood | null => {
  const has = ANIMATED_COMPANIONS[id];
  return !has ? null : has.includes(mood) ? mood : has.includes("idle") ? "idle" : null;
};

/**
 * The picture of a companion in a mood: its animated loop when this companion has one (any mood it lacks plays its
 * idle loop), else its still picture. Used by the public landing page so companions move when loops exist.
 */
export function companionLoop(id: string, mood: CompanionMood, px: (typeof COMPANION_PX)[number] = 256): string {
  const loop = loopOf(id, mood);
  return loop ? animSrc(id, loop, px) : companionSrc(id, px);
}

/** Warms the browser cache with all the loops of a companion that plays, so a reaction starts at once. */
const warmed = new Set<string>();
export function warmCompanionLoops(id: string, size: number) {
  const px = size * (window.devicePixelRatio || 1) > 120 ? 256 : 96;
  const key = `${id}@${px}`;
  if (warmed.has(key) || !ANIMATED_COMPANIONS[id]) return;
  warmed.add(key);
  for (const m of ANIMATED_COMPANIONS[id]) { const img = new Image(); img.decoding = "async"; img.src = animSrc(id, m, px); }
}

/** The companion a bot shows (its own, else the one its old shape and colour map to). */
export const companionIdOf = companionFor;

/** The picture, sized for `size` CSS pixels (the browser takes the 256 px file on large or sharp screens); `mood` plays its loop when it has one. */
export function CompanionImg({ id, size, className, mood }: { id: string; size: number; className?: string; mood?: CompanionMood }) {
  const loop = mood === undefined ? null : loopOf(id, mood);
  const src = (px: (typeof COMPANION_PX)[number]) => (loop ? animSrc(id, loop, px) : companionSrc(id, px));
  return (
    <img
      className={className}
      src={src(96)}
      srcSet={`${src(96)} 96w, ${src(256)} 256w`}
      sizes={`${Math.round(size)}px`}
      width={Math.round(size)}
      height={Math.round(size)}
      alt=""
      draggable={false}
      decoding="async"
    />
  );
}
