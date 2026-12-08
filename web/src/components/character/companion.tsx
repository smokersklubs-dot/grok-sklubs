/**
 * « Compagnons »: the plush companions of the official collection (server/src/companions.ts, docs/COMPAGNONS.md).
 * Each is a static picture served by the app (/companions/<px>/<id>.webp, never bundled into the scripts); Character.tsx
 * puts it in the same moving layers as the other characters, so it breathes, works, hops and sleeps the same way.
 */
import { companionFor } from "../../types";

/** The two sizes built (scripts/companions/build-companions.mjs). */
export const COMPANION_PX = [96, 256] as const;

export const companionSrc = (id: string, px: (typeof COMPANION_PX)[number] = 96) => `/companions/${px}/${id}.webp`;

/** The companion a bot shows (its own, else the one its old shape and colour map to). */
export const companionIdOf = companionFor;

/** The picture, sized for `size` CSS pixels (the browser takes the 256 px file on large or sharp screens). */
export function CompanionImg({ id, size, className }: { id: string; size: number; className?: string }) {
  return (
    <img
      className={className}
      src={companionSrc(id, 96)}
      srcSet={`${companionSrc(id, 96)} 96w, ${companionSrc(id, 256)} 256w`}
      sizes={`${Math.round(size)}px`}
      width={Math.round(size)}
      height={Math.round(size)}
      alt=""
      draggable={false}
      decoding="async"
    />
  );
}
