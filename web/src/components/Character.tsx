/**
 * The bots' animated characters: the bot's silhouette with a face, an optional accessory, and a motion for each state.
 * Drawn on a 100×100 grid (overflow visible, so accessories and bubbles may reach outside it) as a stack of HTML layers,
 * each holding an SVG of its part (components/character/Layer.tsx): every continuous motion is a CSS animation of a
 * layer's transform or opacity, which the compositor runs without the main thread; nothing animates inside an SVG.
 * JS (components/character/life.ts) only for blinks, glances, pointer-following eyes, jiggles, the hand-over between
 * expressions and the speaking level — Web Animations and CSS variables, never a React re-render.
 */
import { memo, useEffect, useId, useRef, useState } from "react";
import { DEFAULT_CHARACTER } from "../types";
import type { AvatarShape, Character as CharacterLook } from "../types";
import { useReducedMotion } from "../lib/useReducedMotion";
import { usePageVisible } from "../lib/usePageVisible";
import { watchOnScreen, onScreenChange } from "../lib/onScreen";
import type { CharacterState } from "../lib/botState";
import { useT } from "../i18n";
import { Icon } from "./Icon";
import { withPhoto } from "./BotPhoto";
import { SHAPES } from "./character/shapes";
import { palette, validHex } from "./character/palette";
import { EYES, Eyes, Mouth } from "./character/face";
import { AccessoryBack, AccessoryFront, Overlay, RainbowLayers } from "./character/extras";
import { DotsArt, MuseArt, Stack, type StackRefs } from "./character/abstract";
import { Layer } from "./character/Layer";
import { useBlinks, useFollow, useGlances, useHandOver, useSpeaking } from "./character/life";
import { useDrive } from "./character/drive";
import { ANIMATED_COMPANIONS, CompanionImg, companionIdOf, companionMood, isAnimatedCompanion } from "./character/companion";
import { useCompanionPlay } from "./character/companionPlay";
import "../styles/character.css";

export type { CharacterState };
export { validHex };

export interface CharacterBot {
  shape: string;
  color: string;
  name?: string;
  character?: Partial<CharacterLook> | null;
}

export interface CharacterProps {
  bot: CharacterBot;
  size?: number;
  state?: CharacterState;
  /** 0–1 output level while speaking (static). */
  level?: number;
  /** Read every frame while speaking, for a live level (voice call, editor preview). */
  levelSource?: () => number;
  /** Eyes may follow the pointer (when the character allows it). */
  interactive?: boolean;
  /** Primary star. */
  badge?: boolean;
  /** Selection ring. */
  ring?: boolean;
  className?: string;
  /** Accessible label; defaults to "<name>, <state>". `null` hides the image from assistive tech. */
  label?: string | null;
}

const FOLLOW_STATES: CharacterState[] = ["idle", "listening", "happy"];
/** States with small random signs of life: glances, eye squeezes and (some) jelly jiggles. */
const GLANCE_STATES: CharacterState[] = ["idle", "listening", "waiting"];
const JIGGLE_STATES: CharacterState[] = ["idle", "listening"];
const SMALL = 32;
/** Bubbles, dots and "z"s only where they can be read. */
const OVERLAY_MIN = 44;
const NO_MOODS: readonly never[] = [];

function CharacterView({ bot, size = 36, state = "idle", level, levelSource, interactive = false, badge = false, ring = false, className, label }: CharacterProps) {
  const t = useT();
  const calmSystem = useReducedMotion();
  const inFront = usePageVisible(); // in the background: no blink, glance or speaking loop at all
  const look: CharacterLook = { ...DEFAULT_CHARACTER, ...(bot.character ?? {}) };
  // « Compagnons » (the default): a plush companion picture; the classic types are kept for the bots that chose them.
  const type = look.type === "dots" || look.type === "muse" || look.type === "mascot" ? look.type : "companion";
  const companion = type === "companion";
  // A companion borrows the round body's anchors for its bubbles and "z"s.
  const shape = companion ? SHAPES.pebble : SHAPES[bot.shape as AvatarShape] ?? SHAPES.circle;
  const eyes = EYES[look.eyes] ? look.eyes : "round";
  const custom = validHex(look.customColor);
  const small = size < SMALL;
  const amp = Math.max(0.08, Math.min(1, look.intensity ?? 0.6));
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const vu = size / 100;
  const fs = type === "mascot" ? shape.s : 1;

  const root = useRef<HTMLSpanElement>(null);
  const face = useRef<HTMLSpanElement>(null);
  const mouth = useRef<HTMLSpanElement>(null);
  const squash = useRef<HTMLSpanElement>(null);
  const level$ = useRef<HTMLSpanElement>(null);
  const carry = useRef<HTMLSpanElement>(null);
  const accent = useRef<HTMLSpanElement>(null);
  const motion = useRef<HTMLSpanElement>(null);
  const jelly = useRef<HTMLSpanElement>(null);
  const stack: StackRefs = { carry, accent, motion, jelly, squash };
  /** Where the pointer-following eyes last looked, so a glance can come back to it. */
  const followed = useRef<{ x: number; y: number } | null>(null);

  // Off screen, its CSS animations pause (lib/onScreen.ts).
  const [onScreen,setOnScreen]=useState(false);
  useEffect(()=>{
    const el=root.current;
    if(!el)return;
    const unlisten=onScreenChange(el,away=>setOnScreen(!away));
    const unwatch=watchOnScreen(el);
    setOnScreen(!el.hasAttribute("data-away"));
    return ()=>{unlisten();unwatch();};
  },[]);

  const alive = !calmSystem && inFront;
  const cls = ["avatar", "chr", `type-${type}`, companion && interactive && alive && onScreen && size >= OVERLAY_MIN && FOLLOW_STATES.includes(state) && isAnimatedCompanion(companionIdOf(bot)) ? "is-play" : "", `st-${state}`, `idle-${look.idle}`, small ? "is-small" : "", ring ? "is-ring" : "", className ?? ""].filter(Boolean).join(" ");
  // The CSS motion, replayed as Web Animations whenever what it depends on changes (character/drive.ts).
  useDrive(root, [cls, amp, size, calmSystem, bot.shape, companion ? companionIdOf(bot) : "", look.eyes, look.accessory, look.cheeks, look.mouth, custom, state === "speaking" ? level : ""].join("|"));
  const { tx, ty } = type === "dots" ? { tx: 5, ty: 4 } : type === "muse" ? { tx: 4, ty: 3 } : EYES[eyes];
  useHandOver(state, { root, face, carry, accent, motion, jelly, squash, amp, vu }, !small && alive, calmSystem);
  useBlinks(root, alive && !companion && look.blink && !small && state !== "sleeping" && state !== "happy" && state !== "euphoric");
  const canFollow = !companion && interactive && look.followCursor && !small && FOLLOW_STATES.includes(state);
  // Mascot pupils dilate a little when the character is happy or listening (others have no pupil scale).
  const gaze = { fu: vu * fs, dil: type === "mascot" ? (state === "listening" || state === "happy" ? 1.2 : 1) : 0 };
  useFollow(root, face, followed, canFollow && !calmSystem, tx, ty, gaze);
  const glances = !companion && !small && size >= OVERLAY_MIN && GLANCE_STATES.includes(state);
  const jiggles = glances && JIGGLE_STATES.includes(state) && !(state === "idle" && look.idle === "still");
  useGlances({ root, face, accent, glances, jiggles, canFollow, followed, tx, ty, amp, gaze }, alive);
  useSpeaking({ root, mouth, squash: type === "muse" ? level$ : squash, family: companion ? "mascot" : type, amp, vu, small, calm: calmSystem }, state === "speaking", levelSource && !small && alive ? levelSource : undefined, level);

  // An animated companion on a large, interactive placement plays with the person (character/companionPlay.ts).
  const companionId = companion ? companionIdOf(bot) : "";
  // Operational work, waiting and speech always take precedence over playful reactions.
  const plays = companion && interactive && alive && onScreen && size >= OVERLAY_MIN && FOLLOW_STATES.includes(state) && isAnimatedCompanion(companionId);
  const playMood = useCompanionPlay(root, plays, !FOLLOW_STATES.includes(state), ANIMATED_COMPANIONS[companionId] ?? NO_MOODS);

  const name = bot.name?.trim() || "";
  const aria = label === null ? undefined : label ?? (name ? t("character.aria", { name, state: t(`character.state.${state}`) }) : t(`character.state.${state}`));
  const euphoric = state === "euphoric";
  const { fx, fy } = shape;
  const vars = { width: size, height: size, "--amp": amp, "--chr-size": `${size}px`, "--vu": `${vu}px`, "--fu": `${vu * fs}px`, "--tx": tx, "--ty": ty, ...palette(bot.color, custom) } as React.CSSProperties;

  return (
    <span ref={root} className={cls} style={vars} role={aria ? "img" : undefined} aria-label={aria} aria-hidden={aria ? undefined : true}>
      {/* Euphoria's warm light behind everything (it was an animated drop-shadow filter). */}
      {euphoric && <Layer className="chr-eu-glow" />}
      {companion ? (
        <Stack refs={stack}>
          <Layer className="cmp-art"><CompanionImg id={companionId} size={size} mood={alive && onScreen && size >= OVERLAY_MIN ? playMood ?? companionMood(state) : undefined} /></Layer>
        </Stack>
      ) : type === "dots" ? (
        <DotsArt state={state} uid={uid} faceRef={face} mouthRef={mouth} stack={stack} backdrop={size >= 20} />
      ) : type === "muse" ? (
        <MuseArt state={state} uid={uid} faceRef={face} glowRef={mouth} levelRef={level$} stack={stack} />
      ) : (
        <>
          {!small && (
            <Layer className="chr-floor">
              <Layer box={[10, 90, 80, 12]} draw><ellipse cx="50" cy="96" rx="38" ry="4.6" fill="#000" opacity="0.07" /><ellipse cx="50" cy="96" rx="27" ry="2.8" fill="#000" opacity="0.16" /></Layer>
            </Layer>
          )}
          <Stack refs={stack}>
            <Layer box={[-5, -40, 110, 145]} draw>
              <defs>
                {/* Clay-toy material: a soft key light from the top left, shade towards the bottom right. */}
                <radialGradient id={`${uid}h`} cx="34" cy="24" r="46" gradientUnits="userSpaceOnUse">
                  <stop offset="0" stopColor="#fff" stopOpacity="0.42" />
                  <stop offset="0.45" stopColor="#fff" stopOpacity="0.1" />
                  <stop offset="1" stopColor="#fff" stopOpacity="0" />
                </radialGradient>
                {/* Shade in a deep tone of the body itself (not grey), so colours stay rich at the edges. */}
                <radialGradient id={`${uid}d`} cx="44" cy="40" r="62" gradientUnits="userSpaceOnUse">
                  <stop offset="0.5" style={{ stopColor: "var(--chr-deep)" }} stopOpacity="0" />
                  <stop offset="1" style={{ stopColor: "var(--chr-deep)" }} stopOpacity="0.62" />
                </radialGradient>
                {/* Bounce light from the floor, bottom right: the body reads round, not flat. */}
                <radialGradient id={`${uid}b`} cx="72" cy="96" r="34" gradientUnits="userSpaceOnUse">
                  <stop offset="0" stopColor="#fff4e8" stopOpacity="0.26" />
                  <stop offset="1" stopColor="#fff4e8" stopOpacity="0" />
                </radialGradient>
                {/* A small soft specular glint under the key light. */}
                <radialGradient id={`${uid}s`} cx="0.5" cy="0.5" r="0.5">
                  <stop offset="0" stopColor="#fff" stopOpacity="0.55" />
                  <stop offset="1" stopColor="#fff" stopOpacity="0" />
                </radialGradient>
                {!small && (
                  <filter id={`${uid}g`} x="0" y="0" width="100%" height="100%">
                    <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="7" result="n" />
                    <feColorMatrix in="n" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0.22 0 0 0 -0.07" />
                  </filter>
                )}
                <mask id={`${uid}m`} maskUnits="userSpaceOnUse" x="-5" y="-5" width="110" height="110">
                  <g fill="#fff" stroke="#fff" strokeWidth={shape.sw} strokeLinejoin="round">{shape.art}</g>
                </mask>
              </defs>
              <AccessoryBack kind={look.accessory} shape={shape} />
              {custom && (
                <g fill="none" style={{ stroke: "var(--chr-rim)" }} strokeWidth={shape.sw + 2.4} strokeLinejoin="round">{shape.art}</g>
              )}
              <g style={{ fill: "var(--chr-body)", stroke: "var(--chr-body)" }} strokeWidth={shape.sw} strokeLinejoin="round">{shape.art}</g>
              {!euphoric && <Shading uid={uid} small={small} />}
            </Layer>
            {euphoric && (
              <>
                <RainbowLayers uid={uid} clip={(id) => ({ defs: <mask id={id} maskUnits="userSpaceOnUse" x="-5" y="-5" width="110" height="110"><g fill="#fff" stroke="#fff" strokeWidth={shape.sw} strokeLinejoin="round">{shape.art}</g></mask>, ref: `url(#${id})`, mask: true })} />
                {/* The material's light and shade over the rainbow. */}
                <Layer box={[-5, -5, 110, 110]} draw>
                  <defs>
                    <radialGradient id={`${uid}h2`} cx="34" cy="24" r="46" gradientUnits="userSpaceOnUse"><stop offset="0" stopColor="#fff" stopOpacity="0.42" /><stop offset="0.45" stopColor="#fff" stopOpacity="0.1" /><stop offset="1" stopColor="#fff" stopOpacity="0" /></radialGradient>
                    <radialGradient id={`${uid}d2`} cx="44" cy="40" r="62" gradientUnits="userSpaceOnUse"><stop offset="0.55" stopColor="#000" stopOpacity="0" /><stop offset="1" stopColor="#000" stopOpacity="0.3" /></radialGradient>
                    <mask id={`${uid}m2`} maskUnits="userSpaceOnUse" x="-5" y="-5" width="110" height="110"><g fill="#fff" stroke="#fff" strokeWidth={shape.sw} strokeLinejoin="round">{shape.art}</g></mask>
                  </defs>
                  <g mask={`url(#${uid}m2)`}>
                    <rect x="-5" y="-5" width="110" height="110" fill={`url(#${uid}d2)`} />
                    <rect x="-5" y="-5" width="110" height="110" fill={`url(#${uid}h2)`} />
                  </g>
                </Layer>
              </>
            )}
            {/* The face, in face units (between the eyes); its own transform is the head turning a little after the eyes. */}
            <Layer className="chr-face" nodeRef={face} box={[fx - 50 * fs, fy - 50 * fs, 100 * fs, 100 * fs]} units={[-50, -50, 100, 100]}>
              {look.cheeks && (
                <Layer className="chr-cheeks" box={[-EYES[eyes].dx - 14, 5, 2 * EYES[eyes].dx + 28, 9]} draw>
                  <g fill="#ff8fa8">
                    <ellipse cx={-(EYES[eyes].dx + 8)} cy="9.5" rx="5" ry="3.1" />
                    <ellipse cx={EYES[eyes].dx + 8} cy="9.5" rx="5" ry="3.1" />
                  </g>
                </Layer>
              )}
              {state === "waiting" && (
                <Layer box={[-30, -22, 60, 14]} draw>
                  <g fill="none" style={{ stroke: "var(--chr-feat)" }} strokeWidth="2.3" strokeLinecap="round">
                    <path d={`M${-EYES[eyes].dx - 6} ${eyes === "visor" ? -12 : -13.5} Q${-EYES[eyes].dx} ${eyes === "visor" ? -17 : -19} ${-EYES[eyes].dx + 5} ${eyes === "visor" ? -13 : -15}`} />
                    <path d={`M${EYES[eyes].dx - 5} ${eyes === "visor" ? -12 : -13} Q${EYES[eyes].dx} ${eyes === "visor" ? -13 : -14} ${EYES[eyes].dx + 6} ${eyes === "visor" ? -11.5 : -12.5}`} />
                  </g>
                </Layer>
              )}
              <Eyes style={eyes} state={state} uid={uid} />
              {(look.mouth || euphoric) && <Mouth state={state} mouthRef={mouth} fine={eyes === "googly"} dy={eyes === "googly" ? 2.6 : 0} />}
            </Layer>
            <AccessoryFront kind={look.accessory} shape={shape} />
          </Stack>
        </>
      )}
      {size >= OVERLAY_MIN && (type === "mascot" || companion || state === "waiting" || euphoric) && <Overlay state={state} shape={shape} />}
      {badge && (
        <span className="avatar-badge" style={{ width: Math.max(14, size * 0.36), height: Math.max(14, size * 0.36) }}>
          <Icon name="star" size={Math.max(9, size * 0.24)} />
        </span>
      )}
    </span>
  );
}

/** The clay material over the body: a shade in the body's own deep tone, a bounce light from the floor, the key light,
 * and (large avatars) a soft glint and a fine grain, inside the silhouette. */
function Shading({ uid, small }: { uid: string; small: boolean }) {
  return (
    <g mask={`url(#${uid}m)`}>
      <rect x="-5" y="-5" width="110" height="110" fill={`url(#${uid}d)`} />
      <rect x="-5" y="-5" width="110" height="110" fill={`url(#${uid}b)`} />
      <rect x="-5" y="-5" width="110" height="110" fill={`url(#${uid}h)`} />
      {!small && <ellipse cx="31" cy="21" rx="10" ry="5.5" transform="rotate(-28 31 21)" fill={`url(#${uid}s)`} />}
      {!small && <rect x="-5" y="-5" width="110" height="110" filter={`url(#${uid}g)`} />}
    </g>
  );
}

export const Character = memo(withPhoto(CharacterView)); // L161 a bot's photo instead of its character (BotPhoto.tsx)
