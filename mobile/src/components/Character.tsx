/** The existing bot identity on mobile: same silhouettes, families and accessory anchors as the web. */
import { memo, useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { currentNativeViseme, playbackMotion } from "../voice/playbackMotion";
import { SPEECH_STALE_MS } from "../../../server/src/clientshared/companionSpeechMotion";
import { isClosedViseme } from "../../../server/src/clientshared/companionVisemes";
import { companionFor } from "../../../server/src/companions";
import { ANIMATED_COMPANIONS, COMPANION_LOOP_VERSION, companionLoop, companionMood, type CompanionMood } from "../../../server/src/clientshared/companionAnimation";
import { Animated, PixelRatio, View } from "react-native";
import { Image } from "expo-image";
import { useStore } from "../state/store";
import Svg, { Defs, G, LinearGradient, Path, Rect, Stop, Text as SvgText } from "react-native-svg";
import type { Bot } from "../api/types";
import { useTheme, type Colors } from "../theme";
import { VIEWBOX } from "./character/abstract";
import { companionUri, type CharacterState } from "./character/model";
import { useMotionAllowed } from "./character/motionPreferences";
import { useBodyMotion } from "./character/useCharacterMotion";
import { companionAmbientReaction, companionAttention, companionPlayProfile } from "../../../server/src/clientshared/companionPlayProfile";

export { stateOf } from "./character/model";
export { useCharacterState } from "./character/useCharacterState";
export type { CharacterState };

interface Props {
  bot: Pick<Bot, "shape" | "color" | "name"> & { character?: Partial<Bot["character"]> | null; id?: Bot["id"] };
  size?: number;
  state?: CharacterState;
  /** Only the focused conversation opts the small header into animated portraits. */
  chatHeader?: boolean;
}

/** Keyed by the exact URL. A different mood, portrait or motion preference cancels the pending retry. */
function Portrait({ still, loop, size, sleeping }: { still: string; loop: string | null; size: number; sleeping: boolean }) {
  const [attempt, setAttempt] = useState<"first" | "waiting" | "retry" | "static">("first");
  useEffect(() => {
    if (attempt !== "waiting") return;
    const timer = setTimeout(() => setAttempt("retry"), 3000);
    return () => clearTimeout(timer);
  }, [attempt]);
  const playing = loop && (attempt === "first" || attempt === "retry");
  return (
    <Image
      source={{ uri: playing ? loop : still }}
      placeholder={playing ? { uri: still } : undefined}
      placeholderContentFit="contain"
      onError={playing ? () => setAttempt(current =>
        current === attempt ? (attempt === "first" ? "waiting" : "static") : current
      ) : undefined}
      style={{ width: size, height: size, opacity: sleeping ? 0.72 : 1 }}
      contentFit="contain" cachePolicy="memory-disk" transition={0}
    />
  );
}

/** Subscribe only while this portrait is speaking. A boolean snapshot avoids
 * React work per audio sample and leaves the body and call state untouched. */
function useMouthClosed(botId?: string) {
  const subscribe = useCallback((change: () => void) =>
    botId ? playbackMotion.subscribe(botId, change, SPEECH_STALE_MS) : () => {}, [botId]);
  return useSyncExternalStore(subscribe, () => !!botId && isClosedViseme(currentNativeViseme(botId)), () => false);
}

function CharacterImpl({ bot, size = 40, state = "idle", chatHeader = false }: Props) {
  const { c } = useTheme();
  const id = companionFor(bot);
  // Only the official collection is rendered, including historical bot records.
  const look = { ...bot.character, type: "companion" as const, companion: id };
  const allowed = useMotionAllowed();
  const motion = useBodyMotion(state, look, size, allowed && (size >= 44 || (chatHeader && size >= 36)), bot.id);
  const bubble = state === "waiting" && size >= 28 ? <G x="88" y="4">
    <Path d="M-10 -9 H10 A5 5 0 0 1 15 -4 V5 A5 5 0 0 1 10 10 H-3 L-8 15 L-7 10 H-10 A5 5 0 0 1 -15 5 V-4 A5 5 0 0 1 -10 -9 Z" fill={c.surface} stroke={c.borderStrong} strokeWidth={1.4} />
    <SvgText x="0" y="6" textAnchor="middle" fontSize="15" fontWeight="800" fill={c.text}>?</SvgText>
  </G> : null;
  const origin = useStore((s) => s.origin);
  const uri = companionUri(origin, id, size, PixelRatio.get());
  const largeEnough = size >= 44 || (chatHeader && size >= 36);
  const [idleReaction, setIdleReaction] = useState<{ id: string; mood: CompanionMood } | null>(null);
  const energy = look.intensity ?? 0.6;
  const compact = chatHeader && size < 80;
  const mayPlay = allowed && (size >= 80 || (chatHeader && size >= 36)) && companionAttention(state) === "play" && look.idle !== "still" && look.blink !== false;
  useEffect(() => {
    setIdleReaction(null);
    const preferences = { id, idle: look.idle, blink: look.blink, compact };
    const profile = companionPlayProfile(energy, !mayPlay, preferences);
    const options = ANIMATED_COMPANIONS[id] ?? [];
    if (!profile.autonomous || !companionAmbientReaction(options, null, () => 0, preferences)) return;
    let timer: ReturnType<typeof setTimeout>;
    let previous: CompanionMood | null = null;
    const schedule = () => {
      timer = setTimeout(() => {
        const reaction = companionAmbientReaction(options, previous, Math.random, preferences);
        if (!reaction) return;
        previous = reaction.mood;
        setIdleReaction({ id, mood: previous });
        timer = setTimeout(() => { setIdleReaction(null); schedule(); }, reaction.duration);
      }, profile.minDelay + Math.random() * profile.jitter);
    };
    schedule();
    return () => clearTimeout(timer);
  }, [id, energy, mayPlay, look.idle, look.blink, compact]);
  const mouthClosed = useMouthClosed(allowed && largeEnough && state === "speaking" ? bot.id : undefined);
  const desired = mouthClosed ? "idle" : mayPlay && idleReaction?.id === id ? idleReaction.mood : companionMood(state);
  const stillAtRest = desired === "idle" && (look.idle === "still" || look.blink === false);
  const mood = allowed && largeEnough && !stillAtRest ? companionLoop(id, desired) : null;
  const animatedUri = uri && mood ? uri.replace("/companions/", "/companions/anim/").replace(/\.webp$/, "-" + mood + ".webp?v=" + COMPANION_LOOP_VERSION) : null;
  return (
    <View style={{ width: size, height: size }} accessible={false} importantForAccessibility="no-hide-descendants">
      <Animated.View style={[{ width: size, height: size }, motion]}>
        <View style={{ width: size, height: size }}>
          {uri ? <Portrait key={animatedUri ?? uri} still={uri} loop={animatedUri} size={size} sleeping={state === "sleeping"} /> : null}
          {bubble ? <Svg width={size} height={size} viewBox={VIEWBOX} style={{ position: "absolute", left: 0, top: 0 }}>{bubble}</Svg> : null}
        </View>
      </Animated.View>
    </View>
  );
}
export const Character = memo(CharacterImpl);

/** The brand mark: a bleu nuit → turquoise rounded square with the white "S" (web/public/icon.svg). */
export function Logo({ size = 56 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 512 512" accessibilityLabel="Ollobu">
      <Defs><LinearGradient id="sk-logo-g" x1="0.08" y1="0" x2="0.92" y2="1"><Stop offset="0" stopColor="#1b2f5c" /><Stop offset="1" stopColor="#1cafa8" /></LinearGradient></Defs>
      <Rect x="24" y="24" width="464" height="464" rx="132" fill="url(#sk-logo-g)" />
      <Path fill="none" stroke="#fff" strokeWidth={46} strokeLinecap="round" strokeLinejoin="round" d="M330 186c-14-30-40-46-76-46-46 0-78 24-78 58 0 36 30 48 80 58 52 10 84 24 84 62 0 36-34 62-84 62-40 0-70-18-84-50" />
    </Svg>
  );
}

export type { Colors };
