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
import { ANIMATED_COMPANIONS, companionLoop, type CompanionMood } from "../../../../server/src/clientshared/companionAnimation";

/** The two sizes built (scripts/companions/build-companions.mjs). */
export const COMPANION_PX = [96, 256] as const;

export const companionSrc = (id: string, px: (typeof COMPANION_PX)[number] = 96) => `/companions/${px}/${id}.webp`;

/** Every loop an animated companion can have: the states' moods, then the gaze, the emotions, the speaking mouth, and the fun gestures (street poses, little-ninja seals). */
export { COMPANION_MOODS, KEY_MOODS, ANIMATED_COMPANIONS, isAnimatedCompanion, companionMood } from "../../../../server/src/clientshared/companionAnimation";
export type { CompanionMood } from "../../../../server/src/clientshared/companionAnimation";

const animSrc = (id: string, mood: CompanionMood, px: (typeof COMPANION_PX)[number]) => `/companions/anim/${px}/${id}-${mood}.webp`;

/**
 * Which companions really have loops on this server, learnt while the page lives: a loop that loaded confirms its
 * companion, a loop that failed (404: not bundled and the R2 vault cannot serve it) marks it unavailable, and no
 * loop of it is asked for again (its still picture shows) — instead of 16 warm-up requests and a 404 on every render.
 */
const confirmedLoops = new Set<string>();
const unavailableLoops = new Set<string>();

/**
 * The picture of a companion in a mood, for the public pages (components/landing/): its loop when this companion has
 * one (a mood it lacks plays its idle loop) and its loops are not known to be missing on this server, else its still
 * picture. A page that shows it reports a failed loop with markCompanionLoopMissing, so the still picture takes over.
 */
export function companionLoopSrc(id: string, mood: CompanionMood, px: (typeof COMPANION_PX)[number] = 256): string {
  const loop = unavailableLoops.has(id) ? null : companionLoop(id, mood) ?? companionLoop(id, "idle");
  return loop ? animSrc(id, loop, px) : companionSrc(id, px);
}
export const markCompanionLoopMissing = (id: string) => { unavailableLoops.add(id); };

/** Warms the browser cache with all the loops of a companion that plays, so a reaction starts at once (PR #104) — once one of its loops is known to load. */
const warmed = new Set<string>();
const markMissing = (id: string) => { unavailableLoops.add(id); };
export function warmCompanionLoops(id: string, size: number) {
  const px = size * (window.devicePixelRatio || 1) > 120 ? 256 : 96;
  const key = `${id}@${px}`;
  if (warmed.has(key) || !ANIMATED_COMPANIONS[id] || !confirmedLoops.has(id) || unavailableLoops.has(id)) return;
  warmed.add(key);
  // One loop first: when it is missing, the others are not asked for.
  const [first, ...rest] = ANIMATED_COMPANIONS[id];
  const probe = new Image(); probe.decoding = "async";
  probe.onerror = () => markMissing(id);
  probe.onload = () => { for (const m of rest) { const img = new Image(); img.decoding = "async"; img.onerror = () => markMissing(id); img.src = animSrc(id, m, px); } };
  probe.src = animSrc(id, first, px);
}

/** The companion a bot shows (its own, else the one its old shape and colour map to). */
export const companionIdOf = companionFor;

/** The picture, sized for `size` CSS pixels (the browser takes the 256 px file on large or sharp screens); `mood` plays its loop when it has one. */
export function CompanionImg({ id, size, className, mood }: { id: string; size: number; className?: string; mood?: CompanionMood }) {
  const ref=useRef<HTMLImageElement>(null);
  const visible=usePageVisible(), reduced=useReducedMotion();
  const [inView,setInView]=useState(false);
  const desired=mood===undefined?null:companionLoop(id,mood);
  const key=id+":"+desired;
  // Probe before swapping: the still picture stays on screen until a loop is known to load, so a missing
  // loop (no R2 vault on this server) never paints a broken image — one probe per companion/mood, then the
  // still picture simply stays (markMissing also stops the other loops, via warmCompanionLoops' guards).
  const [play,setPlay]=useState<CompanionMood|null>(()=>desired&&confirmedLoops.has(id)&&!unavailableLoops.has(id)?desired:null);
  useEffect(()=>{ setPlay(desired&&confirmedLoops.has(id)&&!unavailableLoops.has(id)?desired:null); },[key]);
  useEffect(()=>{
    const el=ref.current;
    if(!el||!desired)return;
    if(typeof IntersectionObserver==="undefined"){setInView(true);return;}
    const io=new IntersectionObserver(([entry])=>setInView(entry.isIntersecting));
    io.observe(el);return ()=>io.disconnect();
  },[id,!!desired]);
  useEffect(()=>{
    if(!desired||!visible||reduced||!inView||play===desired||unavailableLoops.has(id))return;
    let alive=true;
    const px=size*(window.devicePixelRatio||1)>120?256:96;
    const probe=new Image(); probe.decoding="async";
    probe.onload=()=>{ if(!alive)return; confirmedLoops.add(id); warmCompanionLoops(id,size); setPlay(desired); };
    probe.onerror=()=>{ if(alive)markMissing(id); };
    probe.src=animSrc(id,desired,px);
    return ()=>{ alive=false; probe.onload=null; probe.onerror=null; };
  },[desired,visible,reduced,inView,id,size,play]);
  const loop=visible&&!reduced&&inView?play:null;
  const src = (px: (typeof COMPANION_PX)[number]) => (loop ? animSrc(id, loop, px) : companionSrc(id, px));
  return (
    <img
      ref={ref}
      onError={()=>{if(loop){markMissing(id);setPlay(null);}}}
      onLoad={()=>{if(loop&&!confirmedLoops.has(id)){confirmedLoops.add(id);warmCompanionLoops(id,size);}}}
      className={className}
      src={src(96)}
      srcSet={`${src(96)} 96w, ${src(256)} 256w`}
      sizes={`${Math.round(size)}px`}
      width={Math.round(size)}
      height={Math.round(size)}
      alt=""
      draggable={false}
      decoding="async"
    />
  );
}
