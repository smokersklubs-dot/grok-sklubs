/**
 * « Compagnons »: the plush companions of the official collection (server/src/companions.ts, docs/COMPAGNONS.md).
 * Each is a static picture served by the app (/companions/<px>/<id>.webp, never bundled into the scripts); Character.tsx
 * puts it in the same moving layers as the other characters, so it breathes, works, hops and sleeps the same way.
 *
 * Animated companions (8 December 2026): a companion listed in ANIMATED_COMPANIONS also has one looping animated WebP
 * per mood (/companions/anim/<px>/<id>-<mood>.webp): the states' moods (breathes and blinks, waves, laughs, thinks,
 * sleeps, talks), plus gaze and emotion loops that companionPlay.ts plays when the person touches or clicks it.
 * Without a loop, or when the device asks for less motion, the still picture is shown.
 */
import { useEffect, useRef, useState } from "react";
import { companionFor } from "../../types";
import { usePageVisible } from "../../lib/usePageVisible";
import { useReducedMotion } from "../../lib/useReducedMotion";
import { ANIMATED_COMPANIONS, COMPANION_LOOP_VERSION, companionLoop, type CompanionMood } from "../../../../server/src/clientshared/companionAnimation";

/** The two sizes built (scripts/companions/build-companions.mjs). */
export const COMPANION_PX = [96, 256] as const;

export const companionSrc = (id: string, px: (typeof COMPANION_PX)[number] = 96) => `/companions/${px}/${id}.webp`;

/** Every loop an animated companion can have: the states' moods, then the gaze, the emotions, the speaking mouth, and the fun gestures (street poses, little-ninja seals). */
export { COMPANION_MOODS, KEY_MOODS, ANIMATED_COMPANIONS, isAnimatedCompanion, companionMood, companionLoop } from "../../../../server/src/clientshared/companionAnimation";
export type { CompanionMood } from "../../../../server/src/clientshared/companionAnimation";

const animSrc = (id: string, mood: CompanionMood, px: (typeof COMPANION_PX)[number]) => `/companions/anim/${px}/${id}-${mood}.webp?v=${COMPANION_LOOP_VERSION}`;

// Coalesce a whole picker into one request. The server lists local files and
// archive entries, never access keys. A listed image still has to load successfully.
type Moods = readonly CompanionMood[];
const available = new Map<string, { moods: Moods; until: number; retryAt: number }>();
const pending = new Map<string, Promise<Moods>>();
const waiting = new Map<string, { resolve: (moods: Moods) => void; retry: boolean }>();

async function requestMoods(ids: string[]) {
  let index: Record<string, unknown> | null = null;
  let legacy = false;
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 12_000);
  try {
    // On the first visit after an upgrade an older worker may still control this page.
    const response = await fetch("/companions/animations.json?ids=" + ids.join(",") + "&v=" + COMPANION_LOOP_VERSION, {
      signal: controller.signal, credentials: "omit", cache: "no-store",
    });
    // Older static web builds and the standalone development server have no media route.
    legacy = response.status === 404 || (response.ok && !!response.headers.get("content-type")?.includes("text/html"));
    if (response.ok && !legacy) index = await response.json();
  } catch { /* Offline: keep the original portrait until reconnection. */ }
  finally { window.clearTimeout(timeout); }
  for (const id of ids) {
    const listed = index?.[id];
    const moods = ANIMATED_COMPANIONS[id].filter(m => legacy || (Array.isArray(listed) && listed.includes(m)));
    const waiter = waiting.get(id)!;
    const now = Date.now();
    // Archive discovery may still be running even when some local loops are ready.
    // A missing requested mood can trigger one shared retry, never polling.
    const retryAt = moods.length < ANIMATED_COMPANIONS[id].length && !waiter.retry ? now + 3_000 : 0;
    available.set(id, { moods, until: now + 60_000, retryAt });
    pending.delete(id);
    waiter.resolve(moods);
    waiting.delete(id);
  }
}

const queued = new Set<string>();
export function availableMoods(id: string): Promise<Moods> {
  if (!Object.hasOwn(ANIMATED_COMPANIONS, id)) return Promise.resolve([]);
  const cached = available.get(id);
  if (cached && cached.until > Date.now()) return Promise.resolve(cached.moods);
  return queueMoods(id, false);
}

function queueMoods(id: string, retry: boolean): Promise<Moods> {
  const started = pending.get(id);
  if (started) return started;
  const promise = new Promise<Moods>(resolve => waiting.set(id, { resolve, retry }));
  pending.set(id, promise);
  if (!queued.size) window.setTimeout(() => {
    const ids = [...queued];
    queued.clear();
    for (let i = 0; i < ids.length; i += 18) void requestMoods(ids.slice(i, i + 18));
  }, 0);
  queued.add(id);
  return promise;
}

/** One corrupt or missing mood must not disable every other reaction for this companion. */
export function markCompanionLoopMissing(id: string, mood: CompanionMood) {
  const entry = available.get(id);
  if (entry) entry.moods = entry.moods.filter(m => m !== mood);
  for (const px of COMPANION_PX) decodedLoops.delete(animSrc(id, mood, px));
}

export function companionLoopSrc(id: string, mood: CompanionMood, px: (typeof COMPANION_PX)[number] = 256): string {
  return available.get(id)?.moods.includes(mood) ? animSrc(id, mood, px) : companionSrc(id, px);
}

/** Warm reactions only for interactive companions, never for a grid of idle previews. */
const warmed = new Set<string>();
// Only exact image URLs successfully loaded during this session are eligible for a direct switch.
// A new/failed mood immediately falls back to the same neutral portrait (never an obsolete speaking loop).
const decodedLoops = new Set<string>();
export function warmCompanionLoops(id: string, size: number) {
  const px = size * (window.devicePixelRatio || 1) > 96 ? 256 : 96;
  const key = `${id}@${px}`;
  if (warmed.has(key)) return;
  const moods = available.get(id)?.moods;
  if (!moods?.length) return;
  warmed.add(key);
  // A full collection can contain 34 loops. Only warm common states and quiet micro-expressions; rarer gestures load on demand.
  for (const m of moods.filter(m => ["idle", "wave", "joy", "think", "talk", "look_left", "look_right", "wink", "curious"].includes(m))) {
    const img = new Image();
    img.decoding = "async";
    const url = animSrc(id, m, px);
    img.onload = () => decodedLoops.add(url);
    img.onerror = () => markCompanionLoopMissing(id, m);
    img.src = url;
  }
}

/** The companion a bot shows (its own, else the one its old shape and colour map to). */
export const companionIdOf = companionFor;

/** The same portrait remains visible until its exact loop has loaded. */
export function CompanionImg({ id, size, className, mood, interactive = false, lazy = false, alt = "" }: {
  id: string; size: number; className?: string; mood?: CompanionMood; interactive?: boolean; lazy?: boolean; alt?: string;
}) {
  const ref = useRef<HTMLImageElement>(null);
  const visible = usePageVisible(), reduced = useReducedMotion();
  const [inView, setInView] = useState(false);
  const desired = mood === undefined ? null : companionLoop(id, mood);
  const [playing, setPlaying] = useState<string | null>(null);
  const [online, retry] = useState(0);
  const key = id + ":" + desired;
  useEffect(() => {
    const el = ref.current;
    if (!el || !desired) return;
    if (typeof IntersectionObserver === "undefined") { setInView(true); return; }
    const io = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting));
    io.observe(el);
    return () => io.disconnect();
  }, [id, !!desired]);
  useEffect(() => {
    if (!desired || !visible || reduced || !inView) return;
    let alive = true;
    let retryTimer: number | undefined;
    const px = size * (window.devicePixelRatio || 1) > 96 ? 256 : 96;
    const probe = new Image();
    const reconnect = () => { available.delete(id); retry(n => n + 1); };
    window.addEventListener("online", reconnect);
    const play = (moods: Moods) => {
      if (!alive) return;
      if (!moods.includes(desired)) {
        setPlaying(null);
        const entry = available.get(id);
        if ((interactive || desired === "talk") && entry?.retryAt && navigator.onLine) {
          retryTimer = window.setTimeout(() => {
            if (!alive || !navigator.onLine) return;
            // A second view may have already refreshed the same companion.
            void (available.get(id) === entry ? queueMoods(id, true) : availableMoods(id)).then(play);
          }, Math.max(0, entry.retryAt - Date.now()));
        }
        return;
      }
      probe.decoding = "async";
      probe.onload = () => { if (alive) { decodedLoops.add(animSrc(id, desired, px)); setPlaying(key); if (interactive) warmCompanionLoops(id, size); } };
      probe.onerror = () => { if (alive) { markCompanionLoopMissing(id, desired); setPlaying(null); } };
      probe.src = animSrc(id, desired, px);
    };
    void availableMoods(id).then(play);
    return () => {
      alive = false;
      window.clearTimeout(retryTimer);
      window.removeEventListener("online", reconnect);
      probe.onload = null;
      probe.onerror = null;
    };
  }, [desired, visible, reduced, inView, id, key, size, interactive, online]);
  const targetPx = size * (typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1) > 96 ? 256 : 96;
  const cached = desired !== null && decodedLoops.has(animSrc(id, desired, targetPx)) && available.get(id)?.moods.includes(desired);
  const loop = visible && !reduced && inView && (playing === key || cached) ? desired : null;
  const src = (px: (typeof COMPANION_PX)[number]) => loop ? animSrc(id, loop, px) : companionSrc(id, px);
  return (
    <img
      ref={ref}
      onError={() => { if (loop) { markCompanionLoopMissing(id, loop); setPlaying(null); } }}
      className={className}
      src={src(96)}
      srcSet={`${src(96)} 96w, ${src(256)} 256w`}
      sizes={`${Math.round(size)}px`}
      width={Math.round(size)}
      height={Math.round(size)}
      alt={alt}
      loading={lazy ? "lazy" : undefined}
      draggable={false}
      decoding="async"
    />
  );
}
