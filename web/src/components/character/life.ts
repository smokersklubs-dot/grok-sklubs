/**
 * What makes a character alive between two renders, without per-frame React updates or touching an SVG:
 * blinks (natural, irregular timing), glances where the eyes lead and the head follows, eyes following the pointer,
 * jiggles and eye squeezes, the speaking mouth following the played level (attack/release, one shared frame loop) and
 * the hand-over between two expressions. Web Animations and transforms written on HTML layers only (see Layer.tsx).
 * Everything stops while the system asks for less motion, while the page is hidden, and skips its turn off screen.
 */
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import type { CharacterState } from "../../lib/characterState";
import { CARRY_MS, SPRING, blinkPlan, carryKeyframes, envelope, onFrame } from "../../lib/characterMotion";
import { followPointer, pointerMovedAt, reducedMotion } from "../../lib/pointer";
import { isAway } from "../../lib/onScreen";
import { afterDrive } from "./drive";
import { companionSpeechEnergy, SPEECH_BODY_X, SPEECH_BODY_Y } from "../../../../server/src/clientshared/companionSpeechMotion";
import { isClosedViseme, type Viseme } from "../../../../server/src/clientshared/companionVisemes";

type El = RefObject<HTMLSpanElement | null>;
const lids = (root: HTMLElement) => root.querySelectorAll<HTMLElement>(".chr-lid");
/** Stop the one-off animations of these layers at once (motion turned off, page hidden, unmounted). */
const settle = (els: Iterable<HTMLElement | null | undefined>) => { for (const el of els) for (const a of el?.getAnimations() ?? []) a.cancel(); };

/** One blink of every eye of `root`: the lid closes quickly and reopens more slowly. */
function blink(root: HTMLElement, duration: number, closeAt: number): void {
  for (const lid of lids(root)) {
    lid.animate([
      { transform: "none", easing: "cubic-bezier(0.5, 0, 0.9, 0.5)" },
      { transform: "scaleY(0.08)", offset: closeAt, easing: "cubic-bezier(0.2, 0.6, 0.35, 1)" },
      { transform: "none" },
    ], { duration });
  }
}

/** Blinking on irregular, human-like intervals, sometimes twice (lib/characterMotion.ts `blinkPlan`). */
export function useBlinks(root: El, enabled: boolean): void {
  useEffect(() => {
    const el = root.current;
    if (!enabled || !el) return;
    let timer = 0;
    const schedule = () => {
      const plan = blinkPlan();
      timer = window.setTimeout(() => {
        if (!isAway(el)) {
          blink(el, plan.duration, plan.closeAt);
          if (plan.double) { timer = window.setTimeout(() => { blink(el, plan.duration * 0.9, plan.closeAt); schedule(); }, plan.duration + 70); return; }
        }
        schedule();
      }, plan.delay);
    };
    schedule();
    return () => { window.clearTimeout(timer); settle(lids(el)); };
  }, [root, enabled]);
}

/** Where a face looks: the pupils' offset and the head's, a third as far (face units), and how big the pupils are. */
export interface Gaze { fu: number; dil: number }
const at = (x: number, y: number, fu: number, dil = 0) => `translate(${(x * fu).toFixed(2)}px, ${(y * fu).toFixed(2)}px)${dil ? ` scale(${dil})` : ""}`;
const looking = new WeakMap<HTMLElement, { x: number; y: number }>();

/**
 * Point the eyes at (x, y), or back to rest (null). Transforms written on the pupils' and the face's own layers — no
 * inherited variable, so nothing else is restyled. `glance`: the pupils dart there (a quick, nearly critical spring)
 * and the head follows later and slower; otherwise (pointer following, already smoothed) it is set directly.
 */
function look(face: HTMLElement, g: Gaze, x: number | null, y = 0, glance = false): void {
  // Following the pointer: a few writes a second, the compositor glides between them.
  const glide = !glance && x !== null;
  const from = looking.get(face) ?? { x: 0, y: 0 };
  const to = x === null ? { x: 0, y: 0 } : { x, y };
  looking.set(face, to);
  const pupils = face.querySelectorAll<HTMLElement>(".chr-pupil");
  for (const p of pupils) {
    p.style.transition = glide ? `transform 0.16s ${SPRING.saccade.easing}` : "none";
    if (x === null) { p.style.removeProperty("transform"); p.style.removeProperty("transition"); } else p.style.transform = at(to.x, to.y, g.fu, g.dil);
    if (glance) p.animate([{ transform: at(from.x, from.y, g.fu, g.dil) }, { transform: at(to.x, to.y, g.fu, g.dil) }], { duration: 130, easing: SPRING.saccade.easing });
  }
  face.style.transition = glide ? `transform ${SPRING.head.duration}ms ${SPRING.head.easing} 60ms` : "none";
  if (x === null) { face.style.removeProperty("transform"); face.style.removeProperty("transition"); } else face.style.transform = at(to.x * 0.32, to.y * 0.32, g.fu);
  if (glance) face.animate([{ transform: at(from.x * 0.32, from.y * 0.32, g.fu) }, { transform: at(to.x * 0.32, to.y * 0.32, g.fu) }], { duration: SPRING.head.duration, delay: 60, fill: "backwards", easing: SPRING.head.easing });
}

/** The jelly's springy, damped jiggle (was the CSS keyframes `chr-jiggle`): x scale, y scale, skew, at each offset. */
const JIGGLE: [number, number, number, number][] = [[0, 0, 0, 0], [0.12, 0.145, -0.16, -8.7], [0.27, -0.102, 0.131, 7.25], [0.43, 0.0653, -0.0725, -4.35], [0.6, -0.0362, 0.0435, 2.32], [0.78, 0.0145, -0.0174, -0.87], [1, 0, 0, 0]];

export interface LifeOptions {
  root: El;
  face: El;
  accent: El;
  glances: boolean;
  jiggles: boolean;
  canFollow: boolean;
  followed: RefObject<{ x: number; y: number } | null>;
  tx: number;
  ty: number;
  amp: number;
  gaze: Gaze;
}

/**
 * Signs of life: every 1.4–4 s a glance (the pupils dart, the head follows, sometimes with a blink), an eye squeeze or
 * a jelly jiggle. One timer per avatar large enough to see it.
 */
export function useGlances({ root, face, accent, glances, jiggles, canFollow, followed, tx, ty, amp, gaze }: LifeOptions, enabled: boolean): void {
  const { fu, dil } = gaze;
  useEffect(() => {
    const el = root.current;
    const f = face.current;
    if (!glances || !enabled || !el || !f) return;
    let timer = 0;
    let away = false;
    const back = () => {
      away = false;
      const spot = followed.current;
      look(f, { fu, dil }, canFollow && spot ? spot.x : null, spot?.y ?? 0, true);
    };
    const step = () => {
      let next = 1400 + Math.random() * 2600;
      if (!isAway(el)) {
        // The pointer leads while it moves; glances only when it rests (or the eyes don't follow it).
        const pointerBusy = canFollow && Date.now() - pointerMovedAt() < 2200;
        const r = Math.random();
        if (away) {
          back();
          next = 900 + Math.random() * 2400;
        } else if (r < 0.55 && !pointerBusy) {
          const a = Math.random() * Math.PI * 2;
          const k = 0.45 + Math.random() * 0.5;
          look(f, { fu, dil }, Math.cos(a) * k * tx, Math.sin(a) * k * ty * 0.8, true);
          // A wide glance often comes with a blink, as ours do.
          if (k > 0.75 && Math.random() < 0.4) blink(el, 130, 0.38);
          away = true;
          next = 350 + Math.random() * 1100;
        } else if (r < 0.78 && jiggles && accent.current) {
          accent.current.animate(JIGGLE.map(([offset, sx, sy, k]) => ({ offset, transform: `scale(${(1 + sx * amp).toFixed(4)}, ${(1 + sy * amp).toFixed(4)}) skewX(${(k * amp).toFixed(3)}deg)` })), { duration: 850, easing: "cubic-bezier(0.2, 0.6, 0.3, 1)" });
        } else if (r < 0.9) {
          for (const lid of lids(el)) lid.animate([{ transform: "none" }, { transform: "scale(1.12, 0.45)", offset: 0.27 }, { transform: "scale(1.12, 0.45)", offset: 0.73 }, { transform: "none" }], { duration: 260, easing: "ease-out" });
        }
      }
      timer = window.setTimeout(step, next);
    };
    timer = window.setTimeout(step, 600 + Math.random() * 2000);
    return () => {
      window.clearTimeout(timer);
      settle([accent.current, ...lids(el)]);
      if (away) back();
    };
  }, [root, face, accent, glances, jiggles, canFollow, followed, tx, ty, amp, fu, dil, enabled]);
}

/** Eyes follow the pointer (one shared listener for the whole app, lib/pointer.ts); the head turns a little after. */
export function useFollow(root: El, face: El, followed: RefObject<{ x: number; y: number } | null>, enabled: boolean, tx: number, ty: number, { fu, dil }: Gaze): void {
  useEffect(() => {
    const g = face.current;
    const el = root.current;
    if (!enabled || !g || !el) return;
    // Aim straight at the pointer, but write at most every 90 ms and only when it changes (the transitions glide).
    let nx = 0, ny = 0, lx = Number.NaN, ly = Number.NaN, last = 0, due = false;
    let r = el.getBoundingClientRect(), measured = performance.now();
    const stop = followPointer({
      read(x, y) {
        // Where the character is: measured again at most every 250 ms (a layout read every frame is not free).
        const now = performance.now();
        if (now - measured > 250) { r = el.getBoundingClientRect(); measured = now; }
        const dx = x - (r.left + r.width / 2);
        const dy = y - (r.top + r.height / 2);
        const d = Math.hypot(dx, dy) || 1;
        const k = Math.min(1, d / (r.width * 2 + 140));
        nx = (dx / d) * k * tx;
        ny = (dy / d) * k * ty;
        due = false;
        if (Math.abs(nx - lx) + Math.abs(ny - ly) < 0.12) return false;
        if (now - last < 90) return true; // look again next frame, until the interval has passed
        due = true;
        return false;
      },
      write() {
        if (!due) return;
        last = performance.now();
        lx = nx;
        ly = ny;
        followed.current = { x: nx, y: ny };
        look(g, { fu, dil }, nx, ny);
      },
    });
    return () => {
      stop();
      followed.current = null;
      look(g, { fu, dil }, null);
    };
  }, [root, face, followed, enabled, tx, ty, fu, dil]);
}

export type Family = "mascot" | "dots" | "muse";

// On the normalised playback meter, ignore background noise and bridge brief gaps between syllables.
const TALK_START = 0.04;
const TALK_HOLD = 0.02;
const TALK_RELEASE_MS = 100;
const safeLevel = (value: number) => Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;

/**
 * Speaking: the mouth (and a little the body) follow the level of the audio actually played, through an attack/release
 * follower in one shared frame loop. The plush's mouth is part of the artwork, so report only changes between
 * audible speech and rest to React. Keep the speaking state itself for the whole turn, including pauses.
 */
export function useSpeaking(o: { root: El; mouth: El; squash: El; family: Family; amp: number; vu: number; small: boolean; calm: boolean },
  speaking: boolean, live: (() => number) | undefined, level: number | undefined, visemeSource?: () => Viseme | null): boolean {
  const { root, mouth, squash, family, amp, vu, small, calm } = o;
  const [audible, setAudible] = useState(false);
  const fixed = safeLevel(level ?? 0.55);
  useEffect(() => {
    const m = mouth.current;
    const sq = squash.current;
    const el = root.current;
    if (!speaking || !el || calm) return;
    const waves = family === "dots" && m ? [...m.querySelectorAll<HTMLElement>(".dt-w")] : [];
    const last = new Map<HTMLElement, string>();
    const set = (node: HTMLElement | null | undefined, prop: "transform" | "opacity", value: string) => {
      if (!node || last.get(node) === value) return;
      last.set(node, value);
      node.style[prop] = value;
    };
    const apply = (v: number, b: number, time: number) => {
      if (family === "dots") {
        if (m) m.style.setProperty("--lv", v.toFixed(3));
        waves.forEach((w, i) => {
          if (time < 0) return;
          const lift = (1 + v * 7 * amp) * (0.5 - 0.5 * Math.cos((2 * Math.PI * (time + i * 80)) / 420));
          set(w, "transform", `translateY(${(-lift * vu).toFixed(2)}px)`);
        });
        if (!small) set(sq, "transform", `scale(${(1 + 0.03 * b * amp).toFixed(4)})`);
      } else if (family === "muse") {
        set(m, "opacity", (0.06 + 0.34 * v).toFixed(3));
        if (!small) set(sq, "transform", `scale(${(1 + 0.22 * b * amp).toFixed(4)})`);
      } else {
        set(m, "transform", `scale(${(0.85 + 0.25 * v).toFixed(3)}, ${(0.18 + 0.95 * v).toFixed(3)})`);
        if (!small) set(sq, "transform", `scale(${(1 + SPEECH_BODY_X * b * amp).toFixed(4)}, ${(1 + SPEECH_BODY_Y * b * amp).toFixed(4)})`);
      }
    };
    const clear = () => {
      // The body eases back instead of snapping when the voice stops.
      if (sq && sq.style.transform) {
        if (!small && !calm && !reducedMotion()) sq.animate([{ transform: sq.style.transform }, { transform: "none" }], { duration: SPRING.pose.duration, easing: SPRING.pose.easing });
        sq.style.transform = "";
      }
      if (m) {
        m.style.removeProperty("--lv");
        m.style.opacity = "";
        m.style.transform = "";
      }
      for (const w of waves) { w.style.transform = ""; w.style.animation = ""; }
    };
    if (!live) {
      apply(fixed, family === "mascot" ? companionSpeechEnergy(fixed) : fixed, -1);
      return clear;
    }
    for (const w of waves) { w.style.animation = "none"; for (const a of w.getAnimations()) a.cancel(); }
    let v = 0, b = 0;
    let talking = false, lastVoice = -Infinity;
    const stop = onFrame((time, dt) => {
      if (isAway(el)) return;
      const raw = safeLevel(live());
      // Only the original idle/talk loops are approved. A timed closure cancels the
      // energy hold immediately, but never changes body motion or invents speech.
      if (isClosedViseme(visemeSource?.())) lastVoice = -Infinity;
      else if (raw >= (talking ? TALK_HOLD : TALK_START)) lastVoice = time;
      const next = time - lastVoice < TALK_RELEASE_MS;
      if (next !== talking) {
        talking = next;
        setAudible(next);
      }
      v = envelope(v, raw, dt, 18, 80);
      b = envelope(b, family === "mascot" ? companionSpeechEnergy(raw) : raw, dt, 60, 220);
      apply(v, b, time);
    });
    return () => {
      stop();
      if (talking) setAudible(false);
      clear();
    };
  }, [root, mouth, squash, family, amp, vu, small, calm, speaking, live, fixed, visemeSource]);
  return speaking && !calm && (live ? audible : fixed >= TALK_START);
}

/** The visual transform of nested full-size layers, outermost first, as one matrix in the character's pixels. */
function visual(els: (HTMLElement | null)[]): DOMMatrix {
  let m = new DOMMatrix();
  for (const el of els) {
    if (!el) continue;
    const cs = getComputedStyle(el);
    if (!cs.transform || cs.transform === "none") continue;
    const [ox, oy] = cs.transformOrigin.split(" ").map(parseFloat);
    m = m.translate(ox, oy).multiply(new DOMMatrix(cs.transform)).translate(-ox, -oy);
  }
  return m;
}

/**
 * The hand-over between two expressions. During render (the DOM still shows the old one) the body's visual transform
 * is read; once the new expression is in place, `chr-carry` starts exactly there, goes through an anticipation pose
 * and springs to rest while the new motion runs underneath: no snap, whatever the old motion was doing. The new
 * eyes open into their expression and the mouth pops into its new shape. Less motion: a soft fade instead.
 */
export function useHandOver(state: CharacterState, o: { root: El; face: El; carry: El; accent: El; motion: El; jelly: El; squash: El; amp: number; vu: number }, enabled: boolean, calm: boolean): void {
  const prev = useRef(state);
  const from = useRef<{ m: DOMMatrix | null } | null>(null);
  if (prev.current !== state) {
    prev.current = state;
    from.current = { m: enabled && o.carry.current && typeof DOMMatrix !== "undefined" ? visual([o.carry.current, o.accent.current, o.motion.current, o.jelly.current]) : null };
  }
  const { root, face, carry, accent, motion, jelly, amp, vu } = o;
  // Less motion asked for mid-way: the hand-over, jiggles and blinks under way stop at once (CSS stops on its own).
  useEffect(() => {
    if (!calm || !root.current) return;
    for (const a of root.current.getAnimations({ subtree: true })) if (!(a instanceof CSSAnimation) && !(a instanceof CSSTransition)) a.cancel();
  }, [calm, root]);
  useLayoutEffect(() => {
    const changed = from.current;
    from.current = null;
    const el = root.current;
    if (!changed || !el || isAway(el)) return;
    const start = changed.m;
    if (calm) {
      face.current?.animate([{ opacity: 0.4 }, { opacity: 1 }], { duration: 260, easing: "ease-out" });
      return;
    }
    const c = carry.current;
    if (!start || !c) return;
    // Once the new expression's motion is running (drive.ts replays it after this commit).
    afterDrive(() => {
      for (const a of c.getAnimations()) a.cancel();
      for (const a of accent.current?.getAnimations() ?? []) a.cancel();
      const now = visual([accent.current, motion.current, jelly.current]);
      const delta = start.multiply(now.inverse());
      c.animate(carryKeyframes(delta.toString(), state, amp, vu), { duration: CARRY_MS });
      // Eyes lead: they open into the new expression first, the body follows. Own layers, replace mode: an additive or
      // shared animation would keep Chromium from compositing the loops of the same layer.
      const pops = el.querySelectorAll<HTMLElement>(".chr-eyes-pop, .type-dots .chr-pop, .type-muse .chr-pop");
      for (const p of pops) p.animate([{ transform: "scaleY(0.2)" }, { transform: "none" }], { duration: 170, easing: "cubic-bezier(0.2, 0.7, 0.3, 1)" });
      el.querySelector<HTMLElement>(".chr-mouth-pop")?.animate([{ transform: "scale(0.6)" }, { transform: "none" }], { duration: SPRING.bouncy.duration, easing: SPRING.bouncy.easing });
    });
  }, [state, root, face, carry, accent, motion, jelly, amp, vu, calm]);
}
