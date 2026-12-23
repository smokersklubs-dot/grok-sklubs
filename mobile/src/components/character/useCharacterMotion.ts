import { useEffect, useRef, useState } from "react";
import { Animated, Easing } from "react-native";
import { playbackMotion } from "../../voice/playbackMotion";
import { companionSpeechEnergy, SPEECH_ATTACK_MS, SPEECH_RELEASE_MS, SPEECH_STALE_MS, SPEECH_BODY_X, SPEECH_BODY_Y } from "../../../../server/src/clientshared/companionSpeechMotion";
import { SWING_IN, SWING_OUT, blinkPlan, intensityOf, motionFor, type CharacterState, type Look } from "./model";

/** A phase going 0→1 forever on the native driver, `period` ms a turn; a new period continues from where it was. */
export function usePhase(period: number) {
  const phase = useRef(new Animated.Value(0)).current;
  // The value as the JS side last saw it. The resume path must not depend on stopAnimation's callback:
  // for a native-driven value that callback goes through NativeAnimatedAPI.getValue — asynchronous on
  // device and never invoked by the Jest native mock, which left the loop stopped after backgrounding.
  const current = useRef(0);
  useEffect(() => {
    const id = phase.addListener(({ value }) => { current.current = value; });
    return () => phase.removeListener(id);
  }, [phase]);
  useEffect(() => {
    if (!period) { phase.stopAnimation(); return; }
    let loop: Animated.CompositeAnimation | null = null;
    phase.stopAnimation();
    const from = Number.isFinite(current.current) ? current.current % 1 : 0;
    const turn = () => Animated.timing(phase, { toValue: 1, duration: period, easing: Easing.linear, useNativeDriver: true, isInteraction: false });
    phase.setValue(from);
    // Finish the current turn at the new pace, then loop: no jump when the expression changes.
    loop = from < 0.001 ? Animated.loop(turn()) : Animated.sequence([Animated.timing(phase, { toValue: 1, duration: Math.max(1, (1 - from) * period), easing: Easing.linear, useNativeDriver: true, isInteraction: false }), Animated.loop(turn())]);
    loop.start();
    return () => { loop?.stop(); };
  }, [period, phase]);
  return phase;
}

const spring = (value: Animated.Value, toValue: number) => Animated.spring(value, { toValue, stiffness: 140, damping: 14, mass: 1, useNativeDriver: true, isInteraction: false });

/**
 * The body's motion, all on the native driver: a smooth swing (sine) whose amplitudes — rise, tilt, stretch — spring
 * to the new expression's (follow-through) instead of snapping, plus a little squash of anticipation at each change.
 */
/** Follow native rendered output on the native animation driver, not via a React render per sample.
 * Missing samples release the body; switching state, bot or motion preferences cancels immediately.
 */
function useVoicePose(botId: string | undefined, enabled: boolean) {
  const energy = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!enabled || !botId) { energy.setValue(0); return; }
    let timer: ReturnType<typeof setTimeout> | undefined;
    let animation: Animated.CompositeAnimation | undefined;
    let target = 0;
    const move = (next: number) => {
      if (next === target) return;
      const duration = next > target ? SPEECH_ATTACK_MS : SPEECH_RELEASE_MS;
      target = next;
      animation?.stop();
      animation = Animated.timing(energy, { toValue: next, duration, easing: Easing.out(Easing.quad), useNativeDriver: true, isInteraction: false });
      animation.start();
    };
    const off = playbackMotion.subscribe(botId, (level) => {
      clearTimeout(timer);
      move(companionSpeechEnergy(level));
      if (level > 0) timer = setTimeout(() => move(0), SPEECH_STALE_MS);
    }, SPEECH_STALE_MS);
    return () => { off(); clearTimeout(timer); animation?.stop(); energy.setValue(0); };
  }, [botId, enabled, energy]);
  return energy;
}

export function useBodyMotion(state: CharacterState, look: Look, size: number, allowed: boolean, botId?: string) {
  const { duration, y, angle, stretch } = motionFor(state, look, size, allowed);
  const phase = usePhase(duration * 2);
  const amp = useRef({ y: new Animated.Value(y), angle: new Animated.Value(angle), stretch: new Animated.Value(stretch), accent: new Animated.Value(0) }).current;
  const previous = useRef(state);
  const first = useRef(true);
  const conversational = state === "speaking" || state === "listening";
  const voice = useVoicePose(botId, allowed && size >= 32 && conversational);
  const voiceIntensity = intensityOf(look);
  useEffect(() => {
    if (!allowed) { amp.y.setValue(y); amp.angle.setValue(angle); amp.stretch.setValue(stretch); return; }
    const all = Animated.parallel([spring(amp.y, y), spring(amp.angle, angle), spring(amp.stretch, stretch)]);
    all.start();
    return () => all.stop();
  }, [y, angle, stretch, allowed, amp]);
  useEffect(() => {
    const before = previous.current;
    previous.current = state;
    if (first.current) { first.current = false; return; }
    if (!allowed || size < 32 || (conversational && (before === "speaking" || before === "listening"))) {
      amp.accent.setValue(0); return;
    }
    amp.accent.setValue(1);
    const settle = spring(amp.accent, 0);
    settle.start();
    return () => settle.stop();
  }, [state, allowed, size, amp, conversational]);
  const swing = phase.interpolate({ inputRange: SWING_IN, outputRange: SWING_OUT });
  const tilt = Animated.multiply(Animated.add(swing, -0.5), amp.angle).interpolate({ inputRange: [-1, 1], outputRange: ["-1deg", "1deg"], extrapolate: "extend" });
  const squashX = Animated.multiply(amp.accent, 0.03);
  const squashY = Animated.multiply(amp.accent, -0.04);
  const speechX = Animated.multiply(voice, SPEECH_BODY_X * voiceIntensity);
  const speechY = Animated.multiply(voice, SPEECH_BODY_Y * voiceIntensity);
  return { transform: [
    { translateY: Animated.multiply(swing, amp.y) },
    { rotate: tilt },
    { scaleX: Animated.add(Animated.add(Animated.add(1, Animated.multiply(Animated.multiply(swing, amp.stretch), -0.6)), squashX), speechX) },
    { scaleY: Animated.add(Animated.add(Animated.add(1, Animated.multiply(swing, amp.stretch)), squashY), speechY) },
  ] };
}

/** Blinks on irregular, human-like intervals (model.ts `blinkPlan`), sometimes twice. */
export function useBlink(state: CharacterState, look: Look, size: number, allowed: boolean): boolean {
  const [closed, setClosed] = useState(false);
  const enabled = allowed && size >= 32 && look.blink !== false && state !== "sleeping" && state !== "happy" && state !== "euphoric";
  useEffect(() => {
    setClosed(false);
    if (!enabled) return;
    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      const plan = blinkPlan();
      timer = setTimeout(() => {
        setClosed(true);
        timer = setTimeout(() => {
          setClosed(false);
          if (!plan.double) return schedule();
          timer = setTimeout(() => { setClosed(true); timer = setTimeout(() => { setClosed(false); schedule(); }, plan.duration); }, 90);
        }, plan.duration);
      }, plan.delay);
    };
    schedule();
    return () => clearTimeout(timer);
  }, [enabled]);
  return state === "sleeping" || state === "happy" || (enabled && closed);
}

/** Muse's light flowing between its three outlines: two native opacity cross-fades over the first outline. */
export function useMuseFlow(state: CharacterState, look: Look, animate: boolean) {
  const duration = state === "working" ? 3000 : state === "speaking" ? 2200 : state === "thinking" ? 4000 : state === "sleeping" ? 16000 : 9000;
  const phase = usePhase(animate && intensityOf(look) > 0 ? duration : 0);
  return [
    phase.interpolate({ inputRange: [0, 0.33, 0.66, 1], outputRange: [0, 1, 0, 0] }),
    phase.interpolate({ inputRange: [0, 0.33, 0.66, 1], outputRange: [0, 0, 1, 0] }),
  ];
}


