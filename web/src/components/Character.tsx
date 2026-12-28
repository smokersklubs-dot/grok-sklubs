/** The sole visible bot character: the official plush companion, with its existing motion stack. */
import { memo, useEffect, useRef, useState } from "react";
import { DEFAULT_CHARACTER } from "../types";
import type { Character as CharacterLook } from "../types";
import { useReducedMotion } from "../lib/useReducedMotion";
import { usePageVisible } from "../lib/usePageVisible";
import { watchOnScreen, onScreenChange } from "../lib/onScreen";
import type { CharacterState } from "../lib/botState";
import { useT } from "../i18n";
import { Icon } from "./Icon";
import { withPhoto } from "./BotPhoto";
import { SHAPES } from "./character/shapes";
import { palette, validHex } from "./character/palette";
import { EYES } from "./character/face";
import { Overlay } from "./character/extras";
import { Stack, type StackRefs } from "./character/abstract";
import { Layer } from "./character/Layer";
import { useHandOver, useSpeaking } from "./character/life";
import { useDrive } from "./character/drive";
import { ANIMATED_COMPANIONS, CompanionImg, companionIdOf, companionMood, isAnimatedCompanion } from "./character/companion";
import { useCompanionPlay } from "./character/companionPlay";
import { companionAttention } from "../../../server/src/clientshared/companionPlayProfile";
import type { Viseme } from "../../../server/src/clientshared/companionVisemes";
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
  /** Optional aligned cue for the same bot and the same playback clock as levelSource. */
  visemeSource?: () => Viseme | null;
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

const SMALL = 32;
/** Bubbles, dots and "z"s only where they can be read. */
const OVERLAY_MIN = 44;
const FOCUSED_PORTRAIT_MIN = 36;
const NO_MOODS: readonly never[] = [];

function CharacterView({ bot, size = 36, state = "idle", level, levelSource, visemeSource, interactive = false, badge = false, ring = false, className, label }: CharacterProps) {
  const t = useT();
  const calmSystem = useReducedMotion();
  const inFront = usePageVisible(); // in the background: no blink, glance or speaking loop at all
  const look: CharacterLook = { ...DEFAULT_CHARACTER, ...(bot.character ?? {}) };
  // Legacy preferences remain readable, but never render a legacy model.
  const companionId = companionIdOf(bot);
  const shape = SHAPES.pebble;
  const eyes = EYES[look.eyes] ? look.eyes : "round";
  const custom = validHex(look.customColor);
  const small = size < SMALL;
  const amp = Math.max(0.08, Math.min(1, look.intensity ?? 0.6));
  const vu = size / 100;
  const fs = 1;

  const root = useRef<HTMLSpanElement>(null);
  const face = useRef<HTMLSpanElement>(null);
  const mouth = useRef<HTMLSpanElement>(null);
  const squash = useRef<HTMLSpanElement>(null);
  const carry = useRef<HTMLSpanElement>(null);
  const accent = useRef<HTMLSpanElement>(null);
  const motion = useRef<HTMLSpanElement>(null);
  const jelly = useRef<HTMLSpanElement>(null);
  const stack: StackRefs = { carry, accent, motion, jelly, squash };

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
  const attention = companionAttention(state);
  const cls = ["avatar", "chr", "type-companion", interactive && alive && onScreen && size >= OVERLAY_MIN && attention === "play" && isAnimatedCompanion(companionId) ? "is-play" : "", `st-${state}`, `idle-${look.idle}`, small ? "is-small" : "", ring ? "is-ring" : "", className ?? ""].filter(Boolean).join(" ");
  // The CSS motion, replayed as Web Animations whenever what it depends on changes (character/drive.ts).
  useDrive(root, [cls, amp, size, calmSystem, bot.shape, companionId, look.eyes, look.accessory, look.cheeks, look.mouth, custom, state === "speaking" ? level : ""].join("|"));
  const { tx, ty } = EYES[eyes];
  useHandOver(state, { root, face, carry, accent, motion, jelly, squash, amp, vu }, !small && alive, calmSystem);
  const talking = useSpeaking({ root, mouth, squash, family: "mascot", amp, vu, small, calm: calmSystem },
    state === "speaking" && alive && onScreen, small ? undefined : levelSource, level, visemeSource);
  // Operational work, waiting and speech always take precedence over playful reactions.
  const compact = size < 80;
  const plays = interactive && alive && onScreen && size >= FOCUSED_PORTRAIT_MIN && attention !== "locked" && isAnimatedCompanion(companionId);
  const playMood = useCompanionPlay(root, plays, attention !== "play", ANIMATED_COMPANIONS[companionId] ?? NO_MOODS, look.intensity, look.followCursor, look.idle === "still", companionId, look.idle, look.blink, compact, size >= OVERLAY_MIN);
  const mood = state === "speaking" && !talking ? "idle" : (plays && playMood) || companionMood(state);
  // The compact call bar is 34 px. Allow its live speech loop without enabling
  // autonomous reactions on small portraits or changing their dimensions.
  const liveSpeech = state === "speaking" && !small && !!visemeSource;
  const showLoop = alive && onScreen && (size >= OVERLAY_MIN || (interactive && (size >= FOCUSED_PORTRAIT_MIN || liveSpeech))) &&
    !(mood === "idle" && (look.idle === "still" || look.blink === false));

  const name = bot.name?.trim() || "";
  const aria = label === null ? undefined : label ?? (name ? t("character.aria", { name, state: t(`character.state.${state}`) }) : t(`character.state.${state}`));
  const euphoric = state === "euphoric";
  const vars = { width: size, height: size, "--amp": amp, "--chr-size": `${size}px`, "--vu": `${vu}px`, "--fu": `${vu * fs}px`, "--tx": tx, "--ty": ty, ...palette(bot.color, custom) } as React.CSSProperties;

  return (
    <span ref={root} className={cls} style={vars} role={aria ? "img" : undefined} aria-label={aria} aria-hidden={aria ? undefined : true}>
      {/* Euphoria's warm light behind everything (it was an animated drop-shadow filter). */}
      {euphoric && <Layer className="chr-eu-glow" />}
      <Stack refs={stack}>
        <Layer className="cmp-art"><CompanionImg id={companionId} interactive={plays} size={size} mood={showLoop ? mood : undefined} /></Layer>
      </Stack>
      {size >= OVERLAY_MIN && <Overlay state={state} shape={shape} />}
      {badge && (
        <span className="avatar-badge" style={{ width: Math.max(14, size * 0.36), height: Math.max(14, size * 0.36) }}>
          <Icon name="star" size={Math.max(9, size * 0.24)} />
        </span>
      )}
    </span>
  );
}

export const Character = memo(withPhoto(CharacterView)); // L161 a bot's photo instead of its character (BotPhoto.tsx)
