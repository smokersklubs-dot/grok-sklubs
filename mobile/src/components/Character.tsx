/** The existing bot identity on mobile: same silhouettes, families and accessory anchors as the web. */
import { memo, useState } from "react";
import { companionFor } from "../../../server/src/companions";
import { companionLoop, companionMood } from "../../../server/src/clientshared/companionAnimation";
import { Animated, PixelRatio, View } from "react-native";
import { Image } from "expo-image";
import { useStore } from "../state/store";
import Svg, { G, Path, Text as SvgText } from "react-native-svg";
import type { Bot } from "../api/types";
import { useTheme, type Colors } from "../theme";
import { VIEWBOX } from "./character/abstract";
import { companionUri, type CharacterState } from "./character/model";
import { useMotionAllowed } from "./character/motionPreferences";
import { useBodyMotion } from "./character/useCharacterMotion";

export { stateOf } from "./character/model";
export { useCharacterState } from "./character/useCharacterState";
export type { CharacterState };

interface Props {
  bot: Pick<Bot, "shape" | "color" | "name"> & { character?: Partial<Bot["character"]> | null };
  size?: number;
  state?: CharacterState;
}

function CharacterImpl({ bot, size = 40, state = "idle" }: Props) {
  const { c } = useTheme();
  const id = companionFor(bot);
  // Only the official collection is rendered, including historical bot records.
  const look = { ...bot.character, type: "companion" as const, companion: id };
  const allowed = useMotionAllowed();
  const motion = useBodyMotion(state, look, size, allowed);
  const bubble = state === "waiting" && size >= 28 ? <G x="88" y="4">
    <Path d="M-10 -9 H10 A5 5 0 0 1 15 -4 V5 A5 5 0 0 1 10 10 H-3 L-8 15 L-7 10 H-10 A5 5 0 0 1 -15 5 V-4 A5 5 0 0 1 -10 -9 Z" fill={c.surface} stroke={c.borderStrong} strokeWidth={1.4} />
    <SvgText x="0" y="6" textAnchor="middle" fontSize="15" fontWeight="800" fill={c.text}>?</SvgText>
  </G> : null;
  const origin = useStore((s) => s.origin);
  const uri = companionUri(origin, id, size, PixelRatio.get());
  const mood = allowed && size >= 44 ? companionLoop(id, companionMood(state)) : null;
  const animatedUri = uri && mood ? uri.replace("/companions/", "/companions/anim/").replace(/\.webp$/, "-" + mood + ".webp") : null;
  const [failedAnimation, setFailedAnimation] = useState<string | null>(null);
  const imageUri = animatedUri && failedAnimation !== animatedUri ? animatedUri : uri;
  return (
    <View style={{ width: size, height: size }} accessible={false} importantForAccessibility="no-hide-descendants">
      <Animated.View style={[{ width: size, height: size }, motion]}>
        <View style={{ width: size, height: size }}>
          {imageUri ? <Image source={{ uri: imageUri }} onError={() => { if (animatedUri && imageUri === animatedUri) setFailedAnimation(animatedUri); }} style={{ width: size, height: size, opacity: state === "sleeping" ? 0.72 : 1 }} contentFit="contain" cachePolicy="memory-disk" transition={0} /> : null}
          {bubble ? <Svg width={size} height={size} viewBox={VIEWBOX} style={{ position: "absolute", left: 0, top: 0 }}>{bubble}</Svg> : null}
        </View>
      </Animated.View>
    </View>
  );
}
export const Character = memo(CharacterImpl);

/** Decorative mascot; the screen supplies its own accessible wordmark. */
export function Logo({ size = 56 }: { size?: number }) {
  return <Image source={require("../../assets/icon.png")} accessible={false}
    style={{ width: size, height: size, borderRadius: size * 0.24 }} contentFit="cover" />;
}

export type { Colors };
