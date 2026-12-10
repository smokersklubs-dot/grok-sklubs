/** The existing bot identity on mobile: same silhouettes, families and accessory anchors as the web. */
import { memo, useId, useState } from "react";
import { companionLoop, companionMood } from "../../../server/src/clientshared/companionAnimation";
import { Animated, PixelRatio, View } from "react-native";
import { Image } from "expo-image";
import { useStore } from "../state/store";
import Svg, { Defs, Ellipse, G, LinearGradient, Mask, Path, RadialGradient, Rect, Stop, Text as SvgText } from "react-native-svg";
import type { Bot } from "../api/types";
import { botColor, useTheme, type Colors } from "../theme";
import { AccessoryArt } from "./character/accessories";
import { DotsArt, MuseArt, VIEWBOX } from "./character/abstract";
import { EYE_DX, Eyes, Mouth } from "./character/face";
import { ACCENT, companionUri, familyOf, luminance, mix, type CharacterState } from "./character/model";
import { useMotionAllowed } from "./character/motionPreferences";
import { SHAPES } from "./character/shapes";
import { useBlink, useBodyMotion } from "./character/useCharacterMotion";

export { stateOf } from "./character/model";
export { useCharacterState } from "./character/useCharacterState";
export type { CharacterState };

interface Props {
  bot: Pick<Bot, "shape" | "color" | "name"> & { character?: Partial<Bot["character"]> | null };
  size?: number;
  state?: CharacterState;
}

function CharacterImpl({ bot, size = 40, state = "idle" }: Props) {
  const { c, dark } = useTheme();
  const look = bot.character ?? {};
  const family = familyOf(look);
  const shape = SHAPES[bot.shape] ?? SHAPES.pebble;
  const body = botColor(bot.color, look.customColor, c);
  const lum = luminance(body);
  const feat = bot.color === "ink" && !look.customColor ? c.inkFg : mix(body, lum < 0.06 ? "#ffffff" : "#111215", lum < 0.06 ? 0.25 : lum > 0.6 ? 0.12 : 0.22);
  const shade = mix(body, lum < 0.06 ? "#ffffff" : "#111215", 0.7);
  const accent = look.customColor ? "#ffd166" : ACCENT[bot.color] ?? ACCENT.slate;
  const allowed = useMotionAllowed();
  const motion = useBodyMotion(state, look, size, allowed);
  const closed = useBlink(state, look, size, allowed);
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const showFace = size >= 18;
  const eyes = look.eyes && EYE_DX[look.eyes] ? look.eyes : "googly";
  const accessory = look.accessory ?? "none";
  const shared = { state, body, closed, uid, look, animate: allowed && size >= 32 };
  const bubble = state === "waiting" && size >= 28 ? <G x="88" y="4">
    <Path d="M-10 -9 H10 A5 5 0 0 1 15 -4 V5 A5 5 0 0 1 10 10 H-3 L-8 15 L-7 10 H-10 A5 5 0 0 1 -15 5 V-4 A5 5 0 0 1 -10 -9 Z" fill={c.surface} stroke={c.borderStrong} strokeWidth={1.4} />
    <SvgText x="0" y="6" textAnchor="middle" fontSize="15" fontWeight="800" fill={c.text}>?</SvgText>
  </G> : null;
  const origin = useStore((s) => s.origin);
  const uri = family === "companion" ? companionUri(origin, look.companion, size, PixelRatio.get()) : null;
  const mood = allowed && size >= 44 && typeof look.companion === "string" ? companionLoop(look.companion, companionMood(state)) : null;
  const animatedUri = uri && mood ? uri.replace("/companions/", "/companions/anim/").replace(/\.webp$/, "-" + mood + ".webp") : null;
  const [failedAnimation, setFailedAnimation] = useState<string | null>(null);
  const imageUri = animatedUri && failedAnimation !== animatedUri ? animatedUri : uri;
  return (
    <View style={{ width: size, height: size }} accessible={false} importantForAccessibility="no-hide-descendants">
      <Animated.View style={[{ width: size, height: size }, motion]}>
        {family === "companion" ? (
          // « Compagnons »: the bot's plush companion, a picture its server serves (cached on the phone).
          <View style={{ width: size, height: size }}>
            {imageUri ? <Image source={{ uri: imageUri }} onError={() => { if (animatedUri && imageUri === animatedUri) setFailedAnimation(animatedUri); }} style={{ width: size, height: size, opacity: state === "sleeping" ? 0.72 : 1 }} contentFit="contain" cachePolicy="memory-disk" transition={0} /> : null}
            {bubble ? <Svg width={size} height={size} viewBox={VIEWBOX} style={{ position: "absolute", left: 0, top: 0 }}>{bubble}</Svg> : null}
          </View>
        ) : family === "dots" ? <DotsArt {...shared} size={size} overlay={bubble} surface={c.surface} dark={dark} backdrop={size >= 20} /> : family === "muse" ? <MuseArt {...shared} size={size} overlay={bubble} /> : (
        <Svg width={size} height={size} viewBox={VIEWBOX} color={body}>
          <>
            <Defs>
              <RadialGradient id={`${uid}h`} cx="34" cy="24" r="46" gradientUnits="userSpaceOnUse">
                <Stop offset="0" stopColor="#fff" stopOpacity={0.42} /><Stop offset="0.45" stopColor="#fff" stopOpacity={0.1} /><Stop offset="1" stopColor="#fff" stopOpacity={0} />
              </RadialGradient>
              <RadialGradient id={`${uid}d`} cx="44" cy="40" r="62" gradientUnits="userSpaceOnUse">
                <Stop offset="0.55" stopColor="#000" stopOpacity={0} /><Stop offset="1" stopColor="#000" stopOpacity={0.3} />
              </RadialGradient>
              <Mask id={`${uid}m`} maskUnits="userSpaceOnUse" x="-5" y="-5" width="110" height="110">
                <G fill="#fff" stroke="#fff" strokeWidth={shape.sw} strokeLinejoin="round">{shape.art}</G>
              </Mask>
            </Defs>
            {size >= 32 && <Ellipse cx="50" cy="96" rx="33" ry="3.6" fill="#000" opacity={0.16} />}
            <AccessoryArt kind={accessory} shape={shape} front={false} accent={accent} shade={shade} />
            {look.customColor && (lum < 0.06 || lum > 0.75) ? <G fill="none" stroke={lum < 0.06 ? "rgba(255,255,255,0.22)" : "rgba(0,0,0,0.14)"} strokeWidth={shape.sw + 2.4} strokeLinejoin="round">{shape.art}</G> : null}
            <G fill={body} stroke={body} strokeWidth={shape.sw} strokeLinejoin="round">{shape.art}</G>
            <G mask={`url(#${uid}m)`}>
              <Rect x="-5" y="-5" width="110" height="110" fill={`url(#${uid}d)`} />
              <Rect x="-5" y="-5" width="110" height="110" fill={`url(#${uid}h)`} />
            </G>
            {showFace && <G x={shape.fx} y={shape.fy} scale={shape.s}>
              {look.cheeks && <G fill="#ff8fa8" opacity={0.55}><Ellipse cx={-(EYE_DX[eyes] + 8)} cy="9.5" rx="5" ry="3.1" /><Ellipse cx={EYE_DX[eyes] + 8} cy="9.5" rx="5" ry="3.1" /></G>}
              {state === "waiting" && <G fill="none" stroke={feat} strokeWidth={2.3} strokeLinecap="round"><Path d={`M${-EYE_DX[eyes] - 6} -13.5 Q${-EYE_DX[eyes]} -19 ${-EYE_DX[eyes] + 5} -15`} /><Path d={`M${EYE_DX[eyes] - 5} -13 Q${EYE_DX[eyes]} -14 ${EYE_DX[eyes] + 6} -12.5`} /></G>}
              <Eyes style={eyes} state={state} feat={feat} closed={closed} />
              {look.mouth !== false && <G y={eyes === "googly" ? 2.6 : 0}><Mouth state={state} feat={feat} /></G>}
            </G>}
            {showFace && <AccessoryArt kind={accessory} shape={shape} front accent={accent} shade={shade} />}
          </>
          {bubble}
        </Svg>)}
      </Animated.View>
    </View>
  );
}
export const Character = memo(CharacterImpl);

/** The brand mark: a bleu nuit → turquoise rounded square with the white "S" (web/public/icon.svg). */
export function Logo({ size = 56 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 512 512" accessibilityLabel="Sklubot">
      <Defs><LinearGradient id="sk-logo-g" x1="0.08" y1="0" x2="0.92" y2="1"><Stop offset="0" stopColor="#1b2f5c" /><Stop offset="1" stopColor="#1cafa8" /></LinearGradient></Defs>
      <Rect x="24" y="24" width="464" height="464" rx="132" fill="url(#sk-logo-g)" />
      <Path fill="none" stroke="#fff" strokeWidth={46} strokeLinecap="round" strokeLinejoin="round" d="M330 186c-14-30-40-46-76-46-46 0-78 24-78 58 0 36 30 48 80 58 52 10 84 24 84 62 0 36-34 62-84 62-40 0-70-18-84-50" />
    </Svg>
  );
}

export type { Colors };
