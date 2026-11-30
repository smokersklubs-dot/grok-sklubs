/**
 * The mascot's face (eyes, mouth) and the star eyes every family shares in euphoria — the same drawings as before,
 * each moving part in its own layer (Layer.tsx) so blinks, glances and the speaking mouth never repaint the body.
 * Face units: the origin is between the eyes, before the shape's face scale.
 */
import type { ReactNode, Ref } from "react";
import type { Character as CharacterLook } from "../../types";
import type { CharacterState } from "../../lib/characterState";
import { starPoints } from "./shapes";
import { Layer, type Box } from "./Layer";

export type EyeStyle = CharacterLook["eyes"];
/** Half spacing between the eyes and how far the pupils may travel (face units). */
export const EYES: Record<EyeStyle, { dx: number; tx: number; ty: number }> = {
  googly: { dx: 11.4, tx: 4.6, ty: 4.4 },
  round: { dx: 13, tx: 3.2, ty: 3.2 },
  oval: { dx: 12, tx: 2.4, ty: 3.8 },
  wide: { dx: 14, tx: 5, ty: 5 },
  dot: { dx: 12, tx: 2.4, ty: 2.4 },
  sleepy: { dx: 13, tx: 3, ty: 1.4 },
  visor: { dx: 11, tx: 5.5, ty: 1.5 },
};

const PUPIL = "#1b1d21";
const WHITE_STROKE = "rgba(0,0,0,0.14)";
const STAR_EYE = starPoints(10.5, 4.6, 0, 0);

/** One eye's parts: what stays (white), what looks around (pupil) and what lies over it (lid, glint). */
function eyeParts(style: EyeStyle, gradient: string): { under?: ReactNode; pupil: ReactNode; over?: ReactNode; r: number } {
  switch (style) {
    case "googly":
      // Big glossy toy eyes: a white bead with a soft grey rim and a large dark pupil.
      return {
        r: 12,
        under: <>
          <defs>
            <radialGradient id={gradient} cx="-2.5" cy="-3" r="13" gradientUnits="userSpaceOnUse">
              <stop offset="0.55" stopColor="#ffffff" />
              <stop offset="1" stopColor="#c9ccd3" />
            </radialGradient>
          </defs>
          <circle r="10.8" fill={`url(#${gradient})`} />
        </>,
        pupil: <><circle r="5.3" fill={PUPIL} /><circle cx="-1.7" cy="-1.9" r="1.5" fill="#fff" opacity="0.9" /></>,
        over: <ellipse cx="-3.6" cy="-5.2" rx="3.2" ry="1.7" fill="#fff" opacity="0.75" transform="rotate(-28 -3.6 -5.2)" />,
      };
    case "oval":
      return { r: 11, under: <ellipse rx="6.6" ry="9.4" fill="#fff" stroke={WHITE_STROKE} strokeWidth="0.8" />, pupil: <><ellipse rx="3.6" ry="4.9" fill={PUPIL} /><circle cx="-1.2" cy="-2" r="1.3" fill="#fff" /></> };
    case "wide":
      return { r: 12, under: <circle r="10.4" fill="#fff" stroke={WHITE_STROKE} strokeWidth="0.8" />, pupil: <><circle r="3.9" fill={PUPIL} /><circle cx="-1.3" cy="-1.4" r="1.2" fill="#fff" /></> };
    case "dot":
      return { r: 9, pupil: <><ellipse rx="3.7" ry="4.7" style={{ fill: "var(--chr-feat)" }} /><circle cx="-1" cy="-1.8" r="1.1" fill="#fff" opacity="0.85" /></> };
    case "sleepy":
      return {
        r: 11,
        under: <circle r="8.5" fill="#fff" stroke={WHITE_STROKE} strokeWidth="0.8" />,
        pupil: <><circle cy="2" r="4.3" fill={PUPIL} /><circle cx="-1.2" cy="1.2" r="1.2" fill="#fff" /></>,
        // Heavy upper lid
        over: <>
          <path d="M-9.4 -0.6 A9.4 9.4 0 0 1 9.4 -0.6 Z" style={{ fill: "var(--chr-body)" }} />
          <path d="M-8.8 -0.6 Q0 1.2 8.8 -0.6" fill="none" style={{ stroke: "var(--chr-feat)" }} strokeWidth="1.8" strokeLinecap="round" />
        </>,
      };
    case "visor":
      return { r: 7, pupil: <rect x="-4.6" y="-2.6" width="9.2" height="5.2" rx="2.6" style={{ fill: "var(--chr-light)" }} /> };
    default:
      return { r: 10, under: <circle r="8.5" fill="#fff" stroke={WHITE_STROKE} strokeWidth="0.8" />, pupil: <><circle r="4.4" fill={PUPIL} /><circle cx="-1.4" cy="-1.7" r="1.35" fill="#fff" /></> };
  }
}

/**
 * One eye: `chr-eye` takes the expression's shape (wider when listening…), `chr-lid` blinks and squeezes (Web
 * Animations from Character.tsx), `chr-gaze` follows the expression (looking up while thinking…) and `chr-pupil` the
 * pointer or a glance (--fx/--fy on the face). Everything pivots on the eye's centre.
 */
export function EyeRig({ x, y, r, under, pupil, over }: { x: number; y: number; r: number; under?: ReactNode; pupil: ReactNode; over?: ReactNode }) {
  const box: Box = [x - r, y - r, 2 * r, 2 * r];
  const at = (n: ReactNode) => <g transform={`translate(${x} ${y})`}>{n}</g>;
  return (
    <Layer className="chr-eye" origin={[x, y]}>
      <Layer className="chr-pop" origin={[x, y]}>
      <Layer className="chr-lid" origin={[x, y]}>
        {under ? <Layer box={box} draw>{at(under)}</Layer> : null}
        <Layer className="chr-gaze">
          <Layer className="chr-pupil" origin={[x, y]}>
            <Layer box={box} draw>{at(pupil)}</Layer>
          </Layer>
        </Layer>
        {over ? <Layer box={box} draw>{at(over)}</Layer> : null}
      </Layer>
      </Layer>
    </Layer>
  );
}

/** Sparkling star eyes (euphoria), each twinkling on its own centre. */
export function StarEyes({ at, r = 1, light = false }: { at: [number, number][]; r?: number; light?: boolean }) {
  return (
    <>
      {at.map(([x, y], i) => (
        <Layer key={i} className={`chr-star-eye chr-star-eye-${i}`} origin={[x, y]}>
          <Layer box={[x - 12 * r, y - 12 * r, 24 * r, 24 * r]} draw>
            <g transform={`translate(${x} ${y}) scale(${r})`}>
              <polygon points={STAR_EYE} fill={light ? "#fff6c8" : "#ffd84a"} stroke="#4a2c00" strokeWidth={light ? 1.4 : 1.3} strokeLinejoin="round" />
              {!light && <circle cx="-2" cy="-2.6" r="1.7" fill="#fff" />}
            </g>
          </Layer>
        </Layer>
      ))}
    </>
  );
}

const CLOSED = "M-5.6 -0.5 Q0 4.2 5.6 -0.5";
const SQUINT = "M-5.8 2 Q0 -5 5.8 2";
const VISOR: Box = [-25, -7.5, 50, 15];

function Visor() {
  return (
    <Layer box={[-26, -9, 52, 18]} draw>
      <rect x="-25" y="-7.5" width="50" height="15" rx="7.5" fill="#17191d" stroke="rgba(255,255,255,0.14)" strokeWidth="0.8" />
    </Layer>
  );
}

/** The mascot's eyes for an expression, in face units; `chr-eyes` scales them together (listening). */
export function Eyes({ style, state, uid }: { style: EyeStyle; state: CharacterState; uid: string }) {
  const { dx } = EYES[style];
  const visor = style === "visor";
  let inner: ReactNode;
  if (state === "euphoric") {
    inner = <>{visor && <Visor />}<StarEyes at={[[-dx, 0], [dx, 0]]} r={visor ? 0.62 : style === "googly" ? 1.05 : 0.95} /></>;
  } else if (state === "sleeping" || state === "happy") {
    const closed = state === "sleeping";
    inner = (
      <>
        {visor && <Visor />}
        <Layer box={[-dx - 9, -9, 2 * dx + 18, 18]} draw>
          {visor ? (
            <g fill="none" style={{ stroke: "var(--chr-light)" }} strokeWidth="2.4" strokeLinecap="round" opacity={closed ? 0.55 : 1}>
              {[-dx, dx].map((x) => <path key={x} transform={`translate(${x} ${closed ? -0.5 : 0}) scale(0.8)`} d={closed ? CLOSED : SQUINT} />)}
            </g>
          ) : (
            <g fill="none" style={{ stroke: "var(--chr-feat)" }} strokeWidth="2.7" strokeLinecap="round">
              {[-dx, dx].map((x) => <path key={x} transform={`translate(${x} 0)`} d={closed ? CLOSED : SQUINT} />)}
            </g>
          )}
        </Layer>
      </>
    );
  } else {
    inner = (
      <>
        {visor && <Visor />}
        {[-dx, dx].map((x, i) => {
          const parts = eyeParts(style, `${uid}b${i}`);
          return <EyeRig key={x} x={x} y={0} r={parts.r} under={parts.under} pupil={parts.pupil} over={parts.over} />;
        })}
        {visor && (
          // The shine sweeping across the visor, clipped to it by its own rounded box.
          <Layer box={VISOR} className="chr-visor-clip" style={{ borderRadius: "15% / 50%", overflow: "hidden" }}>
            <Layer className="chr-sweep">
              <Layer box={[-10, -10, 20, 20]} draw>
                <rect x="-3" y="-9" width="4" height="18" fill="#fff" opacity="0.22" transform="skewX(-18)" />
              </Layer>
            </Layer>
          </Layer>
        )}
      </>
    );
  }
  // `chr-eyes-pop`: the new eyes open into their expression (life.ts), on its own layer so nothing else animates there.
  return <Layer className="chr-eyes-pop" origin={[0, 0]}><Layer className="chr-eyes" origin={[0, 0]}>{inner}</Layer></Layer>;
}

/* ---------- Mouth ---------- */

/** Where each expression's mouth pivots (its own centre), face units. */
const MOUTH_PIVOT: Record<CharacterState, [number, number]> = {
  idle: [0, 13.6], thinking: [3, 13.5], working: [0, 13.4], waiting: [0, 14], speaking: [0, 14.9],
  happy: [0, 13.9], sleeping: [0, 14], euphoric: [0, 16.95], listening: [0, 13.85],
};

/** The mascot's mouth. `chr-mouth` moves on its own (micro smiles, chewing…); speaking opens `chr-mouth-open`. */
export function Mouth({ state, mouthRef, fine = false, dy = 0 }: { state: CharacterState; mouthRef: Ref<HTMLSpanElement>; fine?: boolean; dy?: number }) {
  const sw = fine ? 1.7 : 2.5;
  const feat = { stroke: "var(--chr-feat)" };
  const fill = { fill: "var(--chr-feat)" };
  const box: Box = [-10, 8 + dy, 20, 18];
  const [px, py] = MOUTH_PIVOT[state] ?? MOUTH_PIVOT.idle;
  const draw = (n: ReactNode) => <Layer box={box} draw><g transform={dy ? `translate(0 ${dy})` : undefined}>{n}</g></Layer>;
  let art: ReactNode;
  switch (state) {
    case "thinking":
      art = draw(<ellipse cx="3" cy="13.5" rx="2.2" ry="2.6" style={fill} />);
      break;
    case "working":
      art = draw(<path d="M-3.6 13 Q0 14.6 3.6 13" fill="none" style={feat} strokeWidth={sw} strokeLinecap="round" />);
      break;
    case "waiting":
      art = draw(<path d="M-4.4 14 H4.4" fill="none" style={feat} strokeWidth={sw} strokeLinecap="round" />);
      break;
    case "speaking":
      // Opens with the level from the top lip (15 % down the open mouth).
      art = (
        <Layer className="chr-mouth-open" nodeRef={mouthRef} origin={[0, 11.68 + dy]}>
          {draw(<g transform="translate(0 11.5)">
            <ellipse cx="0" cy="3.4" rx="5.4" ry="4.6" style={fill} />
            <ellipse cx="0" cy="6" rx="3" ry="1.6" fill="#ff8fa3" opacity="0.85" />
          </g>)}
        </Layer>
      );
      break;
    case "happy":
      art = draw(<g>
        <path d="M-7 11.5 Q0 21 7 11.5 Z" style={{ ...fill, ...feat }} strokeWidth="1.6" strokeLinejoin="round" />
        <path d="M-3.2 16.6 Q0 15 3.2 16.6 Q0 18.6 -3.2 16.6 Z" fill="#ff8fa3" />
      </g>);
      break;
    case "sleeping":
      art = draw(<ellipse cx="0" cy="14" rx="1.7" ry="1.3" style={fill} />);
      break;
    case "euphoric":
      // Wide open, shouting with joy (always dark, so it reads on the rainbow body).
      art = (
        <Layer className="chr-shout" origin={[0, 10.61 + dy]}>
          {draw(<g transform="translate(0 10.5)">
            <path d="M-9 0 Q0 -2.2 9 0 Q8.6 13 0 14 Q-8.6 13 -9 0 Z" fill="#2a1220" stroke="#2a1220" strokeWidth="1.2" strokeLinejoin="round" />
            <path d="M-6.4 0.4 Q0 -1 6.4 0.4 L6 2.6 Q0 1.4 -6 2.6 Z" fill="#fff" opacity="0.92" />
            <ellipse cx="0" cy="9.6" rx="4.8" ry="2.8" fill="#ff8fa3" />
          </g>)}
        </Layer>
      );
      break;
    case "listening":
      art = draw(<path d="M-4 13 Q0 16.4 4 13" fill="none" style={feat} strokeWidth={sw} strokeLinecap="round" />);
      break;
    default:
      art = draw(<path d="M-5 12.6 Q0 16.6 5 12.6" fill="none" style={feat} strokeWidth={sw} strokeLinecap="round" />);
  }
  return <Layer box={box} className="chr-mouth-pop" origin={[px, py + dy]}><Layer className="chr-mouth" origin={[px, py + dy]}>{art}</Layer></Layer>;
}
