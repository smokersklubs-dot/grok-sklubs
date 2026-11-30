/**
 * Accessories, state overlays (thinking dots, "?", "z", work lines, sparks) and euphoria's rainbow and burst — the same
 * drawings as before (viewBox coordinates), each moving part in its own layer (Layer.tsx).
 */
import type { ReactNode } from "react";
import type { Character as CharacterLook } from "../../types";
import type { CharacterState } from "../../lib/characterState";
import { RAINBOW } from "./palette";
import { starPoints, type ShapeDef } from "./shapes";
import { Layer, type Box } from "./Layer";

export type Accessory = CharacterLook["accessory"];

/** A repeating rainbow (period 60 user units). */
export function RainbowGradient({ id }: { id: string }) {
  return (
    <linearGradient id={id} gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="60" y2="0" spreadMethod="repeat">
      {[...RAINBOW, RAINBOW[0]].map((c, i, all) => (
        <stop key={i} offset={i / (all.length - 1)} stopColor={c} />
      ))}
    </linearGradient>
  );
}

/** A diagonal rainbow, shifted by `phase` user units (euphoria cross-fades three of them instead of sliding one). */
export function RainbowFill({ id, phase = 0 }: { id: string; phase?: number }) {
  return (
    <g transform="rotate(-32 50 50)">
      <rect x={-90 - phase} y="-90" width="300" height="280" fill={`url(#${id})`} />
    </g>
  );
}

/** Three phases of the rainbow, one per layer; CSS cross-fades the upper two over the first. */
export function RainbowLayers({ uid, clip }: { uid: string; clip: (id: string) => { defs: ReactNode; ref: string; mask?: boolean } }) {
  return (
    <>
      {[0, 20, 40].map((phase, i) => {
        const c = clip(`${uid}k${i}`);
        return (
          <Layer key={phase} className={`chr-rb chr-rb-${i}`} box={[-5, -5, 110, 110]} draw>
            <defs>
              <RainbowGradient id={`${uid}r${i}`} />
              {c.defs}
            </defs>
            <g {...(c.mask ? { mask: c.ref } : { clipPath: c.ref })}>
              <RainbowFill id={`${uid}r${i}`} phase={phase} />
            </g>
          </Layer>
        );
      })}
    </>
  );
}

/** Behind the head (the headset's band), drawn with the body. */
export function AccessoryBack({ kind, shape }: { kind: Accessory; shape: ShapeDef }) {
  if (kind !== "headset") return null;
  const { top, fy, hw } = shape;
  return <path d={`M${50 - hw} ${fy - 4} C${50 - hw} ${top - 14} ${50 + hw} ${top - 14} ${50 + hw} ${fy - 4}`} fill="none" stroke="#30333a" strokeWidth="3.6" strokeLinecap="round" />;
}

const WIDE: Box = [-10, -40, 120, 150];

/**
 * In front of the face. Antenna, sprout, halo and bow follow the body with a slight delay (secondary motion: CSS
 * loops in step with the body's, a little later), pivoting where they are attached.
 */
export function AccessoryFront({ kind, shape }: { kind: Accessory; shape: ShapeDef }) {
  const { top, fy, hw, bow, pointy, s } = shape;
  switch (kind) {
    case "antenna":
      return (
        <Layer className="chr-follow chr-antenna" origin={[50, top + 4]}>
          <Layer box={WIDE} draw>
            <path d={`M50 ${top + 4} V${top - 8}`} style={{ stroke: "var(--chr-shade)" }} strokeWidth="3" strokeLinecap="round" />
          </Layer>
          <Layer className="chr-tip-glow" origin={[50, top - 11.5]}>
            <Layer box={[42, top - 19.5, 16, 16]} draw><circle cx="50" cy={top - 11.5} r="7" style={{ fill: "var(--chr-acc)" }} opacity="0.3" /></Layer>
          </Layer>
          <Layer className="chr-tip">
            <Layer box={[45, top - 16.5, 10, 10]} draw><circle cx="50" cy={top - 11.5} r="4" style={{ fill: "var(--chr-acc)" }} /></Layer>
          </Layer>
        </Layer>
      );
    case "sprout":
      return (
        <Layer className="chr-follow chr-sprout" origin={[50, top + 4]}>
          <Layer box={WIDE} draw>
            <path d={`M50 ${top + 4} Q49 ${top - 2} 50 ${top - 7}`} fill="none" stroke="#3f8f3a" strokeWidth="2.6" strokeLinecap="round" />
            <path d={`M50 ${top - 6} C46 ${top - 13} 38 ${top - 14} 35 ${top - 10} C39 ${top - 5} 46 ${top - 4} 50 ${top - 6} Z`} fill="#6cc04a" stroke="#3f8f3a" strokeWidth="1.2" strokeLinejoin="round" />
            <path d={`M50 ${top - 7} C53 ${top - 16} 62 ${top - 18} 66 ${top - 14} C62 ${top - 8} 55 ${top - 6} 50 ${top - 7} Z`} fill="#86d65e" stroke="#3f8f3a" strokeWidth="1.2" strokeLinejoin="round" />
          </Layer>
        </Layer>
      );
    case "bow":
      return (
        <Layer className="chr-follow chr-bow" origin={[bow[0], bow[1]]}>
          <Layer box={WIDE} draw>
            <g transform={`translate(${bow[0]} ${bow[1]}) rotate(-24) scale(1.2)`} style={{ fill: "var(--chr-acc)" }} stroke="rgba(0,0,0,0.18)" strokeWidth="1" strokeLinejoin="round">
              <path d="M0 0 C-4 -8 -13 -8.5 -13 0 C-13 8.5 -4 8 0 0 Z" />
              <path d="M0 0 C4 -8 13 -8.5 13 0 C13 8.5 4 8 0 0 Z" />
              <path d="M-2 2 L-6 10 L-2.5 9 L0 3 M2 2 L6 10 L2.5 9 L0 3" />
              <circle r="3.3" />
            </g>
          </Layer>
        </Layer>
      );
    case "cap": {
      const k = pointy ? 0.95 : 1.3;
      const base = top + (pointy ? 7 : 13);
      return (
        <Layer box={WIDE} draw>
          <g transform={`translate(50 ${base}) scale(${k})`}>
            <path d="M-19 0 C-19 -21 19 -21 19 0 Z" style={{ fill: "var(--chr-acc)" }} stroke="rgba(0,0,0,0.2)" strokeWidth="1" />
            <path d="M-6 -16 Q0 -8 0 0 M6 -16 Q2 -8 2 0" fill="none" stroke="rgba(0,0,0,0.12)" strokeWidth="1" />
            <path d="M8 -1 Q22 -5 30 0.5 Q22 3.5 8 2 Z" style={{ fill: "var(--chr-cap)" }} stroke="rgba(0,0,0,0.25)" strokeWidth="1" strokeLinejoin="round" />
            <circle cy="-15.6" r="2.4" style={{ fill: "var(--chr-cap)" }} stroke="rgba(0,0,0,0.2)" strokeWidth="0.8" />
          </g>
        </Layer>
      );
    }
    case "halo":
      return (
        <Layer className="chr-follow chr-halo">
          <Layer box={[28, top - 18, 44, 18]} draw>
            <ellipse cx="50" cy={top - 9} rx="17" ry="4.6" fill="none" stroke="#ffd45c" strokeWidth="6" opacity="0.25" />
            <ellipse cx="50" cy={top - 9} rx="17" ry="4.6" fill="none" stroke="#f5c22e" strokeWidth="2.8" />
          </Layer>
        </Layer>
      );
    case "headset": {
      const x1 = 50 - hw;
      const x2 = 50 + hw;
      const dark = "#30333a";
      const my = fy + 14 * s;
      return (
        <Layer box={WIDE} draw>
          <path d={`M${x1 + 1} ${fy + 6} Q${x1 + 3} ${my + 6} ${50 - 10 * s} ${my + 1}`} fill="none" stroke={dark} strokeWidth="2.2" strokeLinecap="round" />
          <circle cx={50 - 10 * s} cy={my + 1} r="2.8" fill={dark} />
          <circle cx={50 - 10 * s} cy={my + 1} r="1.1" style={{ fill: "var(--chr-acc)" }} />
          {[x1, x2].map((x) => (
            <g key={x}>
              <rect x={x - 5} y={fy - 10} width="10" height="18" rx="4.6" fill={dark} />
              <rect x={x - 2.2} y={fy - 6} width="4.4" height="10" rx="2.2" style={{ fill: "var(--chr-acc)" }} opacity="0.9" />
            </g>
          ))}
        </Layer>
      );
    }
    default:
      return null;
  }
}

/* ---------- State overlays (only on avatars large enough to read them) ---------- */

const STAR_SMALL = starPoints(6, 2.6, 0, 0);
const SPARK = "M0 -6 Q1 -1 6 0 Q1 1 0 6 Q-1 1 -6 0 Q-1 -1 0 -6 Z";

/** Stars and confetti bursting out from the character, in rainbow colours, and a ring of light. */
function Burst() {
  const rays = 12;
  return (
    <>
      {Array.from({ length: rays }, (_, i) => {
        const deg = (360 / rays) * i + (i % 2 ? 9 : 0);
        const star = i % 3 !== 1;
        return (
          // Each ray: turned towards its direction around the centre, then flying out along it.
          <Layer key={i} style={{ transform: `rotate(${deg}deg)` }} origin={[50, 54]}>
            <Layer className={`chr-ray chr-ray-${i % 4}`} box={[43, 47, 14, 14]} origin={[50, 54]}>
              <Layer box={[43, 47, 14, 14]} draw>
                <g transform="translate(50 54)" style={{ fill: RAINBOW[i % RAINBOW.length] }}>
                  {star ? <polygon points={STAR_SMALL} transform={`scale(${i % 2 ? 0.75 : 1})`} /> : <circle r="2.6" />}
                </g>
              </Layer>
            </Layer>
          </Layer>
        );
      })}
      <Layer className="chr-flash" box={[8, 12, 84, 84]} origin={[50, 54]}>
        <Layer box={[8, 12, 84, 84]} draw><circle cx="50" cy="54" r="40" fill="none" stroke="#fff6c8" strokeWidth="3" /></Layer>
      </Layer>
    </>
  );
}

export function Overlay({ state, shape }: { state: CharacterState; shape: ShapeDef }) {
  switch (state) {
    case "thinking":
      return (
        <>
          {[0, 1, 2].map((i) => (
            <Layer key={i} className={`chr-dot chr-dot-${i}`} box={[80, 2, 12, 12]} origin={[86, 8]}>
              <Layer box={[80, 2, 12, 12]} draw><circle cx="86" cy="8" r={3.3 - i * 0.4} style={{ fill: "var(--chr-body)" }} /></Layer>
            </Layer>
          ))}
        </>
      );
    case "waiting":
      return (
        <Layer className="chr-ask" box={[72, -4, 32, 26]}>
          <Layer box={[72, -4, 32, 26]} draw>
            <g transform="translate(88 6)">
              <path d="M-10 -9 H10 A5 5 0 0 1 15 -4 V5 A5 5 0 0 1 10 10 H-3 L-8 15 L-7 10 H-10 A5 5 0 0 1 -15 5 V-4 A5 5 0 0 1 -10 -9 Z" style={{ fill: "var(--surface)", stroke: "var(--border-strong)" }} strokeWidth="1.4" strokeLinejoin="round" />
              <text x="0" y="1" textAnchor="middle" dominantBaseline="central" fontSize="15" fontWeight="800" style={{ fill: "var(--text)", fontFamily: "inherit" }}>?</text>
            </g>
          </Layer>
        </Layer>
      );
    case "sleeping":
      return (
        <>
          {([[79, 15, 16, 83, 10.8], [90, 2, 12, 93, -1.2]] as const).map(([x, y, fs, cx, cy], i) => (
            <Layer key={i} className={`chr-z chr-z-${i}`} box={[x - 2, y - fs, fs, fs + 4]} origin={[cx, cy]}>
              <Layer box={[x - 2, y - fs, fs, fs + 4]} draw>
                <text x={x} y={y} fontSize={fs} fontWeight="800" style={{ fill: "var(--text-2)", fontFamily: "inherit" }}>z</text>
              </Layer>
            </Layer>
          ))}
        </>
      );
    case "working": {
      const l = 50 - shape.hw - 6;
      const r = 50 + shape.hw + 6;
      const y = shape.fy;
      return (
        <>
          {[`M${l} ${y - 6} h-6 M${l + 1} ${y + 3} h-8`, `M${r} ${y - 6} h6 M${r - 1} ${y + 3} h8`].map((d, i) => (
            <Layer key={i} className={i ? "chr-line-b" : "chr-line-a"} box={[-10, y - 10, 120, 20]} draw>
              <path d={d} style={{ stroke: "var(--text-3)" }} strokeWidth="2.4" strokeLinecap="round" />
            </Layer>
          ))}
        </>
      );
    }
    case "euphoric":
      return <Burst />;
    case "happy":
      return (
        <>
          {([[12, 10, 1], [90, 18, 0.75]] as const).map(([x, y, k], i) => (
            <Layer key={i} className={`chr-spark chr-spark-${i}`} box={[x - 7, y - 7, 14, 14]} origin={[x, y]}>
              <Layer box={[x - 7, y - 7, 14, 14]} draw>
                <path d={SPARK} transform={`translate(${x} ${y}) scale(${k})`} style={{ fill: "var(--chr-acc)" }} />
              </Layer>
            </Layer>
          ))}
        </>
      );
    default:
      return null;
  }
}
