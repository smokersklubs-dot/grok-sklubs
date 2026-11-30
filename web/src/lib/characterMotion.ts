/**
 * Motion helpers of the bots' characters (components/Character.tsx), free of the DOM so they can be tested alone:
 * spring curves written as CSS `linear()` easings, the attack/release envelope of the speaking level, natural blink
 * timing, the hand-over keyframes between two expressions and one shared frame loop for every speaking character.
 * `linear()`: https://developer.mozilla.org/en-US/docs/Web/CSS/easing-function/linear (Chromium 113, Safari 17.2, Firefox 112).
 */
import type { CharacterState } from "./characterState";

export interface Spring { stiffness: number; damping: number; mass?: number }

/** A damped spring from 0 to 1 (at rest at the start), sampled into a CSS easing, and the time it takes to settle. */
export function springEasing({ stiffness, damping, mass = 1 }: Spring): { easing: string; duration: number } {
  const dt = 1 / 1000;
  let x = 0, v = 0, t = 0, settled = 0;
  const xs: number[] = [0];
  // Semi-implicit Euler at 1 ms: stable for these stiffnesses, and exact enough for a 60 Hz curve.
  while (t < 3) {
    const a = (-stiffness * (x - 1) - damping * v) / mass;
    v += a * dt;
    x += v * dt;
    t += dt;
    xs.push(x);
    settled = Math.abs(x - 1) < 0.002 && Math.abs(v) < 0.02 ? settled + 1 : 0;
    if (settled > 40) break;
  }
  const duration = Math.round(t * 1000);
  const n = Math.max(16, Math.min(48, Math.round(duration / 22)));
  const out: string[] = [];
  for (let i = 0; i <= n; i++) {
    const value = i === n ? 1 : xs[Math.round((i / n) * (xs.length - 1))];
    out.push(i === 0 ? "0" : String(+value.toFixed(4)));
  }
  return { easing: `linear(${out.join(", ")})`, duration };
}

/** The springs the characters use: poses settle softly, accents spring back, saccades are quick and nearly critical. */
export const SPRING = {
  /** Body pose between expressions: a soft settle with a small follow-through. */
  pose: springEasing({ stiffness: 120, damping: 13 }),
  /** Hand-over and accessories: livelier, a visible little overshoot. */
  bouncy: springEasing({ stiffness: 260, damping: 15 }),
  /** Head following the eyes: slower than them, no wobble. */
  head: springEasing({ stiffness: 90, damping: 17 }),
  /** Eyes darting (saccade): fast, almost critical. */
  saccade: springEasing({ stiffness: 900, damping: 52 }),
} as const;

/**
 * One step of an attack/release follower: opens fast on sound, closes more gently, independent of the frame rate.
 * Exactly 0 once nearly silent, so a real silence really closes the mouth.
 */
export function envelope(current: number, target: number, dtMs: number, attackMs: number, releaseMs: number): number {
  if (current === target) return current;
  const tau = target > current ? attackMs : releaseMs;
  const next = target + (current - target) * Math.exp(-Math.max(0, dtMs) / tau);
  return target === 0 && next < 0.004 ? 0 : next;
}

export interface BlinkPlan {
  /** Wait before this blink (ms). */
  delay: number;
  /** Lid down and up again (ms). */
  duration: number;
  /** Fraction of the duration at which the lid is fully closed (closing is quicker than opening). */
  closeAt: number;
  /** A second blink right after. */
  double: boolean;
}

/** Human-like blinking: log-normal intervals (median ~3.4 s), sometimes twice in a row. */
export function blinkPlan(rand: () => number = Math.random): BlinkPlan {
  // Box–Muller for a normal sample, then exp → log-normal.
  const u = Math.max(1e-6, rand()), w = rand();
  const normal = Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * w);
  const delay = Math.min(9000, Math.max(1200, Math.exp(Math.log(3400) + 0.38 * normal)));
  return { delay: Math.round(delay), duration: Math.round(120 + rand() * 60), closeAt: 0.34 + rand() * 0.08, double: rand() < 0.15 };
}

const f = (n: number) => +n.toFixed(4);

/**
 * WAAPI keyframes of the hand-over layer when the expression changes: start exactly where the old motion was (its
 * transform, read before the change), go through a small anticipation pose fitting the new expression, then spring to
 * rest while the new expression's own motion starts underneath. `vu`: CSS pixels per viewBox unit.
 */
export function carryKeyframes(from: string, state: CharacterState, amp: number, vu: number): Keyframe[] {
  const a = amp;
  const pose: Partial<Record<CharacterState, [number, string]>> = {
    thinking: [0.35, `translateY(${f(-1.6 * a * vu)}px) scale(${f(1 - 0.02 * a)}, ${f(1 + 0.035 * a)})`],
    working: [0.3, `scale(${f(1 + 0.06 * a)}, ${f(1 - 0.07 * a)})`],
    speaking: [0.35, `scale(${f(1 - 0.02 * a)}, ${f(1 + 0.045 * a)})`],
    listening: [0.4, `scale(${f(1 + 0.02 * a)}, ${f(1 - 0.025 * a)})`],
    waiting: [0.35, `rotate(${f(-2.5 * a)}deg)`],
    happy: [0.3, `scale(${f(1 + 0.08 * a)}, ${f(1 - 0.09 * a)})`],
    euphoric: [0.28, `scale(${f(1 + 0.12 * a)}, ${f(1 - 0.14 * a)})`],
  };
  const p = pose[state];
  const start: Keyframe = { offset: 0, transform: from, easing: p ? "cubic-bezier(0.4, 0, 0.6, 1)" : SPRING.pose.easing };
  if (!p) return [start, { offset: 1, transform: "none" }];
  return [start, { offset: p[0], transform: p[1], easing: SPRING.bouncy.easing }, { offset: 1, transform: "none" }];
}

/** How long the hand-over lasts. */
export const CARRY_MS = 640;

type FrameListener = (time: number, dt: number) => void;
const frameListeners = new Set<FrameListener>();
let frame = 0;
let lastTime = 0;

function tick(time: number): void {
  const dt = lastTime ? Math.min(100, time - lastTime) : 16;
  lastTime = time;
  frame = 0;
  for (const fn of frameListeners) fn(time, dt);
  if (frameListeners.size) frame = requestAnimationFrame(tick);
}

/** Run `fn` every frame, all characters in one requestAnimationFrame loop; returns the function that stops it. */
export function onFrame(fn: FrameListener): () => void {
  frameListeners.add(fn);
  if (!frame) { lastTime = 0; frame = requestAnimationFrame(tick); }
  return () => {
    frameListeners.delete(fn);
    if (!frameListeners.size && frame) { cancelAnimationFrame(frame); frame = 0; }
  };
}
