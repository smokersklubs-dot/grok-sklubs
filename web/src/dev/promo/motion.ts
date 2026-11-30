/**
 * Motion helpers of the promo film (PromoFilm.tsx): every value is a pure function of the film's time `t` (seconds),
 * so a frame rendered by scripts/promo/render.mjs is the same on every run. Dev only.
 */
import type { CSSProperties } from "react";

export const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
/** Linear progress of t between a and b, clamped to 0–1. */
export const lin = (t: number, a: number, b: number) => (b === a ? (t >= b ? 1 : 0) : clamp((t - a) / (b - a)));
export const mix = (a: number, b: number, p: number) => a + (b - a) * p;

export const easeOutCubic = (p: number) => 1 - (1 - p) ** 3;
export const easeOutExpo = (p: number) => (p >= 1 ? 1 : 1 - 2 ** (-10 * p));
export const easeInOutCubic = (p: number) => (p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2);
export const easeInOutSine = (p: number) => -(Math.cos(Math.PI * p) - 1) / 2;
/** A soft overshoot (back-out), for things that land. */
export const easeOutBack = (p: number) => { const c1 = 1.4, c3 = c1 + 1; return 1 + c3 * (p - 1) ** 3 + c1 * (p - 1) ** 2; };

/** Eased progress between a and b. */
export const ease = (t: number, a: number, b: number, fn = easeOutCubic) => fn(lin(t, a, b));

/** In at `start` over `dur`, out at `end` over `out` (opacity 0→1→0). */
export function life(t: number, start: number, end: number, dur = 0.5, out = 0.4): number {
  return Math.min(ease(t, start, start + dur), 1 - ease(t, end - out, end, easeInOutCubic));
}

/** A word or line that rises out of a blur, then leaves upwards. */
export function rise(t: number, start: number, end = Infinity, dist = 40, dur = 0.7): CSSProperties {
  const pin = ease(t, start, start + dur, easeOutExpo);
  const pout = end === Infinity ? 0 : ease(t, end - 0.1, end + 0.4, easeInOutCubic);
  const o = pin * (1 - pout);
  return {
    opacity: o,
    transform: `translate3d(0, ${((1 - pin) * dist - pout * dist * 0.6).toFixed(2)}px, 0)`,
    filter: o < 0.999 ? `blur(${((1 - pin) * 14 + pout * 10).toFixed(2)}px)` : undefined,
  };
}

/** A scene's envelope: fades and scales in and out around [a, b]. */
export function sceneStyle(t: number, a: number, b: number, fade = 0.5): CSSProperties {
  // A crossfade centred on each boundary: the next scene comes in while this one leaves (no empty frame between).
  const pin = ease(t, a - fade * 0.7, a + fade * 0.5, easeOutCubic);
  const pout = ease(t, b - fade * 0.5, b + fade * 0.7, easeInOutCubic);
  return { opacity: Math.min(pin, 1 - pout), transform: `scale(${(mix(1.04, 1, pin) * mix(1, 0.97, pout)).toFixed(4)})` };
}

/** A deterministic wobble (no randomness): a sum of two sines. */
export const wave = (t: number, f = 1, phase = 0) => 0.6 * Math.sin(2 * Math.PI * f * t + phase) + 0.4 * Math.sin(2 * Math.PI * f * 1.73 * t + phase * 1.9);

/** Number shown while counting up from 0 to n between a and b. */
export const countUp = (t: number, a: number, b: number, n: number) => Math.round(n * ease(t, a, b, easeOutCubic));
