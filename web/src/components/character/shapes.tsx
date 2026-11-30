/** The bots' silhouettes on a 100×100 grid (see Character.tsx): the same shapes everywhere the bot appears. */
import type { ReactNode } from "react";
import type { AvatarShape } from "../../types";

export function ngon(n: number, r: number, rotateDeg: number, cx = 50, cy = 50): string {
  const pts: string[] = [];
  for (let i = 0; i < n; i++) {
    const a = ((rotateDeg + (360 / n) * i) * Math.PI) / 180;
    pts.push(`${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`);
  }
  return pts.join(" ");
}

export function starPoints(outer: number, inner: number, cx = 50, cy = 52): string {
  const pts: string[] = [];
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? outer : inner;
    const a = ((-90 + 36 * i) * Math.PI) / 180;
    pts.push(`${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`);
  }
  return pts.join(" ");
}

export interface ShapeDef {
  art: ReactNode;
  /** Rounding stroke (same colour as the fill): bigger = friendlier corners. */
  sw: number;
  /** Face centre and scale. */
  fx: number;
  fy: number;
  s: number;
  /** Visual top of the head at x = 50 (where antenna, sprout, cap and halo sit). */
  top: number;
  /** Half width of the head at eye level (for the headset). */
  hw: number;
  /** Where the bow sits (upper left of the outline). */
  bow: [number, number];
  /** A pointed top: hats are drawn smaller. */
  pointy?: boolean;
}

export const SHAPES: Record<AvatarShape, ShapeDef> = {
  // A soft, slightly squashed ball that sits on the floor: the default clay-toy body.
  pebble: { art: <path d="M50 8 C75 8 90 29 90 54 C90 79 73 92 50 92 C27 92 10 79 10 54 C10 29 25 8 50 8 Z" />, sw: 3, fx: 50, fy: 56, s: 1.12, top: 8, hw: 41, bow: [22, 19] },
  egg: { art: <path d="M50 6 C70 6 86 34 86 58 C86 80 70 93 50 93 C30 93 14 80 14 58 C14 34 30 6 50 6 Z" />, sw: 3, fx: 50, fy: 60, s: 1.02, top: 6, hw: 36, bow: [28, 18] },
  mochi: { art: <path d="M50 26 C80 26 96 46 96 66 C96 84 80 92 50 92 C20 92 4 84 4 66 C4 46 20 26 50 26 Z" />, sw: 3, fx: 50, fy: 62, s: 1.05, top: 26, hw: 46, bow: [18, 34] },
  bean: { art: <path d="M30 14 C48 6 66 14 72 28 C76 38 88 44 90 60 C92 80 74 94 52 92 C30 90 10 78 10 52 C10 34 16 20 30 14 Z" />, sw: 3, fx: 50, fy: 57, s: 1.02, top: 10, hw: 40, bow: [20, 22] },
  cloud: {
    art: (
      <>
        <circle cx="27" cy="60" r="18" />
        <circle cx="48" cy="45" r="21" />
        <circle cx="70" cy="50" r="18" />
        <rect x="9" y="58" width="82" height="33" rx="16" />
      </>
    ),
    sw: 3, fx: 50, fy: 67, s: 0.98, top: 24, hw: 41, bow: [14, 44],
  },
  cat: {
    art: (
      <>
        <path d="M16 46 L20 9 L46 26 Z" />
        <path d="M84 46 L80 9 L54 26 Z" />
        <circle cx="50" cy="56" r="37" />
      </>
    ),
    sw: 6, fx: 50, fy: 60, s: 1.05, top: 19, hw: 38, bow: [31, 24],
  },
  bear: {
    art: (
      <>
        <circle cx="23" cy="26" r="13" />
        <circle cx="77" cy="26" r="13" />
        <circle cx="50" cy="56" r="37" />
      </>
    ),
    sw: 3, fx: 50, fy: 60, s: 1.05, top: 19, hw: 38, bow: [16, 14],
  },
  ghost: { art: <path d="M14 50 A36 36 0 0 1 86 50 V86 Q79 95 71 86 Q64 78 57 86 Q50 95 43 86 Q36 78 29 86 Q21 95 14 86 Z" />, sw: 4, fx: 50, fy: 52, s: 1.05, top: 14, hw: 38, bow: [22, 22] },
  circle: { art: <circle cx="50" cy="50" r="44" />, sw: 6, fx: 50, fy: 49, s: 1.15, top: 4, hw: 46, bow: [24, 15] },
  squircle: { art: <rect x="8" y="8" width="84" height="84" rx="27" />, sw: 6, fx: 50, fy: 49, s: 1.15, top: 5, hw: 45, bow: [19, 14] },
  hexagon: { art: <polygon points={ngon(6, 43, 30)} />, sw: 8, fx: 50, fy: 51, s: 1, top: 3, hw: 40, bow: [30, 17], pointy: true },
  diamond: { art: <polygon points="50,9 91,50 50,91 9,50" />, sw: 11, fx: 50, fy: 50, s: 0.84, top: 3, hw: 42, bow: [29, 27], pointy: true },
  shield: { art: <path d="M50 8 L88 20 V50 C88 72 71 86 50 93 C29 86 12 72 12 50 V20 Z" />, sw: 7, fx: 50, fy: 45, s: 1.02, top: 5, hw: 41, bow: [20, 17] },
  drop: { art: <path d="M50 7 C62 22 85 44 85 61 A35 35 0 0 1 15 61 C15 44 38 22 50 7 Z" />, sw: 7, fx: 50, fy: 61, s: 0.98, top: 4, hw: 38, bow: [33, 26], pointy: true },
  arch: { art: <path d="M13 91 V46 A37 37 0 0 1 87 46 V91 Z" />, sw: 7, fx: 50, fy: 54, s: 1.04, top: 6, hw: 40, bow: [22, 20] },
  star: { art: <polygon points={starPoints(44, 27)} />, sw: 11, fx: 50, fy: 56, s: 0.68, top: 3, hw: 30, bow: [35, 29], pointy: true },
  clover: {
    art: (
      <>
        <circle cx="31" cy="31" r="24" />
        <circle cx="69" cy="31" r="24" />
        <circle cx="31" cy="69" r="24" />
        <circle cx="69" cy="69" r="24" />
        <rect x="30" y="30" width="40" height="40" />
      </>
    ),
    sw: 6,
    fx: 50,
    fy: 52,
    s: 1.12,
    top: 13,
    hw: 48,
    bow: [14, 15],
  },
  pill: { art: <rect x="20" y="6" width="60" height="88" rx="30" />, sw: 6, fx: 50, fy: 44, s: 0.9, top: 3, hw: 33, bow: [27, 13] },
  triangle: { art: <polygon points="50,17 87,82 13,82" />, sw: 13, fx: 50, fy: 63, s: 0.74, top: 10, hw: 33, bow: [37, 38], pointy: true },
  octagon: { art: <polygon points={ngon(8, 45, 22.5)} />, sw: 6, fx: 50, fy: 49, s: 1.15, top: 5, hw: 44, bow: [23, 15] },
};
