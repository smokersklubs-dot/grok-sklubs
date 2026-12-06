import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import { t as tr } from "../i18n";
import { duration, mediaUrl, type Story } from "../lib/studioStory";
import { beatTimes, moveItem, moveShot, shotStarts, snap, snapTargets, span, trimItem, type Edge, type Selection } from "../lib/studioTimelineOps";
import { Icon } from "./Icon";

/**
 * The studio's multi-track timeline: one lane per kind of material (picture, layers, text, subtitles, voices, sounds,
 * music). Drag the ruler to scrub, drag an item to move it (shots reorder), drag the edges of the selected item to
 * trim it; everything snaps to cuts, beats and the playhead. Pointer events work the same with a mouse, a pen or a
 * finger: on touch an item is tapped once to select it, then dragged (so the lanes still scroll by hand).
 * The edits themselves are the pure functions of lib/studioTimelineOps.ts.
 */
type Tone = "picture" | "layer" | "type" | "caption" | "voice" | "audio";
type Segment = { sel: Selection; start: number; end: number; text: string; thumb?: string; mark?: boolean; drag?: boolean };
type Lane = { key: string; label: string; tone: Tone; segments: Segment[] };
type Drag = {
  id: number; mode: "scrub" | "move" | "trim"; sel?: Selection; edge?: Edge; x: number; base: Story;
  from?: { start: number; end: number }; moved: boolean; touch: boolean; preview?: Story;
};

const clock = (s: number) => {
  const ticks = Math.round(Math.max(0, s) * 10);
  return Math.floor(ticks / 600) + ":" + String(Math.floor(ticks / 10) % 60).padStart(2, "0") + "." + ticks % 10;
};
const fileName = (path: string) => (path.split("/").pop() || path).replace(/\.[a-z0-9]{2,4}$/i, "");
const same = (a?: Selection | null, b?: Selection | null) => !!a && !!b && JSON.stringify(a) === JSON.stringify(b);
const ZOOMS = [1, 1.5, 2, 3, 4, 6, 8, 12, 16];
const tickSteps = [.1, .2, .5, 1, 2, 5, 10, 15, 30, 60];

function lanesOf(story: Story, bot: string): Lane[] {
  const starts = shotStarts(story);
  const shots: Segment[] = [], titles: Segment[] = [], voices: Segment[] = [];
  story.scenes.forEach((scene, i) => {
    const start = starts[i], end = start + scene.seconds, sel = { kind: "shot", index: i } as const;
    const what = scene.technique ? tr("studio.tl.drawing") : /\.(mp4|webm|mov)$/i.test(scene.media) ? tr("studio.tl.film")
      : scene.media ? tr("studio.tl.photo") : "";
    shots.push({ sel, start, end, drag: true, mark: !!scene.transition && i > 0,
      text: tr("studio.tl.shot", { n: i + 1 }) + (what ? " · " + what : ""),
      thumb: /\.(png|jpe?g|webp|gif)$/i.test(scene.media) ? mediaUrl(bot, scene.media) : undefined });
    if (scene.text.trim()) titles.push({ sel, start, end, text: scene.text });
    if (scene.speech) voices.push({ sel, start, end, text: scene.speech.speaker });
  });
  const lanes: Lane[] = [{ key: "shots", label: tr("studio.tl.video"), tone: "picture", segments: shots }];
  const clips = story.clips ?? [];
  clips.filter(c => c.kind === "visual").forEach((c, i) => lanes.push({ key: c.id, label: tr("studio.tl.layer") + " " + (i + 1), tone: "layer",
    segments: [{ sel: { kind: "clip", id: c.id }, start: c.start, end: c.start + c.outPoint - c.inPoint, text: c.name, drag: true,
      thumb: /\.(png|jpe?g|webp|gif)$/i.test(c.path) ? mediaUrl(bot, c.path) : undefined }] }));
  if (titles.length || story.motion) lanes.push({ key: "titles", label: tr("studio.tl.text"), tone: "type", segments: [...titles,
    ...(story.motion ? [{ sel: { kind: "motion" } as const, start: story.motion.start, end: story.motion.end, drag: true, text: tr("studio.timelineMotion") + " · " + story.motion.title }] : [])] });
  if (story.captions?.length) lanes.push({ key: "captions", label: tr("studio.timelineCaptions"), tone: "caption",
    segments: story.captions.map((c, index) => ({ sel: { kind: "caption", index }, start: c.start, end: c.end, text: c.text, drag: true })) });
  if (voices.length) lanes.push({ key: "voice", label: tr("studio.timelineVoice"), tone: "voice", segments: voices });
  clips.filter(c => c.kind === "audio").forEach((c, i) => lanes.push({ key: c.id, label: tr("studio.tl.sound") + " " + (i + 1), tone: "audio",
    segments: [{ sel: { kind: "clip", id: c.id }, start: c.start, end: c.start + c.outPoint - c.inPoint, text: c.name, drag: true }] }));
  const total = duration(story);
  if (story.audio && story.offset < total) lanes.push({ key: "music", label: tr("studio.timelineMusic"), tone: "audio", segments: [{
    sel: { kind: "music" }, start: story.offset, end: total, drag: true,
    text: story.muted ? tr("studio.timelineMuted", { name: fileName(story.audio) }) : fileName(story.audio) }] });
  return lanes;
}

export function StudioTimeline({ story, bot, time, selection, editable, canUndo, canRedo, snapOn,
  onSeek, onSelect, onPreview, onCommit, onUndo, onRedo, onSplit, onDelete, onSnap }: {
  story: Story; bot: string; time: number; selection: Selection | null; editable: boolean;
  canUndo: boolean; canRedo: boolean; snapOn: boolean;
  onSeek: (time: number) => void; onSelect: (sel: Selection) => void;
  onPreview: (story: Story) => void; onCommit: (story: Story, before: Story) => void;
  onUndo: () => void; onRedo: () => void; onSplit: () => void; onDelete: () => void; onSnap: (on: boolean) => void;
}) {
  const [zoom, setZoom] = useState(1);
  const content = useRef<HTMLDivElement>(null), scroller = useRef<HTMLDivElement>(null), drag = useRef<Drag | null>(null);
  const total = duration(story);
  const percent = (s: number) => (100 * s / total) + "%";
  const lanes = lanesOf(story, bot);
  const beats = beatTimes(story);
  // One time label per ~76px of track, whatever the screen width and zoom.
  const [width, setWidth] = useState(800);
  useEffect(() => {
    const el = scroller.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(() => setWidth(el.clientWidth || 800));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  const labels = Math.max(2, Math.floor(width * zoom / 76));
  const step = tickSteps.find(s => s >= total / labels) ?? 60;
  const ruler = Array.from({ length: Math.floor(total / step) + 1 }, (_, i) => i * step).filter(s => s <= total + 1e-6);
  // Keep the playhead in view while it plays through a zoomed-in timeline.
  useEffect(() => {
    const box = scroller.current, inner = content.current;
    if (!box || !inner || zoom === 1 || drag.current) return;
    const x = inner.offsetLeft + inner.offsetWidth * time / total;
    if (x < box.scrollLeft + 80 || x > box.scrollLeft + box.clientWidth - 40) box.scrollLeft = Math.max(0, x - box.clientWidth * 0.3);
  }, [time, zoom, total]);
  // Ctrl/⌘ + wheel zooms (a plain wheel keeps scrolling); React's onWheel is passive, so it is attached here.
  useEffect(() => {
    const box = scroller.current;
    if (!box) return;
    const wheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      setZoom(z => ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, ZOOMS.indexOf(z) + (event.deltaY < 0 ? 1 : -1)))]);
    };
    box.addEventListener("wheel", wheel, { passive: false });
    return () => box.removeEventListener("wheel", wheel);
  }, []);

  const secondsPerPx = () => total / Math.max(1, content.current?.getBoundingClientRect().width ?? 1);
  const timeAt = (clientX: number) => {
    const r = content.current!.getBoundingClientRect();
    return Math.max(0, Math.min(total, (clientX - r.left) / r.width * total));
  };
  const snapped = (t: number, except?: Selection) => snapOn ? snap(t, snapTargets(story, time, except), 10 * secondsPerPx()) : t;

  function down(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || drag.current) return;
    const target = event.target as HTMLElement;
    const seg = target.closest<HTMLElement>("[data-seg]");
    const touch = event.pointerType === "touch";
    if (!seg) {
      if (!target.closest("[data-scrub]")) return;
      drag.current = { id: event.pointerId, mode: "scrub", x: event.clientX, base: story, moved: false, touch };
      event.currentTarget.setPointerCapture(event.pointerId);
      onSeek(snapped(timeAt(event.clientX)));
      return;
    }
    const sel = JSON.parse(seg.dataset.seg!) as Selection;
    const edge = target.closest<HTMLElement>("[data-edge]")?.dataset.edge as Edge | undefined;
    const draggable = editable && seg.dataset.drag === "1" && (!touch || same(sel, selection) || !!edge);
    drag.current = { id: event.pointerId, mode: edge ? "trim" : "move", sel, edge, x: event.clientX, base: story,
      from: span(story, sel) ?? undefined, moved: false, touch };
    if (draggable) { event.currentTarget.setPointerCapture(event.pointerId); event.preventDefault(); }
  }
  function move(event: ReactPointerEvent<HTMLDivElement>) {
    const d = drag.current;
    if (!d || d.id !== event.pointerId) return;
    if (d.mode === "scrub") { if (!d.sel) onSeek(snapped(timeAt(event.clientX))); return; }
    if (!d.sel || !d.from || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const dx = event.clientX - d.x;
    if (!d.moved && Math.abs(dx) < (d.touch ? 8 : 4)) return;
    d.moved = true;
    const dt = dx * secondsPerPx();
    let next: Story;
    if (d.mode === "trim" && d.edge) {
      const edgeAt = d.edge === "start" ? d.from.start : d.from.end;
      next = trimItem(d.base, d.sel, d.edge, snapped(edgeAt + dt, d.sel) - edgeAt);
    } else if (d.sel.kind === "shot") {
      const at = timeAt(event.clientX), starts = shotStarts(d.base);
      const to = Math.max(0, starts.findLastIndex(s => s <= at));
      next = moveShot(d.base, d.sel.index, Math.min(to, d.base.scenes.length - 1));
    } else {
      const start = d.from.start + dt, length = d.from.end - d.from.start;
      const a = snapped(start, d.sel), b = snapped(start + length, d.sel) - length;
      const pick = Math.abs(a - start) <= Math.abs(b - start) && a !== start ? a : b !== start ? b : start;
      next = moveItem(d.base, d.sel, pick - d.from.start);
    }
    d.preview = next;
    onPreview(next);
  }
  function up(event: ReactPointerEvent<HTMLDivElement>, cancelled = false) {
    const d = drag.current;
    if (!d || d.id !== event.pointerId) return;
    drag.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    if (d.mode === "scrub" && !d.sel) return;
    if (cancelled) { if (d.preview) onPreview(d.base); return; }
    if (d.moved && d.preview && d.sel) {
      onCommit(d.preview, d.base);
      if (d.sel.kind === "shot" && d.mode === "move") {
        const index = d.preview.scenes.indexOf(d.base.scenes[d.sel.index]);
        onSelect({ kind: "shot", index });
        onSeek(shotStarts(d.preview)[index]);
      }
      return;
    }
    if (d.sel && !d.moved) {
      onSelect(d.sel);
      const at = timeAt(event.clientX), where = span(story, d.sel);
      if (where) onSeek(at >= where.start && at < where.end ? at : where.start);
    }
  }
  const zoomBy = (delta: number) => setZoom(z => ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, ZOOMS.indexOf(z) + delta))]);
  const selectedText = selection && lanes.flatMap(l => l.segments).find(s => same(s.sel, selection))?.text;
  return <section className="studio-timeline" aria-label={tr("studio.timelineTracks")}>
    <div className="studio-timeline-bar">
      {editable && <div className="studio-tool-group">
        <button type="button" className="studio-tool" onClick={onUndo} disabled={!canUndo} aria-label={tr("studio.tl.undo")} title={tr("studio.tl.undo") + " (Ctrl+Z)"}><Icon name="undo" size={18} /></button>
        <button type="button" className="studio-tool" onClick={onRedo} disabled={!canRedo} aria-label={tr("studio.tl.redo")} title={tr("studio.tl.redo") + " (Ctrl+Shift+Z)"}><Icon name="redo" size={18} /></button>
        <button type="button" className="studio-tool" onClick={onSplit} disabled={!selection} aria-label={tr("studio.tl.split")} title={tr("studio.tl.split") + " (S)"}><Icon name="scissors" size={18} /></button>
        <button type="button" className="studio-tool" onClick={onDelete} disabled={!selection} aria-label={tr("studio.tl.delete")} title={tr("studio.tl.delete")}><Icon name="trash" size={18} /></button>
        <button type="button" className="studio-tool" aria-pressed={snapOn} onClick={() => onSnap(!snapOn)} aria-label={tr("studio.tl.snap")} title={tr("studio.tl.snap")}><Icon name="magnet" size={18} /></button>
      </div>}
      <span className="studio-timeline-clock" aria-live="off">{clock(time)} <span>/ {clock(total)}</span></span>
      <div className="studio-tool-group">
        <button type="button" className="studio-tool" onClick={() => zoomBy(-1)} disabled={zoom === 1} aria-label={tr("studio.tl.zoomOut")} title={tr("studio.tl.zoomOut")}><Icon name="zoomOut" size={18} /></button>
        <button type="button" className="studio-tool" onClick={() => zoomBy(1)} disabled={zoom === ZOOMS.at(-1)} aria-label={tr("studio.tl.zoomIn")} title={tr("studio.tl.zoomIn")}><Icon name="zoomIn" size={18} /></button>
      </div>
    </div>
    <div className="studio-timeline-scroll" ref={scroller}>
      <div className="studio-timeline-grid">
        <div className="studio-lane-labels" aria-hidden="true">
          <span className="studio-ruler-label" />
          {lanes.map(lane => <span key={lane.key} className={"studio-lane-label studio-tone-" + lane.tone}>{lane.label}</span>)}
        </div>
        <div className="studio-timeline-content" ref={content} style={{ width: (100 * zoom) + "%" }}
          onPointerDown={down} onPointerMove={move} onPointerUp={e => up(e)} onPointerCancel={e => up(e, true)}>
          <div className="studio-ruler" data-scrub="1">
            {ruler.map(s => <span key={s} className="studio-tick" style={{ left: percent(s) }}>{clock(s)}</span>)}
            {beats.map(b => <i key={b} className="studio-beat" style={{ left: percent(b) }} />)}
          </div>
          {lanes.map(lane => <div key={lane.key} className={"studio-lane studio-tone-" + lane.tone} role="group" aria-label={lane.label}
            data-scrub="1" style={{ backgroundSize: percent(step) + " 100%" }}>
            {lane.segments.map((seg, i) => {
              const chosen = same(seg.sel, selection) && (lane.key === "shots" || seg.sel.kind !== "shot");
              return <div key={i} className={"studio-seg" + (chosen ? " is-selected" : "") + (seg.thumb ? " has-thumb" : "")}
                data-seg={JSON.stringify(seg.sel)} data-drag={seg.drag ? "1" : "0"}
                style={{ left: percent(seg.start), width: percent(seg.end - seg.start), ...(seg.thumb ? { "--thumb": `url("${seg.thumb}")` } : {}) } as CSSProperties}>
                <button type="button" className="studio-seg-body" aria-pressed={chosen}
                  aria-label={seg.text + " · " + clock(seg.start) + " – " + clock(seg.end)}
                  onKeyDown={event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); event.stopPropagation(); onSelect(seg.sel); onSeek(seg.start); } }}>
                  {seg.mark && <span className="studio-seg-mark" aria-hidden="true" />}<span>{seg.text}</span>
                </button>
                {chosen && editable && seg.drag && <>
                  <span className="studio-seg-edge is-start" data-edge="start" role="presentation" title={tr("studio.tl.trimStart")} />
                  <span className="studio-seg-edge is-end" data-edge="end" role="presentation" title={tr("studio.tl.trimEnd")} />
                </>}
              </div>;
            })}
          </div>)}
          <div className="studio-playhead" aria-hidden="true" style={{ left: percent(Math.min(time, total)) }} />
        </div>
      </div>
    </div>
    <p className="studio-timeline-foot">
      {selectedText ? <span className="studio-timeline-sel">{tr("studio.tl.selected", { name: selectedText })}</span> : null}
      <span className="studio-timeline-keys">{tr("studio.tl.keys")}</span>
    </p>
  </section>;
}
