/**
 * Timeline editing as pure functions on a montage (Story): move, trim, split, delete, snapping and the undo history.
 * The timeline component (StudioTimeline.tsx) only turns pointer and keyboard gestures into these calls, so every
 * edit is unit-tested (web/scripts/studio-timeline.test.mjs) and keeps the saved format unchanged.
 */
import type { Scene, Story } from "./studioStory.ts";
import { clipLength } from "../../../server/src/studioclips.ts";

/** One video frame at the studio's export rate (25 images per second). */
export const FRAME = 1 / 25;
export const MIN_SHOT = 0.5;
const MAX_SHOT = 60;
const MAX_TOTAL = 300;
const MIN_CLIP = 0.04;
const MIN_CAPTION = 0.1;
const round = (n: number) => Math.round(n * 1000) / 1000;
const clamp = (n: number, low: number, high: number) => Math.min(high, Math.max(low, n));

export type Selection =
  | { kind: "shot"; index: number }
  | { kind: "clip"; id: string }
  | { kind: "caption"; index: number }
  | { kind: "motion" }
  | { kind: "music" };
export type Edge = "start" | "end";

const isVideo = (path: string) => /\.(mp4|webm|mov)$/i.test(path);
const shotTotal = (s: Story) => s.scenes.reduce((n, c) => n + c.seconds, 0);
const total = (s: Story) => Math.max(shotTotal(s), ...(s.clips ?? []).map(c => c.start + clipLength(c)));

export function shotStarts(s: Story) {
  const starts: number[] = [];
  let at = 0;
  for (const scene of s.scenes) { starts.push(round(at)); at += scene.seconds; }
  return starts;
}
/** Every boundary between shots, with the start and the end of the film. */
export const cutPoints = (s: Story) => [...shotStarts(s), round(shotTotal(s))];
/** The soundtrack's beats placed on the timeline (offset + beat), inside the film. */
export const beatTimes = (s: Story) => s.audio && s.beats ? s.beats.map(b => round(s.offset + b)).filter(t => t <= total(s)) : [];

/** Where an item sits on the timeline, in seconds. */
export function span(s: Story, sel: Selection): { start: number; end: number } | null {
  if (sel.kind === "shot") {
    const start = shotStarts(s)[sel.index];
    return start === undefined ? null : { start, end: round(start + s.scenes[sel.index].seconds) };
  }
  if (sel.kind === "clip") {
    const c = s.clips?.find(x => x.id === sel.id);
    return c ? { start: c.start, end: round(c.start + clipLength(c)) } : null;
  }
  if (sel.kind === "caption") {
    const cue = s.captions?.[sel.index];
    return cue ? { start: cue.start, end: cue.end } : null;
  }
  if (sel.kind === "motion") return s.motion ? { start: s.motion.start, end: s.motion.end } : null;
  return s.audio ? { start: s.offset, end: total(s) } : null;
}

/** Snapping targets: cuts, beats, the playhead, and the edges of every other item. */
export function snapTargets(s: Story, playhead: number, except?: Selection) {
  const own = except && JSON.stringify(except);
  const items: Selection[] = [...(s.clips ?? []).map(c => ({ kind: "clip", id: c.id }) as const),
    ...(s.captions ?? []).map((_, index) => ({ kind: "caption", index }) as const), ...(s.motion ? [{ kind: "motion" } as const] : [])];
  const edges = items.filter(i => JSON.stringify(i) !== own).flatMap(i => { const r = span(s, i); return r ? [r.start, r.end] : []; });
  return [...new Set([...cutPoints(s), ...beatTimes(s), round(playhead), ...edges])].sort((a, b) => a - b);
}
/** The nearest target within `tolerance` seconds, or the time itself. */
export function snap(time: number, targets: number[], tolerance: number) {
  let best = time, gap = tolerance;
  for (const t of targets) if (Math.abs(t - time) <= gap) { best = t; gap = Math.abs(t - time); }
  return best;
}

/** After the film got shorter: subtitles and the animated timeline are cut to the new end (or dropped). */
export function fitToLength(s: Story): Story {
  const end = total(s);
  let next = s;
  if (s.captions?.some(c => c.end > end))
    next = { ...next, captions: s.captions.filter(c => c.start <= end - MIN_CAPTION).map(c => c.end > end ? { ...c, end: round(end) } : c) };
  if (s.motion && s.motion.end > end) {
    const start = Math.min(s.motion.start, end - MIN_SHOT);
    if (start < 0) { const { motion: _drop, ...rest } = next; next = rest; }
    else next = { ...next, motion: { ...s.motion, start: round(start), end: round(end) } };
  }
  return next;
}

export function moveShot(s: Story, from: number, to: number): Story {
  if (from === to || from < 0 || to < 0 || from >= s.scenes.length || to >= s.scenes.length) return s;
  const scenes = [...s.scenes];
  const [shot] = scenes.splice(from, 1);
  scenes.splice(to, 0, shot);
  return { ...s, scenes };
}

/** Lengthen or shorten a shot by its end, or by its start (a video then starts later in its source). */
export function trimShot(s: Story, index: number, edge: Edge, delta: number): Story {
  const scene = s.scenes[index];
  if (!scene) return s;
  const room = MAX_TOTAL - (shotTotal(s) - scene.seconds);
  let seconds: number, mediaIn = scene.mediaIn ?? 0;
  if (edge === "end") seconds = clamp(scene.seconds + delta, MIN_SHOT, Math.min(MAX_SHOT, room));
  else {
    const video = isVideo(scene.media);
    const low = Math.max(scene.seconds - Math.min(MAX_SHOT, room), video ? -mediaIn : -Infinity);
    const d = clamp(delta, low, scene.seconds - MIN_SHOT);
    seconds = scene.seconds - d;
    if (video) mediaIn = round(mediaIn + d);
  }
  const { mediaIn: _old, ...rest } = scene;
  const next: Scene = { ...rest, seconds: round(seconds), ...(mediaIn > 0 ? { mediaIn } : {}) };
  return fitToLength({ ...s, scenes: s.scenes.map((c, i) => (i === index ? next : c)) });
}

/** Move a clip, a subtitle, the animated timeline or the soundtrack by `delta` seconds (shots are reordered instead). */
export function moveItem(s: Story, sel: Selection, delta: number): Story {
  const end = total(s);
  if (sel.kind === "clip") {
    return { ...s, clips: (s.clips ?? []).map(c => c.id !== sel.id ? c
      : { ...c, start: round(clamp(c.start + delta, 0, MAX_TOTAL - clipLength(c))) }) };
  }
  if (sel.kind === "caption" && s.captions?.[sel.index]) {
    const cue = s.captions[sel.index], length = cue.end - cue.start;
    const low = s.captions[sel.index - 1]?.end ?? 0, high = (s.captions[sel.index + 1]?.start ?? end) - length;
    const start = round(clamp(cue.start + delta, low, Math.max(low, high)));
    return { ...s, captions: s.captions.map((c, i) => i === sel.index ? { ...c, start, end: round(start + length) } : c) };
  }
  if (sel.kind === "motion" && s.motion) {
    const length = s.motion.end - s.motion.start, start = round(clamp(s.motion.start + delta, 0, end - length));
    return { ...s, motion: { ...s.motion, start, end: round(start + length) } };
  }
  if (sel.kind === "music" && s.audio) return { ...s, offset: round(clamp(s.offset + delta, 0, MAX_TOTAL)) };
  return s;
}

/** Drag an edge of a clip (its in or out point in the source), a subtitle or the animated timeline. */
export function trimItem(s: Story, sel: Selection, edge: Edge, delta: number): Story {
  if (sel.kind === "shot") return trimShot(s, sel.index, edge, delta);
  const end = total(s);
  if (sel.kind === "clip") {
    return { ...s, clips: (s.clips ?? []).map(c => {
      if (c.id !== sel.id) return c;
      // A timeline second is `speed` seconds of the source.
      const rate = c.speed ?? 1;
      if (edge === "end") {
        const out = clamp(c.outPoint + delta * rate, c.inPoint + MIN_CLIP, c.inPoint + (MAX_TOTAL - c.start) * rate);
        return { ...c, outPoint: round(out) };
      }
      const d = clamp(delta, Math.max(-c.inPoint / rate, -c.start), (c.outPoint - c.inPoint - MIN_CLIP) / rate);
      return { ...c, start: round(c.start + d), inPoint: round(c.inPoint + d * rate) };
    }) };
  }
  if (sel.kind === "caption" && s.captions?.[sel.index]) {
    const cue = s.captions[sel.index];
    const changed = edge === "start"
      ? { ...cue, start: round(clamp(cue.start + delta, s.captions[sel.index - 1]?.end ?? 0, cue.end - MIN_CAPTION)) }
      : { ...cue, end: round(clamp(cue.end + delta, cue.start + MIN_CAPTION, s.captions[sel.index + 1]?.start ?? end)) };
    return { ...s, captions: s.captions.map((c, i) => i === sel.index ? changed : c) };
  }
  if (sel.kind === "motion" && s.motion) {
    const m = s.motion;
    return { ...s, motion: edge === "start"
      ? { ...m, start: round(clamp(m.start + delta, Math.max(0, m.end - 30), m.end - MIN_SHOT)) }
      : { ...m, end: round(clamp(m.end + delta, m.start + MIN_SHOT, Math.min(end, m.start + 30))) } };
  }
  return s;
}

const freeId = (s: Story, base: string) => {
  const taken = new Set((s.clips ?? []).map(c => c.id));
  for (let n = 2; ; n++) { const id = base.slice(0, 56) + "-" + n; if (!taken.has(id)) return id; }
};
/** Cut the selected item in two at `time`. Returns null when the playhead is not far enough inside it. */
export function splitAt(s: Story, sel: Selection, time: number): { story: Story; selection: Selection } | null {
  const t = round(time);
  if (sel.kind === "shot") {
    const start = shotStarts(s)[sel.index], scene = s.scenes[sel.index];
    if (!scene) return null;
    const local = round(t - start);
    if (local < MIN_SHOT || scene.seconds - local < MIN_SHOT) return null;
    const { transition: _t, speech: _sp, mediaIn: _m, ...rest } = scene;
    const inPoint = round((scene.mediaIn ?? 0) + local);
    const second: Scene = { ...rest, text: "", seconds: round(scene.seconds - local), ...(isVideo(scene.media) ? { mediaIn: inPoint } : {}) };
    const scenes = s.scenes.flatMap((c, i) => i === sel.index ? [{ ...c, seconds: local }, second] : [c]);
    return { story: { ...s, scenes }, selection: { kind: "shot", index: sel.index + 1 } };
  }
  if (sel.kind === "clip") {
    const c = s.clips?.find(x => x.id === sel.id);
    if (!c) return null;
    const cut = round(c.inPoint + (t - c.start) * (c.speed ?? 1));
    if (cut - c.inPoint < MIN_CLIP || c.outPoint - cut < MIN_CLIP) return null;
    const id = freeId(s, c.id);
    const clips = s.clips!.flatMap(x => x.id === c.id ? [{ ...x, outPoint: cut, ...(x.kind==="audio"&&x.fadeOut!==undefined?{fadeOut:0}:{}) }, { ...x, id, inPoint: cut, start: t, ...(x.kind==="audio"&&x.fadeIn!==undefined?{fadeIn:0}:{}) }] : [x]);
    return { story: { ...s, clips }, selection: { kind: "clip", id } };
  }
  if (sel.kind === "caption") {
    const cue = s.captions?.[sel.index];
    if (!cue || t - cue.start < MIN_CAPTION || cue.end - t < MIN_CAPTION) return null;
    const words = cue.text.split(/\s+/).filter(Boolean);
    const at = Math.round(words.length * (t - cue.start) / (cue.end - cue.start));
    const head = words.slice(0, Math.max(1, at)).join(" "), tail = words.slice(Math.max(1, at)).join(" ") || head;
    const captions = s.captions!.flatMap((c, i) => i === sel.index ? [{ start: c.start, end: t, text: head }, { start: t, end: c.end, text: tail }] : [c]);
    return { story: { ...s, captions }, selection: { kind: "caption", index: sel.index + 1 } };
  }
  return null;
}

/** Delete the selected item. A film keeps at least one shot. */
export function removeItem(s: Story, sel: Selection): Story | null {
  if (sel.kind === "shot") {
    if (s.scenes.length < 2 || !s.scenes[sel.index]) return null;
    return fitToLength({ ...s, scenes: s.scenes.filter((_, i) => i !== sel.index) });
  }
  if (sel.kind === "clip") {
    if (!s.clips?.some(c => c.id === sel.id)) return null;
    const clips = s.clips.filter(c => c.id !== sel.id);
    const { clips: _drop, ...rest } = s;
    return fitToLength(clips.length ? { ...s, clips } : rest);
  }
  if (sel.kind === "caption") return s.captions?.[sel.index] ? { ...s, captions: s.captions.filter((_, i) => i !== sel.index) } : null;
  if (sel.kind === "motion") { if (!s.motion) return null; const { motion: _m, ...rest } = s; return rest; }
  if (!s.audio) return null;
  const { beats: _b, ...rest } = s;
  return { ...rest, audio: "", offset: 0, muted: false };
}

/** The undo history: earlier montages and undone ones (at most 100 steps). */
export interface History { past: Story[]; future: Story[] }
export const emptyHistory = (): History => ({ past: [], future: [] });
export const record = (h: History, before: Story): History => ({ past: [...h.past.slice(-99), before], future: [] });
export function undo(h: History, current: Story): { history: History; story: Story } | null {
  const story = h.past.at(-1);
  return story ? { story, history: { past: h.past.slice(0, -1), future: [current, ...h.future] } } : null;
}
export function redo(h: History, current: Story): { history: History; story: Story } | null {
  const [story, ...future] = h.future;
  return story ? { story, history: { past: [...h.past, current], future } } : null;
}
