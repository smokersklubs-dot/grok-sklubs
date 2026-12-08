/**
 * « Compagnons »: the plush companions of the official collection (server/src/companions.ts, docs/COMPAGNONS.md).
 * Each is a static picture served by the app (/companions/<px>/<id>.webp, never bundled into the scripts); Character.tsx
 * puts it in the same moving layers as the other characters, so it breathes, works, hops and sleeps the same way.
 *
 * Animated companions (8 December 2026): a companion listed in ANIMATED_COMPANIONS also has one looping animated WebP
 * per mood (/companions/anim/<px>/<id>-<mood>.webp: breathes and blinks, waves, laughs, thinks, sleeps), so its face
 * lives like the mascot's. Without a loop, or when the device asks for less motion, the still picture is shown.
 */
import { companionFor } from "../../types";
import type { CharacterState } from "../../lib/characterState";

/** The two sizes built (scripts/companions/build-companions.mjs). */
export const COMPANION_PX = [96, 256] as const;

export const companionSrc = (id: string, px: (typeof COMPANION_PX)[number] = 96) => `/companions/${px}/${id}.webp`;

/** The loops each animated companion has. */
export const COMPANION_MOODS = ["idle", "wave", "joy", "think", "sleep"] as const;
export type CompanionMood = (typeof COMPANION_MOODS)[number];

/** The companions whose loops are built (web/public/companions/anim). */
export const ANIMATED_COMPANIONS: ReadonlySet<string> = new Set(["coeur-menthe"]);

/** Which loop a character state plays: euphoria laughs (and the CSS adds the rainbow), a fresh reply waves. */
export function companionMood(state: CharacterState): CompanionMood {
  switch (state) {
    case "euphoric": return "joy";
    case "happy": return "wave";
    case "thinking": case "working": return "think";
    case "sleeping": return "sleep";
    default: return "idle";
  }
}

const animSrc = (id: string, mood: CompanionMood, px: (typeof COMPANION_PX)[number]) => `/companions/anim/${px}/${id}-${mood}.webp`;

/** The companion a bot shows (its own, else the one its old shape and colour map to). */
export const companionIdOf = companionFor;

/** The picture, sized for `size` CSS pixels (the browser takes the 256 px file on large or sharp screens); `mood` plays its loop when it has one. */
export function CompanionImg({ id, size, className, mood }: { id: string; size: number; className?: string; mood?: CompanionMood }) {
  const anim = mood !== undefined && ANIMATED_COMPANIONS.has(id);
  const src = (px: (typeof COMPANION_PX)[number]) => (anim ? animSrc(id, mood, px) : companionSrc(id, px));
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
