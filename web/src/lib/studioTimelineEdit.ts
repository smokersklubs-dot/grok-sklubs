/**
 * Editing several timeline items at once, as pure functions on a montage (Story): delete (with or without closing the
 * gap), copy / paste / duplicate, markers, layer animation steps (keyframes), switching a layer off, and the box
 * selection. Like studioTimelineOps.ts, the timeline and the editor only turn gestures into these calls, and every
 * result keeps the saved format valid (web/scripts/studio-timeline-edit.test.mjs).
 */
import type { StudioClip, StudioClipKey } from "../../../server/src/studioclips";
import type { StudioCaption } from "../../../server/src/studiocaptions";
import { clipPose, duration, locate, validStory, type Scene, type Story } from "./studioStory.ts";
import { FRAME, removeItem, shotStarts, span, type Selection } from "./studioTimelineOps.ts";
import { newUuid } from "./uuid.ts";

const round = (n: number) => Math.round(n * 1000) / 1000;
const MAX_TOTAL = 300, MAX_SHOTS = 60, MAX_CLIPS = 48, MAX_CAPTIONS = 500, MIN_CAPTION = 0.1;
export const MAX_MARKERS = 200;
export const MAX_KEYS = 32;

export const selKey = (sel: Selection) => JSON.stringify(sel);
/** The track an item sits on (a locked track keeps its items from being moved, trimmed, split or deleted). */
export const laneOf = (sel: Selection) => sel.kind === "shot" ? "shots" : sel.kind === "clip" ? sel.id : sel.kind === "caption" ? "captions" : sel.kind === "motion" ? "titles" : "music";
export const hasSel = (list: Selection[], sel: Selection) => list.some(s => selKey(s) === selKey(sel));
/** Shift-click: add the item to the selection, or take it out if it was in. */
export const toggleSel = (list: Selection[], sel: Selection) => hasSel(list, sel) ? list.filter(s => selKey(s) !== selKey(sel)) : [...list, sel];

/** Every item of the montage that can be selected on the timeline. */
export function allItems(s: Story): Selection[] {
  return [
    ...s.scenes.map((_, index) => ({ kind: "shot", index }) as const),
    ...(s.clips ?? []).map(c => ({ kind: "clip", id: c.id }) as const),
    ...(s.captions ?? []).map((_, index) => ({ kind: "caption", index }) as const),
    ...(s.motion ? [{ kind: "motion" } as const] : []),
    ...(s.audio ? [{ kind: "music" } as const] : []),
  ];
}

/** The items whose time span crosses [from, to] (box selection), among the given candidates. */
export function itemsIn(s: Story, candidates: Selection[], from: number, to: number): Selection[] {
  const a = Math.min(from, to), b = Math.max(from, to);
  return candidates.filter(sel => { const r = span(s, sel); return !!r && r.end > a && r.start < b; });
}

/** Map a time on the timeline once [a, b] is taken out: before stays, inside collapses to a, after moves back. */
const collapse = (a: number, b: number) => (t: number) => round(t < a ? t : t < b ? a : t - (b - a));

/** Take the range [a, b] out of everything laid over the shots (layers, subtitles, the animated timeline, markers, music). */
export function cutOverlays(s: Story, a: number, b: number): Story {
  if (b - a <= 0) return s;
  const f = collapse(a, b);
  let next: Story = { ...s };
  if (s.clips) next.clips = s.clips.map(c => c.start >= b ? { ...c, start: f(c.start) } : c);
  if (s.captions) next.captions = s.captions.map(c => ({ ...c, start: f(c.start), end: f(c.end) })).filter(c => c.end - c.start >= MIN_CAPTION - 1e-9);
  if (s.motion) {
    const start = f(s.motion.start), end = f(s.motion.end);
    if (end - start >= 0.5) next.motion = { ...s.motion, start, end };
    else { const { motion: _m, ...rest } = next; next = rest; }
  }
  if (s.markers) {
    const seen = new Set<number>();
    next.markers = s.markers.map(m => ({ ...m, t: f(markerT(m)) })).filter(m => { if (seen.has(m.t)) return false; seen.add(m.t); return true; }).sort((a, b) => a.t - b.t);
  }
  if (s.audio && s.offset >= b) next.offset = f(s.offset);
  return next;
}

/**
 * Delete several items. With `ripple`, deleting a shot also moves back everything laid after it (layers, subtitles,
 * markers…), so they stay in step with the pictures they belonged to. Returns null when nothing could be deleted.
 */
export function removeMany(s: Story, sels: Selection[], ripple = false): Story | null {
  // Highest indexes first, so the other indexes stay right while deleting.
  const order = [...sels].sort((x, y) => ("index" in y ? y.index : -1) - ("index" in x ? x.index : -1));
  let next = s, changed = false;
  for (const sel of order) {
    const r = ripple && sel.kind === "shot" ? span(next, sel) : null;
    let base = next;
    if (r && next.scenes.length > 1) base = cutOverlays(next, r.start, r.end);
    const out = removeItem(base, sel);
    if (out) { next = out; changed = true; }
  }
  return changed ? next : null;
}

/** What Ctrl+C keeps: copies of the items, with times counted from the earliest one. */
export interface Board { shots: Scene[]; clips: StudioClip[]; captions: StudioCaption[]; length: number }
export function copyItems(s: Story, sels: Selection[]): Board | null {
  const spans = sels.map(sel => span(s, sel)).filter((r): r is { start: number; end: number } => !!r);
  if (!spans.length) return null;
  const origin = Math.min(...spans.map(r => r.start)), end = Math.max(...spans.map(r => r.end));
  const shots = s.scenes.filter((_, i) => hasSel(sels, { kind: "shot", index: i })).map(c => structuredClone(c));
  const clips = (s.clips ?? []).filter(c => hasSel(sels, { kind: "clip", id: c.id })).map(c => ({ ...structuredClone(c), start: round(c.start - origin) }));
  const captions = (s.captions ?? []).filter((_, i) => hasSel(sels, { kind: "caption", index: i }))
    .map(c => ({ ...c, start: round(c.start - origin), end: round(c.end - origin) }));
  if (!shots.length && !clips.length && !captions.length) return null;
  return { shots, clips, captions, length: round(end - origin) };
}

const freshId = (taken: Set<string>, base: string) => {
  const stem = base.replace(/-copie(?:-\d+)?$/, "").slice(0, 50);
  for (let n = 1; ; n++) { const id = stem + "-copie" + (n > 1 ? "-" + n : ""); if (!taken.has(id)) { taken.add(id); return id; } }
};

/**
 * Paste at `at` seconds: shots go in after the shot under the playhead, layers and subtitles start at the playhead
 * (a subtitle that would overlap another one is left out). Returns null when nothing fits.
 */
export function pasteItems(s: Story, board: Board, at: number): { story: Story; selection: Selection[] } | null {
  let next: Story = s;
  const selection: Selection[] = [];
  const t = round(Math.max(0, at));
  if (board.shots.length) {
    const room = MAX_TOTAL - s.scenes.reduce((n, c) => n + c.seconds, 0);
    const shots: Scene[] = [];
    let used = 0;
    for (const shot of board.shots) {
      if (s.scenes.length + shots.length >= MAX_SHOTS || used + shot.seconds > room + 1e-9) break;
      shots.push(structuredClone(shot)); used += shot.seconds;
    }
    if (shots.length) {
      const index = locate(s, Math.min(t, duration(s) - 1e-6)).index + 1;
      const scenes = [...s.scenes.slice(0, index), ...shots, ...s.scenes.slice(index)];
      next = { ...next, scenes };
      shots.forEach((_, i) => selection.push({ kind: "shot", index: index + i }));
    }
  }
  if (board.clips.length) {
    const taken = new Set((next.clips ?? []).map(c => c.id));
    const added: StudioClip[] = [];
    for (const c of board.clips) {
      const length = (c.outPoint - c.inPoint) / (c.speed ?? 1), start = round(t + c.start);
      if ((next.clips?.length ?? 0) + added.length >= MAX_CLIPS || start + length > MAX_TOTAL + 1e-6) continue;
      added.push({ ...structuredClone(c), id: freshId(taken, c.id), start });
    }
    if (added.length) {
      next = { ...next, clips: [...(next.clips ?? []), ...added] };
      added.forEach(c => selection.push({ kind: "clip", id: c.id }));
    }
  }
  if (board.captions.length) {
    const end = duration(next);
    const cues = [...(next.captions ?? [])];
    const placed: StudioCaption[] = [];
    for (const c of board.captions) {
      const cue = { ...c, start: round(t + c.start), end: round(Math.min(end, t + c.end)) };
      const others = [...cues, ...placed];
      // A subtitle that runs into the next one is shortened to end where it starts; one that starts inside another is left out.
      const next = others.filter(o => o.start >= cue.start).sort((a, b) => a.start - b.start)[0];
      if (next && next.start < cue.end) cue.end = next.start;
      if (cue.end - cue.start < MIN_CAPTION || cues.length + placed.length >= MAX_CAPTIONS) continue;
      if (others.some(o => o.start < cue.end && cue.start < o.end)) continue;
      placed.push(cue);
    }
    if (placed.length) {
      const all = [...cues, ...placed].sort((a, b) => a.start - b.start);
      next = { ...next, captions: all };
      placed.forEach(p => selection.push({ kind: "caption", index: all.indexOf(p) }));
    }
  }
  return selection.length && validStory(next) ? { story: next, selection } : null;
}

/** Ctrl+D: a copy of the selection right after it. */
export function duplicateItems(s: Story, sels: Selection[]) {
  const board = copyItems(s, sels);
  if (!board) return null;
  const spans = sels.map(sel => span(s, sel)).filter((r): r is { start: number; end: number } => !!r);
  const shotsOnly = board.shots.length && !board.clips.length && !board.captions.length;
  // Shots go in after the last selected shot; other items start where the selection ends.
  const lastShot = Math.max(-1, ...sels.flatMap(sel => sel.kind === "shot" ? [sel.index] : []));
  const at = shotsOnly && lastShot >= 0 ? shotStarts(s)[lastShot] : Math.max(...spans.map(r => r.end));
  return pasteItems(s, board, at);
}

/** A marker's time (older projects stored plain seconds). */
export const markerT = (m: number | { t: number }) => typeof m === "number" ? m : m.t;

/** M: put a marker at `time`, or take away the one that is already there (within one frame). */
export function toggleMarker(s: Story, time: number): Story {
  const t = round(Math.max(0, Math.min(duration(s), time)));
  const list = (s.markers ?? []).map(m => typeof m === "number" ? { t: m } : m);
  const near = list.findIndex(m => Math.abs(m.t - t) < FRAME / 2 + 1e-9);
  if (near >= 0) {
    const rest = list.filter((_, i) => i !== near);
    if (rest.length) return { ...s, markers: rest };
    const { markers: _m, ...without } = s;
    return without;
  }
  if (list.length >= MAX_MARKERS) return s;
  return { ...s, markers: [...list, { t }].sort((a, b) => a.t - b.t) };
}

/** Name (or un-name) and colour the marker at `t`; an empty name/colour removes that field. */
export function renameMarker(s: Story, t: number, patch: { name?: string; color?: string }): Story {
  const list = (s.markers ?? []).map(m => typeof m === "number" ? { t: m } : m);
  const i = list.findIndex(m => Math.abs(m.t - t) < FRAME / 2 + 1e-9);
  if (i < 0) return s;
  const name = (patch.name ?? "").replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);
  const m = { ...list[i] };
  if (name) m.name = name; else delete m.name;
  if (patch.color && /^#[0-9a-f]{6}$/i.test(patch.color)) m.color = patch.color; else if (patch.color === "") delete m.color;
  return { ...s, markers: list.map((x, j) => j === i ? m : x) };
}
/** The next (or previous) cut or marker after `time`: ↑ / ↓ jump between them. */
export function nextStop(s: Story, time: number, direction: 1 | -1) {
  const stops = [...new Set([0, ...shotStarts(s), duration(s), ...(s.markers ?? []).map(markerT)].map(round))].sort((a, b) => a - b);
  return direction > 0 ? stops.find(t => t > time + 1e-3) ?? duration(s) : [...stops].reverse().find(t => t < time - 1e-3) ?? 0;
}

/** A layer switched off stays in the montage but is not seen nor heard, in the preview and in the export. */
export function setClipOff(s: Story, id: string, off: boolean): Story {
  return { ...s, clips: (s.clips ?? []).map(c => {
    if (c.id !== id) return c;
    const { off: _o, ...rest } = c;
    return off ? { ...rest, off: true } : rest;
  }) };
}

type Pose = Omit<StudioClipKey, "t">;
/** The source time of a layer at timeline time `time` (animation steps follow the footage when the layer is trimmed). */
export const sourceTime = (c: StudioClip, time: number) => round(c.inPoint + (time - c.start) * (c.speed ?? 1));
/**
 * Add or change the animation step of a layer at timeline time `time`, with the given position, size or opacity.
 * The first step also records the layer's current values, so nothing jumps.
 */
export function setKey(s: Story, id: string, time: number, pose: Pose): Story {
  return { ...s, clips: (s.clips ?? []).map(c => {
    if (c.id !== id || c.kind !== "visual") return c;
    const t = Math.max(c.inPoint, Math.min(c.outPoint, sourceTime(c, time)));
    const keys = c.keys ?? [];
    const at = keys.findIndex(k => Math.abs(k.t - t) < FRAME / 2 + 1e-9);
    if (at < 0 && keys.length >= MAX_KEYS) return c;
    const now = clipPose(c, t);
    const key: StudioClipKey = at >= 0 ? { ...keys[at], ...pose } : { t: round(t), x: now.x, y: now.y, scale: now.scale, opacity: now.opacity, rotation: now.rotation, ...pose };
    const list = at >= 0 ? keys.map((k, i) => i === at ? key : k) : [...keys, key].sort((a, b) => a.t - b.t);
    return { ...c, keys: list };
  }) };
}
export function removeKey(s: Story, id: string, t: number): Story {
  return { ...s, clips: (s.clips ?? []).map(c => {
    if (c.id !== id || !c.keys) return c;
    const keys = c.keys.filter(k => Math.abs(k.t - t) >= 1e-6);
    if (keys.length) return { ...c, keys };
    // The last step goes: the layer keeps the values it had there.
    const { keys: _k, ...rest } = c, last = c.keys[0];
    return { ...rest, x: last.x ?? rest.x, y: last.y ?? rest.y, scale: last.scale ?? rest.scale, opacity: last.opacity ?? rest.opacity, rotation: last.rotation ?? rest.rotation };
  }) };
}

const VIDEO_FILE = /\.(?:mp4|webm|mov)$/i;
/**
 * « Extract the sound »: a sound track that plays the same passage of the video file of a picture layer, at the same
 * place on the timeline and at the same speed. The picture layer stays as it is. Returns null when the layer is not a
 * video, or when the film cannot take another layer.
 */
export function extractSound(s: Story, id: string): { story: Story; id: string } | null {
  const source = s.clips?.find(c => c.id === id);
  if (!source || source.kind !== "visual" || !VIDEO_FILE.test(source.path)) return null;
  const copy: StudioClip = { id: newUuid(), kind: "audio", name: source.name.slice(0, 100), path: source.path, start: source.start,
    inPoint: source.inPoint, outPoint: source.outPoint, ...(source.speed ? { speed: source.speed } : {}) };
  const next = { ...s, clips: [...(s.clips ?? []), copy] };
  return validStory(next) ? { story: next, id: copy.id } : null;
}
