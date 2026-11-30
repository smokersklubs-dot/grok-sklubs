import { useEffect, useRef, type ReactNode } from "react";
import { Animated, type ViewStyle } from "react-native";
import Svg, { Circle, Defs, Ellipse, Path, RadialGradient, Rect, Stop } from "react-native-svg";
import { BLOBS, DOT_MOUTH, intensityOf, luminance, mix, type CharacterState, type Look } from "./model";
import { useMuseFlow, usePhase } from "./useCharacterMotion";

/** The character's drawing space (Character.tsx), so every layer lines up with the others. */
export const VIEWBOX = "-8 -14 116 116";
const FILL: ViewStyle = { position: "absolute", left: 0, top: 0, right: 0, bottom: 0 };
interface Props { state: CharacterState; body: string; closed: boolean; uid: string; look: Look; animate: boolean; size: number; overlay?: ReactNode }

/** One full-size SVG layer in the shared drawing space. */
function Sheet({ size, children }: { size: number; children: ReactNode }) {
  return <Svg width={size} height={size} viewBox={VIEWBOX} style={FILL}>{children}</Svg>;
}

const spring = (value: Animated.Value, toValue: number) => Animated.spring(value, { toValue, stiffness: 180, damping: 13, mass: 1, useNativeDriver: true, isInteraction: false });

/**
 * One mouth dot as a native view (a round View, the same colour as the SVG dot it replaces): its place in the
 * expression's arrangement springs when the expression changes, and the wave or orbit runs on the native driver.
 */
function MouthDot({ i, state, size, color, phase, amp, moving }: { i: number; state: CharacterState; size: number; color: string; phase: Animated.Value; amp: number; moving: boolean }) {
  const [x, y, scale] = DOT_MOUTH[state][i];
  const k = size / 116;
  const at = useRef({ x: new Animated.Value(x), y: new Animated.Value(y), s: new Animated.Value(scale) }).current;
  useEffect(() => {
    const all = Animated.parallel([spring(at.x, x), spring(at.y, y), spring(at.s, scale)]);
    all.start();
    return () => all.stop();
  }, [x, y, scale, at]);
  const orbit = state === "thinking";
  const steps = Array.from({ length: 13 }, (_, n) => n / 12);
  const lift = state === "speaking" ? 6 : 2.5;
  const wave = (p: number, axis: "x" | "y") => {
    if (!moving) return 0;
    const a = p * Math.PI * 2;
    if (orbit) return axis === "x" ? Math.cos(a + (i * Math.PI * 2) / 3) * 8 * amp : Math.sin(a + (i * Math.PI * 2) / 3) * 4 * amp;
    return axis === "y" ? Math.sin(a + i * 0.8) * lift * amp : 0;
  };
  const r = 3.1 * k;
  const dx = Animated.add(Animated.multiply(at.x, k), phase.interpolate({ inputRange: steps, outputRange: steps.map((p) => wave(p, "x") * k) }));
  const dy = Animated.add(Animated.multiply(at.y, k), phase.interpolate({ inputRange: steps, outputRange: steps.map((p) => wave(p, "y") * k) }));
  return <Animated.View style={{ position: "absolute", left: (50 + 8) * k - r, top: (67 + 14) * k - r, width: 2 * r, height: 2 * r, borderRadius: r, backgroundColor: color, transform: [{ translateX: dx }, { translateY: dy }, { scale: at.s }] }} />;
}

export function DotsArt({ state, body, closed, look, animate, surface, dark, backdrop, size, overlay }: Props & { surface: string; dark: boolean; backdrop: boolean }) {
  const moving = animate && ["thinking", "working", "speaking", "listening"].includes(state);
  const duration = state === "thinking" ? 1600 : state === "listening" ? 2200 : state === "speaking" ? 420 : 600;
  const phase = usePhase(moving ? duration : 0);
  const lum = luminance(body);
  const dot = dark ? lum < 0.08 ? mix(body, "#ffffff", 0.45) : lum > 0.5 ? body : mix(body, "#ffffff", 0.72) : lum > 0.5 ? mix(body, "#111215", 0.55) : body;
  const amp = intensityOf(look);
  return <>
    <Sheet size={size}>
      {backdrop && <Circle cx="50" cy="50" r="46" fill={mix(body, surface, 0.14)} stroke={body} strokeOpacity={0.22} strokeWidth={1} />}
      {[36, 64].map((x) => <Ellipse key={x} cx={x} cy="44" rx="6" ry={closed ? 1.2 : 6.8} fill={dot} />)}
      {overlay}
    </Sheet>
    {DOT_MOUTH.idle.map((_, i) => <MouthDot key={i} i={i} state={state} size={size} color={dot} phase={phase} amp={amp} moving={moving} />)}
  </>;
}

function MuseBlob({ d, id, body, state }: { d: string; id: string; body: string; state: CharacterState }) {
  const warm = state === "working" || state === "speaking" || state === "happy";
  const cool = state === "thinking" || state === "sleeping";
  return <>
    <Defs>
      <RadialGradient id={id} cx="42%" cy="36%" r="75%">
        <Stop offset="0" stopColor={mix(body, "#ffffff", 0.3)} />
        <Stop offset="0.55" stopColor={body} />
        <Stop offset="1" stopColor={mix(body, "#101114", 0.78)} />
      </RadialGradient>
    </Defs>
    <Path d={d} fill={`url(#${id})`} opacity={state === "sleeping" ? 0.72 : 1} />
    {warm || cool ? <Path d={d} fill={warm ? "#ffc48a" : "#8fb4ff"} opacity={warm ? 0.16 : 0.22} /> : null}
  </>;
}

/** Muse: its halo and first outline, the two other outlines cross-fading over it (native opacity), then light and eyes. */
export function MuseArt({ state, body, closed, uid, look, animate, size, overlay }: Props) {
  const [second, third] = useMuseFlow(state, look, animate);
  const eye = luminance(body) > 0.6 ? "#2a2c31" : "#ffffff";
  return <>
    <Sheet size={size}>
      <Defs>
        <RadialGradient id={`${uid}mh`} cx="50%" cy="50%" r="50%">
          <Stop offset="0.45" stopColor={body} stopOpacity={0.5} />
          <Stop offset="0.75" stopColor={body} stopOpacity={0.16} />
          <Stop offset="1" stopColor={body} stopOpacity={0} />
        </RadialGradient>
      </Defs>
      <Circle cx="50" cy="52" r={state === "listening" ? 53 : state === "sleeping" ? 42 : 49} fill={`url(#${uid}mh)`} />
      <MuseBlob d={BLOBS[0]} id={`${uid}mg0`} body={body} state={state} />
    </Sheet>
    {[second, third].map((opacity, i) => (
      <Animated.View key={i} style={[FILL, { opacity }]} pointerEvents="none">
        <Sheet size={size}><MuseBlob d={BLOBS[i + 1]} id={`${uid}mg${i + 1}`} body={body} state={state} /></Sheet>
      </Animated.View>
    ))}
    <Sheet size={size}>
      <Ellipse cx="41" cy="37" rx="11" ry="6" fill="#fff" opacity={0.22} transform="rotate(-24 41 37)" />
      {[42.5, 57.5].map((x) => <Rect key={x} x={x - 1.7} y={closed ? 50 : 46} width="3.4" height={closed ? 2 : state === "listening" ? 11.5 : 10} rx="1.7" fill={eye} opacity={0.92} />)}
      {overlay}
    </Sheet>
  </>;
}

