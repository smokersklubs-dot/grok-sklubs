/**
 * Runs a character's CSS animations as Web Animations — same keyframes, same timing, read from character.css.
 *
 * Why: any `animationiteration` listener in the document (React DOM registers one on its root, for onAnimationIteration)
 * makes Chromium tick every CSS animation on the main thread, every frame, to fire those events — style recalculation
 * included, even for transform-only animations of HTML layers (measured: one character's working loop ≈ 20 % of the
 * main thread with the listener, 0.2 % without). Web Animations fire no such event and stay on the compositor.
 *
 * How: when the character's look or expression changes, the CSS animations are let through for one style pass
 * (attribute `data-driven` removed), their computed keyframes and timing read, then switched off again and replayed
 * with `element.animate`. CSS stays the one place where the motion is written; reduced motion (the media query turns
 * them off) and off-screen pauses (lib/onScreen.ts) apply to the replayed animations too.
 */
import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { isAway, onScreenChange } from "../../lib/onScreen";

const DRIVEN = "data-driven";
const runs = new WeakMap<HTMLElement, Animation[]>();

function stop(root: HTMLElement): void {
  for (const a of runs.get(root) ?? []) a.cancel();
  runs.delete(root);
}

type Plan = { target: HTMLElement; pseudo: string | null; keyframes: Keyframe[]; timing: KeyframeAnimationOptions };
/** What was read, per signature, with each target as its index among the character's layers (or -1: the root). */
type Stored = { at: number; pseudo: string | null; keyframes: Keyframe[]; timing: KeyframeAnimationOptions }[];
const cache = new Map<string, Stored>();
const keys = new WeakMap<HTMLElement, string>();
const layers = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>(".chr-l")];

function plan(a: CSSAnimation): Plan {
  const effect = a.effect as KeyframeEffect;
  const t = effect.getTiming();
  return {
    target: effect.target as HTMLElement,
    pseudo: effect.pseudoElement,
    keyframes: effect.getKeyframes().map(({ computedOffset: _, ...k }) => k as Keyframe),
    timing: { duration: t.duration, delay: t.delay, endDelay: t.endDelay, iterations: t.iterations ?? Infinity, direction: t.direction, fill: t.fill, easing: t.easing, iterationStart: t.iterationStart },
  };
}

/**
 * Replays the CSS animations of every root in `roots` as Web Animations, all in one style pass (a page where twelve
 * characters change expression together pays for one, not twelve).
 */
export function drive(roots: HTMLElement[]): void {
  const byRoot = new Map<HTMLElement, Plan[]>();
  const unread: HTMLElement[] = [];
  for (const root of roots) {
    stop(root);
    // Seen before with the same signature (classes, size, motion variables): the same layers, the same motion.
    const known = cache.get(keys.get(root) ?? "");
    if (known) {
      const all = layers(root);
      byRoot.set(root, known.map(({ at, ...p }) => ({ ...p, target: at < 0 ? root : all[at] })).filter((p) => p.target));
    } else {
      unread.push(root);
      byRoot.set(root, []);
      root.removeAttribute(DRIVEN);
    }
  }
  if (unread.length) {
    for (const a of document.getAnimations()) {
      if (typeof CSSAnimation === "undefined" || !(a instanceof CSSAnimation)) continue;
      const target = (a.effect as KeyframeEffect | null)?.target;
      const root = target?.closest<HTMLElement>(".chr");
      const list = root && unread.includes(root) ? byRoot.get(root) : undefined;
      if (list) list.push(plan(a));
    }
    for (const root of unread) {
      root.setAttribute(DRIVEN, "");
      const key = keys.get(root);
      if (!key) continue;
      const all = layers(root);
      if (cache.size > 160) cache.delete(cache.keys().next().value!);
      cache.set(key, byRoot.get(root)!.map(({ target, ...p }) => ({ ...p, at: target === root ? -1 : all.indexOf(target) })));
    }
  }
  for (const [root, plans] of byRoot) {
    const away = isAway(root);
    runs.set(root, plans.map(({ target, pseudo, keyframes, timing }) => {
      const anim = target.animate(keyframes, { ...timing, pseudoElement: pseudo ?? undefined });
      if (away) anim.pause();
      return anim;
    }));
  }
}

// The characters changed in this commit, replayed together once React has finished it (a microtask: before paint).
const queued = new Set<HTMLElement>();
const after: (() => void)[] = [];
function flush(): void {
  const roots = [...queued].filter((r) => r.isConnected);
  queued.clear();
  if (roots.length) drive(roots);
  for (const fn of after.splice(0)) fn();
}
function schedule(): void {
  if (queued.size === 1 && !after.length) queueMicrotask(flush);
}

/** Run `fn` once this commit's characters have their new motion (the hand-over reads it). */
export function afterDrive(fn: () => void): void {
  after.push(fn);
  if (after.length === 1 && !queued.size) queueMicrotask(flush);
}

/**
 * Keeps `root`'s motion running as Web Animations: replayed whenever `signature` (its classes and motion variables)
 * changes, paused off screen, gone once unmounted. Runs before the hand-over (life.ts), which reads the new motion.
 */
export function useDrive(root: RefObject<HTMLElement | null>, signature: string): void {
  const last = useRef("");
  useLayoutEffect(() => {
    const el = root.current;
    if (!el || typeof el.getAnimations !== "function" || last.current === signature) return;
    last.current = signature;
    keys.set(el, signature);
    queued.add(el);
    schedule();
  });
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const off = onScreenChange(el, (away) => { for (const a of runs.get(el) ?? []) if (away) { if (a.playState === "running") a.pause(); } else if (a.playState === "paused") a.play(); });
    return () => { off(); stop(el); last.current = ""; };
  }, [root]);
}
