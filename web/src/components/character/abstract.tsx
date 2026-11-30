/**
 * The two abstract families — "dots" (a minimal face of a few soft dots) and "muse" (a soft shape of light with a
 * breathing halo) — and the motion stack every family's body sits in. Same drawings as before, in layers (Layer.tsx).
 */
import type { ReactNode, Ref } from "react";
import type { CharacterState } from "../../lib/characterState";
import { SPRING } from "../../lib/characterMotion";
import { EyeRig, StarEyes } from "./face";
import { RainbowGradient, RainbowLayers } from "./extras";
import { Layer } from "./Layer";

export interface StackRefs {
  carry: Ref<HTMLSpanElement>;
  accent: Ref<HTMLSpanElement>;
  motion: Ref<HTMLSpanElement>;
  jelly: Ref<HTMLSpanElement>;
  squash: Ref<HTMLSpanElement>;
}

/**
 * The body's motion, one transform per layer, outermost first: the hand-over between two expressions (`chr-carry`,
 * Web Animations), one-off jiggles (`chr-accent`), the expression's own loop (`chr-motion`), the jelly distortion a
 * little behind it (`chr-jelly`) and the speaking squash (`chr-squash`, written from the audio level).
 */
export function Stack({ refs, squashClass, children }: { refs: StackRefs; squashClass?: string; children: ReactNode }) {
  return (
    <Layer className="chr-carry" nodeRef={refs.carry}>
      <Layer className="chr-accent" nodeRef={refs.accent}>
        <Layer className="chr-motion" nodeRef={refs.motion}>
          <Layer className="chr-jelly" nodeRef={refs.jelly}>
            <Layer className={squashClass ? `chr-squash ${squashClass}` : "chr-squash"} nodeRef={refs.squash}>{children}</Layer>
          </Layer>
        </Layer>
      </Layer>
    </Layer>
  );
}

/* ---------- Type "dots" ---------- */

type Arrangement = [number, number, number][];
/** Mouth dots per state: x, y offset and scale (left to right). Morphs are springy CSS transitions of each dot's layer. */
export const DOT_MOUTH: Record<CharacterState, Arrangement> = {
  idle: [[-13, -2, 0.8], [-6.5, 2, 0.9], [0, 3.4, 0.95], [6.5, 2, 0.9], [13, -2, 0.8]],
  happy: [[-15, -5, 1], [-8, 3, 1.05], [0, 6, 1.1], [8, 3, 1.05], [15, -5, 1]],
  waiting: [[-12, 1, 0.75], [-6, 1, 0.75], [0, 1, 0.75], [6, 1, 0.75], [12, 1, 0.75]],
  working: [[-11, 1, 0.75], [-5.5, 1, 0.75], [0, 1, 0.75], [5.5, 1, 0.75], [11, 1, 0.75]],
  thinking: [[0, 0, 0.8], [0, 0, 0.7], [0, 0, 0.6], [0, 0, 0], [0, 0, 0]],
  speaking: [[-12, 0, 0.85], [-6, 0, 0.9], [0, 0, 0.95], [6, 0, 0.9], [12, 0, 0.85]],
  listening: [[-10, 1, 0.8], [-5, 2, 0.85], [0, 2.6, 0.9], [5, 2, 0.85], [10, 1, 0.8]],
  sleeping: [[0, 0, 0], [0, 0, 0], [-3, 0, 0.6], [1, -1, 0.5], [5, -2, 0.42]],
  euphoric: [[-17, -7, 1.15], [-9.5, 4, 1.25], [0, 8, 1.35], [9.5, 4, 1.25], [17, -7, 1.15]],
};

/** A soft organic outline: 8 points around (cx, cy), joined by smooth cubic curves. */
function blobPath(r: number, wob: number[], cx = 50, cy = 52): string {
  const pts = wob.map((w, i) => {
    const a = (Math.PI * 2 * i) / wob.length - Math.PI / 2;
    return [cx + r * (1 + w) * Math.cos(a), cy + r * (1 + w) * Math.sin(a)];
  });
  const n = pts.length;
  const f = (v: number) => v.toFixed(2);
  let d = `M${f(pts[0][0])} ${f(pts[0][1])}`;
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % n];
    const p3 = pts[(i + 2) % n];
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += ` C${f(c1[0])} ${f(c1[1])} ${f(c2[0])} ${f(c2[1])} ${f(p2[0])} ${f(p2[1])}`;
  }
  return `${d} Z`;
}

/** Muse's three outlines; its light flows from one to the next by cross-fading their layers (no path animation). */
export const BLOBS = [
  blobPath(30, [0.02, -0.04, 0.05, -0.02, 0.04, -0.05, 0.03, -0.03]),
  blobPath(30, [-0.05, 0.04, -0.02, 0.06, -0.04, 0.03, -0.05, 0.04]),
  blobPath(30, [0.05, 0.01, -0.05, 0.02, 0.06, -0.02, -0.03, 0.05]),
];

/** CSS that is easier to generate than to write: the spring curves, each state's dot arrangement as a transform. */
function generatedCss(): string {
  const rules: string[] = [`:root{--chr-pose:${SPRING.pose.easing};--chr-bouncy:${SPRING.bouncy.easing};--chr-bouncy-d:${SPRING.bouncy.duration}ms;--chr-saccade:${SPRING.saccade.easing}}`];
  for (const [state, arr] of Object.entries(DOT_MOUTH)) {
    arr.forEach(([x, y, k], i) => rules.push(`.chr.type-dots.st-${state} .dt-m${i}{transform:translate(calc(${x} * var(--vu)),calc(${y} * var(--vu))) scale(${k});--s:${k}}`));
  }
  return rules.join("\n");
}
if (typeof document !== "undefined" && !document.getElementById("chr-generated")) {
  const el = document.createElement("style");
  el.id = "chr-generated";
  el.textContent = generatedCss();
  document.head.appendChild(el);
}

type SpanRef = Ref<HTMLSpanElement>;
const circleClip = (id: string) => ({ defs: <clipPath id={id}><circle cx="50" cy="50" r="46" /></clipPath>, ref: `url(#${id})` });

export function DotsArt({ state, uid, faceRef, mouthRef, stack, backdrop }: { state: CharacterState; uid: string; faceRef: SpanRef; mouthRef: SpanRef; stack: StackRefs; backdrop: boolean }) {
  const dot = { fill: "var(--chr-dot)" };
  const euphoric = state === "euphoric";
  return (
    <>
      {backdrop && <Layer box={[2, 2, 96, 96]} draw><circle cx="50" cy="50" r="46" className="dt-back" /></Layer>}
      {euphoric && <Layer className="dt-rainbow"><RainbowLayers uid={uid} clip={circleClip} /></Layer>}
      <Stack refs={stack} squashClass="dt-level">
        <Layer className="chr-face" nodeRef={faceRef}>
          {euphoric ? <StarEyes at={[[36, 44], [64, 44]]} /> : [36, 64].map((x) => <EyeRig key={x} x={x} y={44} r={8} pupil={<ellipse rx="6" ry="6.8" style={dot} />} />)}
          <Layer className="dt-mouth" nodeRef={mouthRef}>
            {DOT_MOUTH.idle.map((_, i) => (
              // Outer: the wave or orbit (or the live level); middle: the expression's arrangement; inner: a pulse.
              <Layer key={i} className={`dt-w dt-w${i}`}>
                <Layer className={`dt-m dt-m${i}`} origin={[50, 67]}>
                  <Layer className="dt-p" origin={[50, 67]}>
                    <Layer box={[45, 62, 10, 10]} draw><circle className="dt-dot" cx="50" cy="67" r="3.1" style={dot} /></Layer>
                  </Layer>
                </Layer>
              </Layer>
            ))}
          </Layer>
        </Layer>
      </Stack>
    </>
  );
}

/* ---------- Type "muse" ---------- */

const MUSE_BOX = [14, 16, 72, 72] as const;

export function MuseArt({ state, uid, faceRef, glowRef, levelRef, stack }: { state: CharacterState; uid: string; faceRef: SpanRef; glowRef: SpanRef; levelRef: SpanRef; stack: StackRefs }) {
  const euphoric = state === "euphoric";
  return (
    <>
      <Layer className="mu-halo-size">
        <Layer className="mu-halo-breathe">
          <Layer className="mu-level" nodeRef={levelRef}>
            <Layer box={[0, 2, 100, 100]} draw>
              <defs>
                <radialGradient id={`${uid}mh`} cx="0.5" cy="0.5" r="0.5">
                  <stop offset="0.45" style={{ stopColor: "var(--chr-body)" }} stopOpacity="0.5" />
                  <stop offset="0.75" style={{ stopColor: "var(--chr-body)" }} stopOpacity="0.16" />
                  <stop offset="1" style={{ stopColor: "var(--chr-body)" }} stopOpacity="0" />
                </radialGradient>
              </defs>
              <circle cx="50" cy="52" r="49" fill={`url(#${uid}mh)`} />
            </Layer>
          </Layer>
        </Layer>
      </Layer>
      {state === "happy" && [0, 1].map((i) => (
        <Layer key={i} className={i ? "mu-ripple mu-ripple-2" : "mu-ripple"}>
          <Layer box={[0, 2, 100, 100]} draw><circle cx="50" cy="52" r="32" fill="none" style={{ stroke: "var(--chr-body)" }} strokeWidth="2" /></Layer>
        </Layer>
      ))}
      <Stack refs={stack}>
        <Layer className="mu-swirl">
          {BLOBS.map((d, i) => (
            <Layer key={i} className={`mu-shape mu-shape-${i}`} box={MUSE_BOX} draw>
              <defs>
                <radialGradient id={`${uid}mg${i}`} cx="0.42" cy="0.36" r="0.75">
                  <stop offset="0" style={{ stopColor: "color-mix(in srgb, var(--chr-body) 30%, #ffffff)" }} />
                  <stop offset="0.55" style={{ stopColor: "var(--chr-body)" }} />
                  <stop offset="1" style={{ stopColor: "color-mix(in srgb, var(--chr-body) 78%, #101114)" }} />
                </radialGradient>
                {euphoric && <RainbowGradient id={`${uid}r${i}`} />}
              </defs>
              <path className="mu-core" d={d} fill={`url(#${uid}mg${i})`} />
              {euphoric && <path className="mu-rainbow" d={d} fill={`url(#${uid}r${i})`} />}
              <path className="mu-warm" d={d} fill="#ffc48a" />
              <path className="mu-cool" d={d} fill="#8fb4ff" />
            </Layer>
          ))}
          <Layer className="mu-glow" nodeRef={glowRef} box={MUSE_BOX} draw><path d={BLOBS[0]} fill="#fff1d6" /></Layer>
          <Layer box={MUSE_BOX} draw><ellipse cx="41" cy="37" rx="11" ry="6" fill="#fff" opacity="0.22" transform="rotate(-24 41 37)" /></Layer>
        </Layer>
        <Layer className="chr-face" nodeRef={faceRef}>
          {euphoric
            ? <StarEyes at={[[42.5, 51], [57.5, 51]]} r={0.8} light />
            : [42.5, 57.5].map((x) => <EyeRig key={x} x={x} y={51} r={7} pupil={<rect x="-1.7" y="-5" width="3.4" height="10" rx="1.7" style={{ fill: "var(--chr-eye)" }} opacity="0.92" />} />)}
        </Layer>
      </Stack>
    </>
  );
}
