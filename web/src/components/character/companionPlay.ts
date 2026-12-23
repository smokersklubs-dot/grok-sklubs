/**
 * « Compagnons » that play (8 December 2026): on large, interactive placements an animated companion reacts to the
 * person, on phone, tablet and computer alike. It looks toward the mouse (or where a finger touched), laughs, jumps or
 * winks, flashes a peace sign or vanishes in a little ninja puff when tapped, melts with love on a long press, giggles when rubbed, gets dizzy when poked too fast, and every now
 * and then, when nobody plays with it, it waves, plays peekaboo or bounces to ask for a game.
 *
 * The hook only picks which loop to show (an override of the state's own mood, for a moment); the loops themselves are
 * the animated pictures of companion.tsx. Nothing runs when the device asks for less motion or the page is hidden.
 */
import { useEffect, useRef, useState, type RefObject } from "react";
import type { CompanionMood } from "./companion";
import { followPointer, pointerMovedAt } from "../../lib/pointer";
import { companionAmbientReaction, companionPlayProfile } from "../../../../server/src/clientshared/companionPlayProfile";

const TAP_REACTIONS: CompanionMood[] = ["giggle", "surprised", "wink", "laugh", "shy", "peace", "finger_guns", "heart_hands", "ninja_poof"];
const LONG_PRESS_MS = 550;
const DIZZY_TAPS = 5;
const TAP_WINDOW_MS = 2600;

const pick = <T,>(xs: readonly T[], not?: T): T => {
  const pool = xs.length > 1 && not !== undefined ? xs.filter((x) => x !== not) : xs;
  return pool[Math.floor(Math.random() * pool.length)];
};
const buzz = (ms: number) => { try { navigator.vibrate?.(ms); } catch { /* not on iOS */ } };

/** The gaze loop for a point, seen from the companion's centre (null when the point is close or right in front). */
function gazeAt(el: HTMLElement, x: number, y: number, has: ReadonlySet<CompanionMood>): CompanionMood | null {
  const r = el.getBoundingClientRect();
  const dx = x - (r.left + r.width / 2), dy = y - (r.top + r.height / 2);
  if (Math.hypot(dx, dy) < r.width * 0.7) return null;
  const side: CompanionMood = dx < 0 ? "look_left" : "look_right";
  const g: CompanionMood = Math.abs(dx) > Math.abs(dy) * 1.2 ? side : dy < 0 ? "look_up" : "look_down";
  // A companion without the up/down loops looks to the side the point is on instead.
  return has.has(g) ? g : has.has(side) ? side : null;
}

/**
 * The mood to play instead of the state's one, while the person plays with the companion (null: the state decides).
 * `enabled`: a large, interactive, animated companion on a device that allows motion. `calm`: the bot is busy or
 * asleep, so it does not ask for games on its own (it still answers a tap).
 */
export function useCompanionPlay(root: RefObject<HTMLElement | null>, enabled: boolean, calm: boolean, moods: readonly CompanionMood[], intensity: number, followCursor: boolean, still: boolean, identity: string, idle: string, blink: boolean, compact: boolean, touchEnabled: boolean): CompanionMood | null {
  const [reaction, setReaction] = useState<{ mood: CompanionMood; calm: boolean } | null>(null);
  const calmRef = useRef(calm);
  calmRef.current = calm;

  useEffect(() => {
    const setOverride = (mood: CompanionMood | null) => setReaction(mood ? { mood, calm } : null);
    const el = root.current;
    if (!enabled || !el) { setOverride(null); return; }
    // Only the loops this companion has: a reaction it lacks would leave it frozen.
    const has = new Set(moods);
    const taps = TAP_REACTIONS.filter((m) => has.has(m));
    const can = (m: CompanionMood) => has.has(m);
    let until = 0; // a reaction holds the stage until then; the gaze never interrupts it
    let clear: number | undefined;
    let gazeTimer: number | undefined;
    let desireTimer: number | undefined;
    let press: { id: number; x: number; y: number; t: number; path: number; long: boolean; rub: boolean } | null = null;
    let pressTimer: number | undefined;
    let tapTimes: number[] = [];
    let last: CompanionMood | undefined;
    let lastPointer = 0;
    let nextGaze: { x: number; y: number } | null = null;
    const preferences = { id: identity, idle, blink, compact };
    const profile = companionPlayProfile(intensity, still, preferences);
    let lastHover = 0;

    const play = (mood: CompanionMood, ms: number) => {
      last = mood;
      until = performance.now() + ms;
      setOverride(mood);
      window.clearTimeout(clear);
      window.clearTimeout(gazeTimer);
      clear = window.setTimeout(() => { until = 0; setOverride(null); }, ms);
      scheduleDesire();
    };
    const busy = () => performance.now() < until || press !== null;

    // Now and then, when nobody plays: a wave, a peekaboo, a bounce asking for a game.
    const scheduleDesire = () => {
      window.clearTimeout(desireTimer);
      if (!profile.autonomous || calmRef.current) return;
      desireTimer = window.setTimeout(() => {
        const reaction = companionAmbientReaction(moods, last, Math.random, preferences);
        if (!busy() && !calmRef.current && reaction && document.visibilityState === "visible") play(reaction.mood, reaction.duration);
        else scheduleDesire();
      }, profile.minDelay + Math.random() * profile.jitter);
    };

    const look = (x: number, y: number, hold: number) => {
      if (busy() || !followCursor || document.visibilityState !== "visible") return;
      const g = gazeAt(el, x, y, has);
      setOverride(g);
      window.clearTimeout(gazeTimer);
      gazeTimer = window.setTimeout(() => { if (!busy()) setOverride(null); }, hold);
    };

    // Shared pointer listener; at most 8 gaze measurements/s per visible companion.
    const stopFollow = followCursor ? followPointer({
      read(x, y) {
        const moved = pointerMovedAt();
        if (moved && moved !== lastPointer && moved - lastPointer >= 125) {
          lastPointer = moved;
          nextGaze = { x, y };
        }
        return false;
      },
      write() {
        if (!nextGaze) return;
        const { x, y } = nextGaze;
        nextGaze = null;
        look(x, y, 2400);
        scheduleDesire();
      },
    }) : () => {};
    // A finger touching elsewhere on the screen: a quick glance toward it.
    const onTouchElsewhere = (e: PointerEvent) => {
      if (e.pointerType === "touch" && !el.contains(e.target as Node)) look(e.clientX, e.clientY, 1400);
    };

    const onDown = (e: PointerEvent) => {
      if (!touchEnabled || calmRef.current || e.button > 0 || !e.isPrimary) return;
      press = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now(), path: 0, long: false, rub: false };
      try { el.setPointerCapture(e.pointerId); } catch { /* fine */ }
      window.clearTimeout(pressTimer);
      pressTimer = window.setTimeout(() => {
        if (press && !press.rub && !calmRef.current && can("love")) { press.long = true; buzz(18); play("love", 2800); }
      }, LONG_PRESS_MS);
    };
    const onPressMove = (e: PointerEvent) => {
      if (!press || e.pointerId !== press.id) return;
      press.path += Math.hypot(e.clientX - press.x, e.clientY - press.y);
      press.x = e.clientX; press.y = e.clientY;
      // Rubbing it (a finger or the mouse going back and forth on it): it giggles, tickled.
      if (!press.rub && press.path > el.clientWidth * 1.4 && can("giggle")) { press.rub = true; window.clearTimeout(pressTimer); buzz(8); play("giggle", 60000); }
    };
    const onUp = (e: PointerEvent) => {
      if (!press || e.pointerId !== press.id) return;
      const p = press;
      press = null;
      window.clearTimeout(pressTimer);
      if (p.rub) { if (can("laugh")) play("laugh", 1800); else { until = 0; setOverride(null); } return; }
      if (p.long) return;
      if (p.path > 12) return;
      // A tap: a laugh, a jump, a wink… and too many taps too fast make its head spin.
      const now = performance.now();
      tapTimes = [...tapTimes.filter((t) => now - t < TAP_WINDOW_MS), now];
      buzz(10);
      if (tapTimes.length >= DIZZY_TAPS && can("dizzy")) { tapTimes = []; play("dizzy", 2600); return; }
      if (taps.length) play(pick(taps, last), 1700);
    };
    const onCancel = () => {
      const current = press;
      press = null;
      if (current && el.hasPointerCapture?.(current.id)) { try { el.releasePointerCapture(current.id); } catch { /* already released */ } }
      window.clearTimeout(pressTimer); window.clearTimeout(clear); window.clearTimeout(gazeTimer);
      until = 0; tapTimes = []; setOverride(null);
    };
    const onCaptureLost = (e: PointerEvent) => { if (press?.id === e.pointerId) onCancel(); };
    const onVisibilityChange = () => { if (document.visibilityState !== "visible") onCancel(); };
    // The mouse arriving on it: a curious little tilt (not more than once in a while).
    const onEnter = (e: PointerEvent) => {
      if (compact || calmRef.current || !profile.autonomous || !followCursor || e.pointerType !== "mouse" || busy() || (lastHover && performance.now() - lastHover < 9000)) return;
      const reaction = can("curious") ? "curious" : can("wink") ? "wink" : null;
      if (!reaction) return;
      lastHover = performance.now();
      play(reaction, 1600);
    };
    const noMenu = (e: Event) => { if (touchEnabled && !calmRef.current) e.preventDefault(); }; // a long press is a hug, not the system menu

    window.addEventListener("blur", onCancel);
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("pointerdown", onTouchElsewhere, { passive: true });
    el.addEventListener("pointerdown", onDown);
    el.addEventListener("pointermove", onPressMove, { passive: true });
    el.addEventListener("pointerup", onUp);
    el.addEventListener("pointercancel", onCancel);
    el.addEventListener("lostpointercapture", onCaptureLost);
    el.addEventListener("pointerenter", onEnter);
    el.addEventListener("contextmenu", noMenu);
    scheduleDesire();
    return () => {
      stopFollow();
      window.removeEventListener("blur", onCancel);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("pointerdown", onTouchElsewhere);
      el.removeEventListener("pointerdown", onDown);
      el.removeEventListener("pointermove", onPressMove);
      el.removeEventListener("pointerup", onUp);
      el.removeEventListener("pointercancel", onCancel);
      el.removeEventListener("lostpointercapture", onCaptureLost);
      el.removeEventListener("pointerenter", onEnter);
      el.removeEventListener("contextmenu", noMenu);
      window.clearTimeout(clear); window.clearTimeout(gazeTimer); window.clearTimeout(desireTimer); window.clearTimeout(pressTimer);
      onCancel();
      setOverride(null);
    };
  }, [root, enabled, calm, moods, intensity, followCursor, still, identity, idle, blink, compact, touchEnabled]);

  return enabled && reaction?.calm === calm ? reaction.mood : null;
}

