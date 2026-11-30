import { useEffect, useRef, useState } from "react";
import { Animated, Easing } from "react-native";
import { BLOBS, intensityOf, motionFor, type CharacterState, type Look } from "./model";

export function useBodyMotion(state: CharacterState, look: Look, size: number, allowed: boolean) {
  const value = useRef(new Animated.Value(0)).current;
  const { duration, y, angle, stretch } = motionFor(state, look, size, allowed);
  useEffect(() => {
    value.setValue(0);
    if (!duration) return;
    const step = (toValue: number) => Animated.timing(value, { toValue, duration, easing: Easing.inOut(Easing.quad), useNativeDriver: true, isInteraction: false });
    const loop = Animated.loop(Animated.sequence([step(1), step(0)]));
    loop.start();
    return () => { loop.stop(); value.setValue(0); };
  }, [duration, value]);
  return { transform: [
    { translateY: value.interpolate({ inputRange: [0, 1], outputRange: [0, y] }) },
    { rotate: value.interpolate({ inputRange: [0, 1], outputRange: [`${-angle / 2}deg`, `${angle / 2}deg`] }) },
    { scaleX: value.interpolate({ inputRange: [0, 1], outputRange: [1, 1 - stretch * 0.6] }) },
    { scaleY: value.interpolate({ inputRange: [0, 1], outputRange: [1, 1 + stretch] }) },
  ] };
}

export function useBlink(state: CharacterState, look: Look, size: number, allowed: boolean): boolean {
  const [closed, setClosed] = useState(false);
  const enabled = allowed && size >= 32 && look.blink !== false && state !== "sleeping" && state !== "happy" && state !== "euphoric";
  useEffect(() => {
    setClosed(false);
    if (!enabled) return;
    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      timer = setTimeout(() => {
        setClosed(true);
        timer = setTimeout(() => { setClosed(false); schedule(); }, 120);
      }, 2500 + Math.random() * 3500);
    };
    schedule();
    return () => clearTimeout(timer);
  }, [enabled]);
  return state === "sleeping" || state === "happy" || (enabled && closed);
}

export function useMuseContour(state: CharacterState, look: Look, animate: boolean) {
  const value = useRef(new Animated.Value(0)).current;
  const duration = state === "working" ? 3000 : state === "speaking" ? 2200 : state === "thinking" ? 4000 : state === "sleeping" ? 16000 : 9000;
  const enabled = animate && intensityOf(look) > 0;
  useEffect(() => {
    value.setValue(0);
    if (!enabled) return;
    // SVG contour strings use the JS driver; only the Path prop is updated, not the React tree.
    const loop = Animated.loop(Animated.timing(value, { toValue: 3, duration, easing: Easing.linear, useNativeDriver: false, isInteraction: false }));
    loop.start();
    return () => { loop.stop(); value.setValue(0); };
  }, [enabled, duration, value]);
  return value.interpolate({ inputRange: [0, 1, 2, 3], outputRange: [...BLOBS, BLOBS[0]] });
}
