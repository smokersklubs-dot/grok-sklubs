import { useEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent, type PointerEvent as ReactPointerEvent } from "react";
import { intlLocale, t as tr } from "../i18n";
import { duration, mediaUrl, type Story } from "../lib/studioStory";
import { beatTimes, moveItem, moveShot, shotStarts, snap, snapTargets, span, trimItem, type Edge, type Selection } from "../lib/studioTimelineOps";
import { hasSel, itemsIn, laneOf, markerT, renameMarker, selKey, toggleSel } from "../lib/studioTimelineEdit";
import { clock } from "../lib/studioClock";
import { timecode } from "../lib/studioTimecode";
import { StudioStrip, StudioWave } from "./StudioClipArt";
import { Icon, type IconName } from "./Icon";
import { usePhoneScroll } from "./useStudioPhoneTimeline";

/**
 * The studio's multi-track timeline: one track per kind of material (picture, layers, text, subtitles, voices, sounds,
 * music), each with its header (lock, show, sound). Drag the ruler to scrub, drag an item to move it (shots reorder),
 * drag the edges of the selected item to trim it, Shift-click or draw a box to select several, use the cutter to
 * split where you click; everything snaps to cuts, beats, markers and the playhead. Pointer events work the same with
 * a mouse, a pen or a finger: on touch an item is tapped once to select it, then dragged (so the tracks still scroll
 * by hand), and two fingers zoom. The edits themselves are the pure functions of lib/studioTimelineOps.ts and
 * lib/studioTimelineEdit.ts.
 */
type Tone = "picture" | "layer" | "type" | "caption" | "voice" | "audio";
type Art = { kind: "wave" | "strip"; path: string; from: number; to: number };
type Segment = { sel: Selection; start: number; end: number; text: string; thumb?: string; art?: Art; mark?: boolean; drag?: boolean; keys?: number[]; off?: boolean };
type Lane = { key: string; label: string; tone: Tone; icon: IconName; segments: Segment[]; toggle?: { on: boolean; kind: "eye" | "sound"; id?: string } };
type Drag = {
  id: number; mode: "scrub" | "move" | "trim" | "box"; sel?: Selection; edge?: Edge; x: number; y: number; base: Story;
  from?: { start: number; end: number }; moved: boolean; touch: boolean; preview?: Story; additive?: boolean; lane?: string;
};
/** What a gesture will do, shown before the mouse is let go: the item's former place, the snap line, a short tip. */
type Hint = { sel?: Selection; lane?: string; origin?: { start: number; end: number }; snap?: number; tip?: { at: number; text: string; top?: number }; junction?: number };
export type Tool = "select" | "razor";
/** The quick « + » buttons of the timeline (and of the phone's bottom bar). */
export type QuickAdd = "media" | "text" | "music" | "sound";
/** « Superposition », « Superposition 2 »…: the first of a kind needs no number. */
const nth = (label: string, i: number) => i ? label + " " + (i + 1) : label;
export const MEDIA_TYPE = "application/x-sklubot-studio-media";
/** A transition dragged from the shot panel onto the cut between two shots. */
export const TRANSITION_TYPE = "application/x-sklubot-studio-transition";

const fileName = (path: string) => (path.split("/").pop() || path).replace(/\.[a-z0-9]{2,4}$/i, "");
const isVideo = (path: string) => /\.(mp4|webm|mov)$/i.test(path);
const isImage = (path: string) => /\.(png|jpe?g|webp|gif)$/i.test(path);
const MIN_ZOOM = 1, MAX_ZOOM = 40;
const tickSteps = [.04, .1, .2, .5, 1, 2, 5, 10, 15, 30, 60];
const clampZoom = (z: number) => Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z));

function lanesOf(story: Story, bot: string): Lane[] {
  const starts = shotStarts(story);
  const shots: Segment[] = [], titles: Segment[] = [], voices: Segment[] = [];
  story.scenes.forEach((scene, i) => {
    const start = starts[i], end = start + scene.seconds, sel = { kind: "shot", index: i } as const;
    const what = scene.technique ? tr("studio.tl.drawing") : isVideo(scene.media) ? tr("studio.tl.film") : scene.media ? tr("studio.tl.photo") : "";
    shots.push({ sel, start, end, drag: true, mark: !!scene.transition && i > 0,
      text: tr("studio.tl.shot", { n: i + 1 }) + (what ? " · " + what : ""),
      thumb: isImage(scene.media) ? mediaUrl(bot, scene.media) : undefined,
      art: isVideo(scene.media) && !scene.technique ? { kind: "strip", path: scene.media, from: scene.mediaIn ?? 0, to: (scene.mediaIn ?? 0) + scene.seconds } : undefined });
    if (scene.text.trim()) titles.push({ sel, start, end, text: scene.text });
    if (scene.speech) voices.push({ sel, start, end, text: scene.speech.speaker, art: { kind: "wave", path: scene.speech.path, from: 0, to: scene.seconds } });
  });
  const lanes: Lane[] = [{ key: "shots", label: tr("studio.tl.video"), tone: "picture", icon: "film", segments: shots }];
  const clips = story.clips ?? [];
  clips.filter(c => c.kind === "visual").forEach((c, i) => lanes.push({ key: c.id, label: nth(tr("studio.tl.overlay"), i), tone: "layer", icon: "layers",
    toggle: { on: !c.off, kind: "eye", id: c.id },
    segments: [{ sel: { kind: "clip", id: c.id }, start: c.start, end: c.start + (c.outPoint - c.inPoint) / (c.speed ?? 1), text: c.name, drag: true, off: !!c.off,
      thumb: isImage(c.path) ? mediaUrl(bot, c.path) : undefined,
      art: isVideo(c.path) ? { kind: "strip", path: c.path, from: c.inPoint, to: c.outPoint } : undefined,
      keys: c.keys?.map(k => c.start + (k.t - c.inPoint) / (c.speed ?? 1)) }] }));
  if (titles.length || story.motion) lanes.push({ key: "titles", label: tr("studio.tl.text"), tone: "type", icon: "text", segments: [...titles,
    ...(story.motion ? [{ sel: { kind: "motion" } as const, start: story.motion.start, end: story.motion.end, drag: true, text: tr("studio.timelineMotion") + " · " + story.motion.title }] : [])] });
  if (story.captions?.length) lanes.push({ key: "captions", label: tr("studio.timelineCaptions"), tone: "caption", icon: "captions",
    segments: story.captions.map((c, index) => ({ sel: { kind: "caption", index }, start: c.start, end: c.end, text: c.text, drag: true })) });
  if (voices.length) lanes.push({ key: "voice", label: tr("studio.timelineVoice"), tone: "voice", icon: "mic", segments: voices });
  clips.filter(c => c.kind === "audio").forEach((c, i) => lanes.push({ key: c.id, label: nth(tr("studio.tl.sound"), i), tone: "audio", icon: "wave",
    toggle: { on: !c.off, kind: "sound", id: c.id },
    segments: [{ sel: { kind: "clip", id: c.id }, start: c.start, end: c.start + (c.outPoint - c.inPoint) / (c.speed ?? 1), text: c.name, drag: true, off: !!c.off,
      keys: c.levels?.filter(k => k.t >= c.inPoint && k.t <= c.outPoint).map(k => c.start + (k.t - c.inPoint) / (c.speed ?? 1)),
      art: { kind: "wave", path: c.path, from: c.inPoint, to: c.outPoint } }] }));
  const total = duration(story);
  if (story.audio && story.offset < total) lanes.push({ key: "music", label: tr("studio.timelineMusic"), tone: "audio", icon: "music",
    toggle: { on: !story.muted, kind: "sound" }, segments: [{
      sel: { kind: "music" }, start: story.offset, end: total, drag: true, off: story.muted, text: fileName(story.audio),
      art: { kind: "wave", path: story.audio, from: 0, to: total - story.offset } }] });
  return lanes;
}

export interface TimelineProps {
  story: Story; bot: string; time: number; selection: Selection[]; editable: boolean; playing: boolean;
  snapOn: boolean; ripple: boolean; tool: Tool; locked: string[];
  /** The phone layout: the playhead stays in the middle and the tracks scroll under it; no tools, a tap selects. */
  phone?: boolean;
  onSeek: (time: number) => void; onSelect: (list: Selection[]) => void;
  onPreview: (story: Story) => void; onCommit: (story: Story, before: Story) => void;
  onSplit: (sel?: Selection, time?: number) => void; onDelete: () => void;
  onSnap: (on: boolean) => void; onRipple: (on: boolean) => void; onTool: (tool: Tool) => void; onMarker: () => void;
  onLock: (lane: string) => void; onToggleTrack: (lane: string, id?: string) => void;
  onDropMedia: (path: string, tone: Tone | "", time: number) => void;
  onAdd?: (what: QuickAdd) => void;
  /** A transition dropped on the cut before shot `index`. */
  onTransition?: (index: number, transition: string) => void;
  /** Trims the selected item's start or end to the playhead (Q / W). */
  onTrim?: (edge: "start" | "end") => void;
}

export function StudioTimeline(p: TimelineProps) {
  const { story, bot, time, selection, editable, snapOn, locked, phone = false } = p;
  const tool: Tool = phone ? "select" : p.tool;
  const [zoom, setZoom] = useState(phone ? 3 : 1);
  const [guide, setGuide] = useState<number | null>(null);
  const [box, setBox] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [hint, setHint] = useState<Hint | null>(null);
  const content = useRef<HTMLDivElement>(null), scroller = useRef<HTMLDivElement>(null), heads = useRef<HTMLDivElement>(null), drag = useRef<Drag | null>(null);
  const total = duration(story);
  const percent = (s: number) => (100 * s / total) + "%";
  const lanes = useMemo(() => lanesOf(story, bot), [story, bot]);
  const beats = useMemo(() => beatTimes(story), [story]);
  const primary = selection.at(-1) ?? null;
  const isLocked = (sel: Selection) => locked.includes(laneOf(sel));
  // One time label per ~80px of track, whatever the screen width and zoom.
  const [width, setWidth] = useState(660);
  const [labelW, setLabelW] = useState(0);
  useEffect(() => {
    const el = scroller.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(() => {
      const labels = heads.current?.offsetWidth ?? 140;
      setLabelW(labels);
      setWidth(Math.max(120, (el.clientWidth || 800) - labels - (phone ? 0 : 12)));
    });
    watch.observe(el);
    return () => watch.disconnect();
  }, [phone]);
  const trackPx = width * zoom;
  const pxOf = (seconds: number) => seconds / total * trackPx;
  const labels = Math.max(2, Math.floor(trackPx / 84));
  const step = tickSteps.find(s => s >= total / labels) ?? 60;
  const ruler = Array.from({ length: Math.floor(total / step) + 1 }, (_, i) => i * step).filter(s => s <= total + 1e-6);
  // Keep the playhead in view while it plays (or steps) through a zoomed-in timeline.
  useEffect(() => {
    const boxEl = scroller.current, inner = content.current;
    if (!boxEl || !inner || zoom === 1 || drag.current || phone) return;
    const x = inner.offsetLeft + inner.offsetWidth * time / total;
    if (x < boxEl.scrollLeft + 80 || x > boxEl.scrollLeft + boxEl.clientWidth - 40)
      boxEl.scrollLeft = Math.max(0, x - boxEl.clientWidth * (p.playing ? 0.15 : 0.4));
  }, [time, zoom, total, p.playing]);
  /** Zoom around a point of the screen (the pointer, the fingers, or the playhead), keeping it where it is. */
  const zoomTo = (next: number, clientX?: number) => {
    const boxEl = scroller.current, inner = content.current;
    const z = clampZoom(next);
    // On a phone the playhead stays in the middle: the scroll follows the new width (usePhoneScroll).
    if (!boxEl || !inner || phone) { setZoom(z); return; }
    const r = inner.getBoundingClientRect();
    const anchorX = clientX ?? (r.left + r.width * time / total);
    const at = (anchorX - r.left) / r.width, screenX = anchorX - boxEl.getBoundingClientRect().left;
    setZoom(z);
    requestAnimationFrame(() => {
      const r2 = inner.getBoundingClientRect();
      boxEl.scrollLeft = Math.max(0, inner.offsetLeft + r2.width * at - screenX);
    });
  };
  const zoomRef = useRef(zoomTo);
  zoomRef.current = zoomTo;
  const zoomNow = useRef(zoom);
  zoomNow.current = zoom;
  // Ctrl/⌘ + wheel zooms (a plain wheel keeps scrolling); two fingers pinch. Native listeners: they must cancel scrolling.
  useEffect(() => {
    const boxEl = scroller.current;
    if (!boxEl) return;
    const wheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      zoomRef.current(zoomNow.current * (event.deltaY < 0 ? 1.25 : 0.8), event.clientX);
    };
    let pinch: { gap: number; zoom: number } | null = null;
    const gapOf = (e: TouchEvent) => Math.abs(e.touches[0].clientX - e.touches[1].clientX);
    const start = (e: TouchEvent) => { if (e.touches.length === 2) pinch = { gap: Math.max(20, gapOf(e)), zoom: zoomNow.current }; };
    const move = (e: TouchEvent) => {
      if (!pinch || e.touches.length !== 2) return;
      e.preventDefault();
      zoomRef.current(pinch.zoom * gapOf(e) / pinch.gap, (e.touches[0].clientX + e.touches[1].clientX) / 2);
    };
    const end = (e: TouchEvent) => { if (e.touches.length < 2) pinch = null; };
    boxEl.addEventListener("wheel", wheel, { passive: false });
    boxEl.addEventListener("touchstart", start, { passive: true });
    boxEl.addEventListener("touchmove", move, { passive: false });
    boxEl.addEventListener("touchend", end);
    return () => {
      boxEl.removeEventListener("wheel", wheel); boxEl.removeEventListener("touchstart", start);
      boxEl.removeEventListener("touchmove", move); boxEl.removeEventListener("touchend", end);
    };
  }, []);

  const secondsPerPx = () => total / Math.max(1, content.current?.getBoundingClientRect().width ?? 1);
  const timeAt = (clientX: number) => {
    const r = content.current!.getBoundingClientRect();
    return Math.max(0, Math.min(total, (clientX - r.left) / r.width * total));
  };
  const snapped = (t: number, except?: Selection) => snapOn
    ? snap(t, [...snapTargets(story, time, except), ...(story.markers ?? []).map(markerT)], 10 * secondsPerPx()) : t;
  const seconds = (n: number) => new Intl.NumberFormat(intlLocale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(n);
  const signed = (n: number) => (n > 0 ? "+" : n < 0 ? "−" : "") + seconds(Math.abs(n)) + " s";
  /** The cut nearest to a time (index of the shot it starts), within reach of the pointer. */
  const junctionAt = (t: number) => {
    const starts = shotStarts(story), reach = Math.max(0.4, 28 * secondsPerPx());
    let best = -1, gap = reach;
    starts.forEach((s, i) => { if (i > 0 && Math.abs(s - t) <= gap) { best = i; gap = Math.abs(s - t); } });
    return best;
  };
  const nearMarker = (story.markers ?? []).map(m => typeof m === "number" ? { t: m } : m).find(m => Math.abs(m.t - time) < 0.5);

  function down(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || drag.current) return;
    const target = event.target as HTMLElement;
    const seg = target.closest<HTMLElement>("[data-seg]");
    const touch = event.pointerType === "touch";
    const base = { id: event.pointerId, x: event.clientX, y: event.clientY, base: story, moved: false, touch };
    if (!seg) {
      if (phone) {
        // A tap on an empty spot lets go of the selection; dragging scrolls the film under the playhead.
        if (target.closest("[data-scrub]")) drag.current = { ...base, mode: "box" };
      } else if (target.closest(".studio-ruler")) {
        drag.current = { ...base, mode: "scrub" };
        event.currentTarget.setPointerCapture(event.pointerId);
        p.onSeek(snapped(timeAt(event.clientX)));
      } else if (target.closest("[data-scrub]")) {
        // An empty spot of a track: a click moves the playhead; with a mouse, a drag draws a selection box.
        drag.current = { ...base, mode: "box", additive: event.shiftKey || event.ctrlKey || event.metaKey };
        if (!touch) event.currentTarget.setPointerCapture(event.pointerId);
      }
      return;
    }
    const sel = JSON.parse(seg.dataset.seg!) as Selection;
    if (tool === "razor" && editable && !touch) {
      if (!isLocked(sel)) p.onSplit(sel, snapped(timeAt(event.clientX)));
      event.preventDefault();
      return;
    }
    const edge = target.closest<HTMLElement>("[data-edge]")?.dataset.edge as Edge | undefined;
    const chosen = hasSel(selection, sel);
    const draggable = editable && !isLocked(sel) && seg.dataset.drag === "1" && (!touch || chosen || !!edge);
    drag.current = { ...base, mode: edge ? "trim" : "move", sel, edge, from: span(story, sel) ?? undefined,
      additive: event.shiftKey || event.ctrlKey || event.metaKey, lane: seg.closest<HTMLElement>(".studio-lane")?.dataset.lane };
    if (draggable) { event.currentTarget.setPointerCapture(event.pointerId); event.preventDefault(); }
  }
  function move(event: ReactPointerEvent<HTMLDivElement>) {
    if (tool === "razor" && event.pointerType !== "touch" && content.current) setGuide(snapped(timeAt(event.clientX)));
    const d = drag.current;
    if (!d || d.id !== event.pointerId) return;
    if (d.mode === "scrub") { p.onSeek(snapped(timeAt(event.clientX))); return; }
    if (d.mode === "box") {
      if (d.touch || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
      const dx = event.clientX - d.x, dy = event.clientY - d.y;
      if (!d.moved && Math.hypot(dx, dy) < 5) return;
      d.moved = true;
      const r = content.current!.getBoundingClientRect();
      setBox({ x: Math.min(d.x, event.clientX) - r.left, y: Math.min(d.y, event.clientY) - r.top, w: Math.abs(dx), h: Math.abs(dy) });
      return;
    }
    if (!d.sel || !d.from || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const dx = event.clientX - d.x;
    if (!d.moved && Math.abs(dx) < (d.touch ? 8 : 4)) return;
    d.moved = true;
    const dt = dx * secondsPerPx();
    let next: Story;
    const shown: Hint = { sel: d.sel, lane: d.lane, origin: d.from };
    if (d.mode === "trim" && d.edge) {
      const edgeAt = d.edge === "start" ? d.from.start : d.from.end, raw = edgeAt + dt, at = snapped(raw, d.sel);
      next = trimItem(d.base, d.sel, d.edge, at - edgeAt);
      const now = span(next, d.sel);
      if (Math.abs(at - raw) > 1e-6) shown.snap = at;
      if (now) shown.tip = { at: d.edge === "start" ? now.start : now.end, text: tr("studio.tl.hintLength", { seconds: seconds(now.end - now.start) }) };
    } else if (d.sel.kind === "shot") {
      const at = timeAt(event.clientX), starts = shotStarts(d.base);
      const to = Math.min(Math.max(0, starts.findLastIndex(s => s <= at)), d.base.scenes.length - 1);
      next = moveShot(d.base, d.sel.index, to);
      shown.junction = to;
      shown.tip = { at: starts[to], text: tr("studio.tl.hintShot", { n: to + 1 }) };
    } else {
      const start = d.from.start + dt, length = d.from.end - d.from.start;
      const a = snapped(start, d.sel), b = snapped(start + length, d.sel) - length;
      const pick = Math.abs(a - start) <= Math.abs(b - start) && a !== start ? a : b !== start ? b : start;
      const delta = pick - d.from.start;
      // Every selected item that is not a shot moves together with the one being dragged.
      const group = hasSel(selection, d.sel) ? selection.filter(s => s.kind !== "shot" && !isLocked(s)) : [d.sel];
      next = group.reduce((acc, s) => moveItem(acc, s, delta), d.base);
      // What is shown is where the item really lands (a neighbour can stop it short of the pointer).
      const now = span(next, d.sel);
      if (now) {
        if (Math.abs(now.start - a) < 1e-6 && a !== start) shown.snap = a;
        else if (Math.abs(now.end - (b + length)) < 1e-6 && b !== start) shown.snap = b + length;
        shown.tip = { at: now.start, text: signed(now.start - d.from.start) };
      }
    }
    d.preview = next;
    // The tip sits just above the track being worked on.
    const row = content.current?.querySelector<HTMLElement>(`.studio-lane[data-lane="${CSS.escape(d.lane ?? "")}"]`);
    if (shown.tip && row) shown.tip.top = Math.max(0, row.offsetTop - 20);
    setHint(shown);
    p.onPreview(next);
  }
  function up(event: ReactPointerEvent<HTMLDivElement>, cancelled = false) {
    const d = drag.current;
    if (!d || d.id !== event.pointerId) return;
    drag.current = null;
    setHint(null);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    if (d.mode === "scrub") return;
    if (d.mode === "box") {
      setBox(null);
      if (cancelled) return;
      if (!d.moved) {
        if (phone) { if (Math.hypot(event.clientX - d.x, event.clientY - d.y) < 8) p.onSelect([]); return; }
        p.onSeek(snapped(timeAt(event.clientX))); if (!d.additive) p.onSelect([]); return;
      }
      const top = Math.min(d.y, event.clientY), bottom = Math.max(d.y, event.clientY);
      const rows = [...content.current!.querySelectorAll<HTMLElement>(".studio-lane")].filter(el => {
        const b = el.getBoundingClientRect(); return b.bottom > top && b.top < bottom;
      }).map(el => el.dataset.lane);
      const candidates = lanes.filter(l => rows.includes(l.key)).flatMap(l => l.segments.map(s => s.sel))
        .filter((s, i, all) => all.findIndex(o => selKey(o) === selKey(s)) === i);
      const picked = itemsIn(story, candidates, timeAt(Math.min(d.x, event.clientX)), timeAt(Math.max(d.x, event.clientX)));
      p.onSelect(d.additive ? [...selection, ...picked.filter(s => !hasSel(selection, s))] : picked);
      return;
    }
    if (cancelled) { if (d.preview) p.onPreview(d.base); return; }
    if (d.moved && d.preview && d.sel) {
      p.onCommit(d.preview, d.base);
      if (d.sel.kind === "shot" && d.mode === "move") {
        const index = d.preview.scenes.indexOf(d.base.scenes[d.sel.index]);
        p.onSelect([{ kind: "shot", index }]);
        p.onSeek(shotStarts(d.preview)[index]);
      }
      return;
    }
    if (d.sel && !d.moved) {
      if (d.additive) { p.onSelect(toggleSel(selection, d.sel)); return; }
      if (phone && Math.hypot(event.clientX - d.x, event.clientY - d.y) >= 8) return; // it was a scroll, not a tap
      p.onSelect([d.sel]);
      const at = timeAt(event.clientX), where = span(story, d.sel);
      // On a phone the playhead stays where it is (the timeline does not jump under the finger), unless a shot is tapped
      // away from it: the shot settings follow the playhead, so the film then scrolls to the start of that shot.
      if (phone) { if (where && d.sel.kind === "shot" && (time < where.start || time >= where.end)) p.onSeek(where.start); return; }
      if (where) p.onSeek(at >= where.start && at < where.end ? at : where.start);
    }
  }
  function drop(event: DragEvent<HTMLDivElement>) {
    if (event.dataTransfer.types.includes(TRANSITION_TYPE)) {
      const transition = event.dataTransfer.getData(TRANSITION_TYPE), index = junctionAt(timeAt(event.clientX));
      setHint(null);
      if (editable && index > 0 && p.onTransition) { event.preventDefault(); p.onTransition(index, transition); }
      return;
    }
    const path = event.dataTransfer.getData(MEDIA_TYPE);
    if (!path || !editable) return;
    event.preventDefault();
    const lane = (event.target as HTMLElement).closest<HTMLElement>(".studio-lane");
    const tone = (lane?.dataset.tone ?? "") as Tone | "";
    p.onDropMedia(path, tone, snapped(timeAt(event.clientX)));
  }
  const zoomSlider = Math.log(zoom) / Math.log(MAX_ZOOM) * 100;
  const selectedText = primary && lanes.flatMap(l => l.segments).find(s => selKey(s.sel) === selKey(primary))?.text;
  const keys = (label: string, key: string) => label + " (" + key + ")";
  const scrolled = usePhoneScroll(scroller, phone, time, total, trackPx, p.onSeek);
  const half = phone ? width / 2 : 0;
  // On a phone an empty sound or text track shows a tappable ghost lane, as the editors people know do.
  const ghosts: { what: QuickAdd; tone: string; icon: "wave" | "text"; label: "studio.tl.ghostSound" | "studio.tl.ghostText" }[] = [];
  if (phone && editable && p.onAdd) {
    if (!lanes.some(l => l.tone === "audio")) ghosts.push({ what: "sound", tone: "audio", icon: "wave", label: "studio.tl.ghostSound" });
    if (!lanes.some(l => l.tone === "type")) ghosts.push({ what: "text", tone: "type", icon: "text", label: "studio.tl.ghostText" });
  }
  return <section className={"studio-timeline" + (tool === "razor" ? " is-razor" : "") + (phone ? " is-phone-timeline" : "")} aria-label={tr("studio.timelineTracks")}>
    {!phone && <div className="studio-timeline-bar" role="toolbar" aria-label={tr("studio.tl.tools")}>
      {editable && <>
        <div className="studio-tool-group" role="radiogroup" aria-label={tr("studio.tl.toolMode")}>
          <button type="button" className="studio-tool" role="radio" aria-checked={tool === "select"} onClick={() => p.onTool("select")}
            aria-label={tr("studio.tl.selectTool")} title={keys(tr("studio.tl.selectTool"), "V")}><Icon name="cursor" size={18} /></button>
          <button type="button" className="studio-tool" role="radio" aria-checked={tool === "razor"} onClick={() => p.onTool("razor")}
            aria-label={tr("studio.tl.razorTool")} title={keys(tr("studio.tl.razorTool"), "C")}><Icon name="razor" size={18} /></button>
        </div>
        <div className="studio-tool-group">
          <button type="button" className="studio-tool" onClick={() => p.onTrim?.("start")} disabled={!primary} aria-label={tr("studio.help.trimStart")} title={keys(tr("studio.help.trimStart"), "Q")}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden="true"><path d="M8 4v16M12 8h8M12 16h8" /></svg></button>
          <button type="button" className="studio-tool" onClick={() => p.onTrim?.("end")} disabled={!primary} aria-label={tr("studio.help.trimEnd")} title={keys(tr("studio.help.trimEnd"), "W")}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden="true"><path d="M16 4v16M4 8h8M4 16h8" /></svg></button>
          <button type="button" className="studio-tool" onClick={p.onDelete} disabled={!selection.length} aria-label={tr("studio.tl.delete")} title={keys(tr("studio.tl.delete"), tr("studio.key.delete"))}><Icon name="trash" size={18} /></button>
        </div>
        <div className="studio-tool-group">
          <button type="button" className="studio-tool" aria-pressed={p.ripple} onClick={() => p.onRipple(!p.ripple)} aria-label={tr("studio.tl.ripple")} title={tr("studio.tl.rippleHint")}><Icon name="ripple" size={18} /></button>
          <button type="button" className="studio-tool" aria-pressed={snapOn} onClick={() => p.onSnap(!snapOn)} aria-label={tr("studio.tl.snap")} title={keys(tr("studio.tl.snap"), "N")}><Icon name="magnet" size={18} /></button>
          <button type="button" className="studio-tool" onClick={p.onMarker} aria-label={tr("studio.tl.marker")} title={keys(tr("studio.tl.marker"), "M")}><Icon name="marker" size={18} /></button>
          {nearMarker && <>
            <input key={"n" + nearMarker.t} className="input input-small studio-marker-name" defaultValue={nearMarker.name ?? ""}
              placeholder={tr("studio.tl.markerName")} aria-label={tr("studio.tl.markerName")} maxLength={60}
              onBlur={e => p.onCommit(renameMarker(story, nearMarker.t, { name: e.target.value }), story)} />
            <input type="color" className="studio-marker-color" value={nearMarker.color ?? "#8ab9ea"} aria-label={tr("studio.tl.markerColor")}
              onChange={e => p.onCommit(renameMarker(story, nearMarker.t, { color: e.target.value }), story)} />
          </>}
        </div>
      </>}
      <span className="studio-tool-gap" aria-hidden="true" />
      <div className="studio-tool-group studio-zoom">
        <button type="button" className="studio-tool" onClick={() => zoomTo(zoom / 1.5)} disabled={zoom <= MIN_ZOOM} aria-label={tr("studio.tl.zoomOut")} title={tr("studio.tl.zoomOut")}><Icon name="zoomOut" size={18} /></button>
        <input type="range" className="studio-zoom-range" min="0" max="100" step="1" value={Math.round(zoomSlider)} aria-label={tr("studio.tl.zoom")}
          aria-valuetext={Math.round(zoom * 100) + " %"} onChange={e => zoomTo(Math.pow(MAX_ZOOM, e.target.valueAsNumber / 100))} />
        <button type="button" className="studio-tool" onClick={() => zoomTo(zoom * 1.5)} disabled={zoom >= MAX_ZOOM} aria-label={tr("studio.tl.zoomIn")} title={tr("studio.tl.zoomIn")}><Icon name="zoomIn" size={18} /></button>
        <button type="button" className="studio-tool studio-fit" onClick={() => zoomTo(1)} disabled={zoom === 1} title={tr("studio.tl.fit")}>{tr("studio.tl.showAll")}</button>
      </div>
    </div>}
    <div className="studio-timeline-body">
    <div className="studio-timeline-scroll" ref={scroller} onScroll={phone ? scrolled : undefined}>
      <div className="studio-timeline-grid" style={phone ? { gridTemplateColumns: `auto ${half}px ${trackPx}px ${half}px` } : undefined}>
        <div className="studio-lane-labels" ref={heads}>
          <span className="studio-ruler-label" />
          {lanes.map(lane => {
            const lockedLane = locked.includes(lane.key);
            return <div key={lane.key} className={"studio-lane-label studio-tone-" + lane.tone + (lockedLane ? " is-locked" : "")} title={lane.label}>
              <Icon name={lane.icon} size={phone ? 18 : 15} />
              <span className="studio-lane-name">{lane.label}</span>
              {editable && !phone && <span className="studio-track-btns">
                {lane.toggle && <button type="button" className="studio-track-btn" aria-pressed={!lane.toggle.on} disabled={lockedLane}
                  aria-label={tr(lane.toggle.kind === "eye" ? "studio.tl.hideTrack" : "studio.tl.muteTrack", { name: lane.label })}
                  title={tr(lane.toggle.kind === "eye" ? "studio.tl.hideTrackShort" : "studio.tl.muteTrackShort")}
                  onClick={() => p.onToggleTrack(lane.key, lane.toggle!.id)}>
                  <Icon name={lane.toggle.kind === "eye" ? (lane.toggle.on ? "eye" : "eyeOff") : (lane.toggle.on ? "volume" : "volumeOff")} size={15} />
                </button>}
                <button type="button" className="studio-track-btn studio-track-lock" aria-pressed={lockedLane}
                  aria-label={tr("studio.tl.lockTrack", { name: lane.label })} title={tr("studio.tl.lockTrackShort")}
                  onClick={() => p.onLock(lane.key)}><Icon name={lockedLane ? "lock" : "unlock"} size={15} /></button>
              </span>}
            </div>;
          })}
          {ghosts.map(g => <div key={g.what} className={"studio-lane-label is-ghost studio-tone-" + g.tone}><Icon name={g.icon} size={18} /></div>)}
        </div>
        {phone && <span className="studio-phone-pad" aria-hidden="true" />}
        <div className="studio-timeline-content" ref={content} style={{ width: trackPx + "px" }}
          onPointerDown={down} onPointerMove={move} onPointerUp={e => up(e)} onPointerCancel={e => up(e, true)}
          onPointerLeave={() => setGuide(null)}
          onDragOver={e => {
            if (editable && p.onTransition && e.dataTransfer.types.includes(TRANSITION_TYPE)) {
              const index = junctionAt(timeAt(e.clientX));
              if (index > 0) {
                e.preventDefault(); e.dataTransfer.dropEffect = "copy";
                const at = shotStarts(story)[index];
                const row = content.current?.querySelector<HTMLElement>('.studio-lane[data-lane="shots"]');
                if (hint?.junction !== index) setHint({ junction: index, tip: { at, text: tr("studio.tl.hintTransition"), top: row ? Math.max(0, row.offsetTop - 20) : undefined } });
              } else if (hint) setHint(null);
              return;
            }
            if (editable && e.dataTransfer.types.includes(MEDIA_TYPE)) { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; }
          }}
          onDragLeave={e => { if (hint?.junction !== undefined && !e.currentTarget.contains(e.relatedTarget as Node | null)) setHint(null); }}
          onDrop={drop}>
          <div className="studio-ruler">
            {ruler.map(s => <span key={s} className="studio-tick" style={{ left: percent(s) }}>{clock(s, step < 1)}</span>)}
            {beats.map(b => <i key={b} className="studio-beat" style={{ left: percent(b) }} />)}
            {(story.markers ?? []).map(m => { const mk = typeof m === "number" ? { t: m } : m; return <i key={"m" + mk.t} className="studio-marker" style={{ left: percent(mk.t), ...(mk.color ? { background: mk.color } : {}) }} title={mk.name ? `${mk.name} · ${clock(mk.t, true)}` : tr("studio.tl.markerAt", { time: clock(mk.t, true) })} />; })}
          </div>
          {lanes.map(lane => <div key={lane.key} className={"studio-lane studio-tone-" + lane.tone + (locked.includes(lane.key) ? " is-locked" : "")}
            role="group" aria-label={lane.label} data-scrub="1" data-lane={lane.key} data-tone={lane.tone}
            style={{ backgroundSize: percent(step) + " 100%" }}>
            {lane.segments.map((seg, i) => {
              const chosen = hasSel(selection, seg.sel) && (lane.key === "shots" || seg.sel.kind !== "shot");
              const px = pxOf(seg.end - seg.start);
              const lifted = !!hint?.sel && selKey(hint.sel) === selKey(seg.sel) && (lane.key === hint.lane);
              return <div key={i} className={"studio-seg" + (chosen ? " is-selected" : "") + (seg.thumb ? " has-thumb" : "") + (seg.off ? " is-off" : "") + (lifted ? " is-dragging" : "")}
                data-seg={JSON.stringify(seg.sel)} data-drag={seg.drag ? "1" : "0"}
                style={{ left: percent(seg.start), width: percent(seg.end - seg.start), ...(seg.thumb ? { "--thumb": `url("${seg.thumb}")` } : {}) } as CSSProperties}>
                <button type="button" className="studio-seg-body" aria-pressed={chosen}
                  aria-label={seg.text + " · " + clock(seg.start, true) + " – " + clock(seg.end, true)} title={timecode(seg.start) + " – " + timecode(seg.end)}
                  onKeyDown={event => {
                    if (event.key !== "Enter" && event.key !== " ") return;
                    event.preventDefault(); event.stopPropagation();
                    p.onSelect(event.shiftKey ? toggleSel(selection, seg.sel) : [seg.sel]); p.onSeek(seg.start);
                  }}>
                  {seg.art?.kind === "strip" && <StudioStrip bot={bot} path={seg.art.path} from={seg.art.from} to={seg.art.to} width={px} />}
                  {seg.art?.kind === "wave" && <StudioWave bot={bot} path={seg.art.path} from={seg.art.from} to={seg.art.to} width={px} />}
                  {seg.mark && <span className="studio-seg-mark" aria-hidden="true" />}<span className="studio-seg-text">{seg.text}</span>
                </button>
                {seg.keys?.map(k => <i key={k} className="studio-seg-key" aria-hidden="true" style={{ left: (100 * (k - seg.start) / (seg.end - seg.start)) + "%" }} />)}
                {chosen && editable && seg.drag && !locked.includes(lane.key) && selection.length === 1 && <>
                  <span className="studio-seg-edge is-start" data-edge="start" role="presentation" title={tr("studio.tl.trimStart")} />
                  <span className="studio-seg-edge is-end" data-edge="end" role="presentation" title={tr("studio.tl.trimEnd")} />
                </>}
              </div>;
            })}
            {hint?.origin && hint.lane === lane.key && <div className="studio-seg-origin" aria-hidden="true"
              style={{ left: percent(hint.origin.start), width: percent(hint.origin.end - hint.origin.start) }} />}
            {hint?.junction !== undefined && lane.key === "shots" && <div className="studio-junction" aria-hidden="true"
              style={{ left: percent(shotStarts(story)[hint.junction]) }} />}
          </div>)}
          {ghosts.map(g => <div key={g.what} className={"studio-lane studio-lane-ghost studio-tone-" + g.tone}>
            <button type="button" className="studio-ghost-add" data-ghost={g.what} onPointerDown={e => e.stopPropagation()} onPointerUp={e => e.stopPropagation()}
              onClick={() => p.onAdd?.(g.what)}><Icon name="plus" size={16} /><span>{tr(g.label)}</span></button>
          </div>)}
          {!lanes.some(l => l.tone === "audio") && editable && !phone && <div className="studio-lane studio-lane-drop studio-tone-audio" data-scrub="1" data-lane="" data-tone="audio">
            <span>{tr("studio.tl.dropSound")}</span>
          </div>}
          {box && <div className="studio-box" style={{ left: box.x, top: box.y, width: box.w, height: box.h }} aria-hidden="true" />}
          {guide !== null && tool === "razor" && <div className="studio-razor-guide" aria-hidden="true" style={{ left: percent(guide) }}>
            <span className="studio-drag-tip is-razor">{tr("studio.tl.hintSplit", { time: clock(guide, true) })}</span></div>}
          {hint?.snap !== undefined && <div className="studio-snap-line" aria-hidden="true" style={{ left: percent(hint.snap) }}>
            <span>{tr("studio.tl.hintSnap", { time: clock(hint.snap, true) })}</span></div>}
          {hint?.tip && <span className="studio-drag-tip" role="status" style={{ left: percent(hint.tip.at), ...(hint.tip.top !== undefined ? { top: hint.tip.top } : {}) }}>{hint.tip.text}</span>}
          {!phone && <div className="studio-playhead" aria-hidden="true" style={{ left: percent(Math.min(time, total)) }} />}
        </div>
        {phone && <span className="studio-phone-pad" aria-hidden="true" />}
      </div>
    </div>
    {phone && <div className="studio-playhead studio-playhead-fixed" aria-hidden="true"
      style={{ left: labelW + half + "px" }} />}
    </div>
    {!phone && selection.length > 0 && <p className="studio-timeline-foot" role="status">
      {selection.length > 1 ? <span className="studio-timeline-sel">{tr("studio.tl.selectedMany", { count: selection.length })}</span>
        : selectedText ? <span className="studio-timeline-sel">{tr("studio.tl.selected", { name: selectedText })}</span> : null}
    </p>}
  </section>;
}
