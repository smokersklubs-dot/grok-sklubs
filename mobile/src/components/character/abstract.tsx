import { useEffect, useRef } from "react";
import { Animated, Easing } from "react-native";
import { Circle, Defs, Ellipse, G, Path, RadialGradient, Rect, Stop } from "react-native-svg";
import { DOT_MOUTH, intensityOf, luminance, mix, type CharacterState, type Look } from "./model";
import { useMuseContour } from "./useCharacterMotion";

const AnimatedPath = Animated.createAnimatedComponent(Path);
const AnimatedCircle = Animated.createAnimatedComponent(Circle);
interface Props { state: CharacterState; body: string; closed: boolean; uid: string; look: Look; animate: boolean }

export function DotsArt({ state, body, closed, look, animate, surface, dark, backdrop }: Props & { surface: string; dark: boolean; backdrop: boolean }) {
  const phase = useRef(new Animated.Value(0)).current;
  const enabled = animate && ["thinking", "working", "speaking", "listening"].includes(state);
  const duration = state === "thinking" ? 1600 : state === "listening" ? 2200 : state === "speaking" ? 420 : 600;
  useEffect(() => {
    phase.setValue(0);
    if (!enabled) return;
    const loop = Animated.loop(Animated.timing(phase, { toValue: 1, duration, easing: Easing.linear, useNativeDriver: false, isInteraction: false }));
    loop.start();
    return () => { loop.stop(); phase.setValue(0); };
  }, [enabled, duration, phase]);
  const lum = luminance(body);
  const dot = dark ? lum < 0.08 ? mix(body, "#ffffff", 0.45) : lum > 0.5 ? body : mix(body, "#ffffff", 0.72) : lum > 0.5 ? mix(body, "#111215", 0.55) : body;
  const amp = intensityOf(look);
  return <G>
    {backdrop && <Circle cx="50" cy="50" r="46" fill={mix(body, surface, 0.14)} stroke={body} strokeOpacity={0.22} strokeWidth={1} />}
    {[36, 64].map((x) => <Ellipse key={x} cx={x} cy="44" rx="6" ry={closed ? 1.2 : 6.8} fill={dot} />)}
    {DOT_MOUTH[state].map(([x, y, scale], i) => {
      if (!scale) return null;
      const orbit = state === "thinking";
      const positions = [0, 0.25, 0.5, 0.75, 1];
      const cx = orbit ? phase.interpolate({ inputRange: positions, outputRange: positions.map((p) => 50 + Math.cos(p * Math.PI * 2 + i * Math.PI * 2 / 3) * 8 * amp) }) : 50 + x;
      const cy = phase.interpolate({ inputRange: positions, outputRange: positions.map((p) => 67 + y + (orbit ? Math.sin(p * Math.PI * 2 + i * Math.PI * 2 / 3) * 4 * amp : enabled ? Math.sin(p * Math.PI * 2 + i * 0.8) * (state === "speaking" ? 6 : 2.5) * amp : 0)) });
      return <AnimatedCircle key={i} cx={cx} cy={cy} r={3.1 * scale} fill={dot} />;
    })}
  </G>;
}

export function MuseArt({ state, body, closed, uid, look, animate }: Props) {
  const d = useMuseContour(state, look, animate);
  const eye = luminance(body) > 0.6 ? "#2a2c31" : "#ffffff";
  const warm = state === "working" || state === "speaking" || state === "happy";
  const cool = state === "thinking" || state === "sleeping";
  return <G>
    <Defs>
      <RadialGradient id={`${uid}mg`} cx="42%" cy="36%" r="75%">
        <Stop offset="0" stopColor={mix(body, "#ffffff", 0.3)} />
        <Stop offset="0.55" stopColor={body} />
        <Stop offset="1" stopColor={mix(body, "#101114", 0.78)} />
      </RadialGradient>
      <RadialGradient id={`${uid}mh`} cx="50%" cy="50%" r="50%">
        <Stop offset="0.45" stopColor={body} stopOpacity={0.5} />
        <Stop offset="0.75" stopColor={body} stopOpacity={0.16} />
        <Stop offset="1" stopColor={body} stopOpacity={0} />
      </RadialGradient>
    </Defs>
    <Circle cx="50" cy="52" r={state === "listening" ? 53 : state === "sleeping" ? 42 : 49} fill={`url(#${uid}mh)`} />
    <AnimatedPath d={d} fill={`url(#${uid}mg)`} opacity={state === "sleeping" ? 0.72 : 1} />
    {warm || cool ? <AnimatedPath d={d} fill={warm ? "#ffc48a" : "#8fb4ff"} opacity={warm ? 0.16 : 0.22} /> : null}
    <Ellipse cx="41" cy="37" rx="11" ry="6" fill="#fff" opacity={0.22} transform="rotate(-24 41 37)" />
    {[42.5, 57.5].map((x) => <Rect key={x} x={x - 1.7} y={closed ? 50 : 46} width="3.4" height={closed ? 2 : state === "listening" ? 11.5 : 10} rx="1.7" fill={eye} opacity={0.92} />)}
  </G>;
}
