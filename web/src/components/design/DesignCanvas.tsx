/**
 * Design Studio (DS02) — the live canvas. Each node is drawn by designSvg.ts (the same markup as the exports: what you
 * see is what is exported); React only sets each node's placement, so dragging moves a transform and never redraws a
 * picture. Pointer: click to select (Shift adds), drag to move (snaps to the canvas and other nodes, guides shown),
 * 8 handles to resize (Shift keeps proportions), the round handle to rotate (Shift: 15° steps), drag on the empty page
 * for a marquee. Keyboard is handled by the editor (DesignEditor.tsx); the layers panel offers the same selection
 * without a pointer.
 */
import { useRef, useState, type PointerEvent as RPointerEvent } from "react";
import { tn, useT } from "../../i18n";
import { inMarquee, moveBy, pageOf, resizeBox, rotateTo, snap, updateNodes, type DesignDocData, type Guides, type Handle } from "./designModel.ts";
import { nodeInner, nodeTransform } from "./designSvg.ts";

interface Props {
  doc: DesignDocData; pageId: string; selection: string[]; zoom: number;
  onSelect: (ids: string[]) => void;
  /** `commit`: false while a gesture is in progress (no undo step), true when it ends. */
  onChange: (doc: DesignDocData, commit: boolean) => void;
  onEditText: (id: string) => void;
}

type Gesture =
  | { kind: "move"; start: DesignDocData; px: number; py: number; ids: string[] }
  | { kind: "resize"; start: DesignDocData; px: number; py: number; id: string; handle: Handle }
  | { kind: "rotate"; start: DesignDocData; id: string; cx: number; cy: number }
  | { kind: "marquee"; px: number; py: number; x: number; y: number; add: string[] };

const HANDLES: Handle[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];

export function DesignCanvas({ doc, pageId, selection, zoom, onSelect, onChange, onEditText }: Props) {
  const t = useT();
  const svg = useRef<SVGSVGElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const [guides, setGuides] = useState<Guides>({ x: [], y: [] });
  const [marquee, setMarquee] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const page = pageOf(doc, pageId);
  const unit = 1 / zoom; // one screen pixel in page units

  const toPage = (e: { clientX: number; clientY: number }) => {
    const r = svg.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * doc.width, y: ((e.clientY - r.top) / r.height) * doc.height };
  };

  const down = (e: RPointerEvent, g: Gesture) => {
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    svg.current?.setPointerCapture?.(e.pointerId);
    gesture.current = g;
  };

  const onNodeDown = (e: RPointerEvent, id: string) => {
    if (e.button !== 0) return;
    const node = page.nodes.find((n) => n.id === id);
    if (!node || node.locked) { onSelect(e.shiftKey ? selection : []); return; }
    const ids = e.shiftKey ? (selection.includes(id) ? selection.filter((x) => x !== id) : [...selection, id]) : selection.includes(id) ? selection : [id];
    onSelect(ids);
    const p = toPage(e);
    down(e, { kind: "move", start: doc, px: p.x, py: p.y, ids });
  };

  const onBackgroundDown = (e: RPointerEvent) => {
    if (e.button !== 0) return;
    const p = toPage(e);
    if (!e.shiftKey) onSelect([]);
    down(e, { kind: "marquee", px: p.x, py: p.y, x: p.x, y: p.y, add: e.shiftKey ? selection : [] });
  };

  const onMove = (e: RPointerEvent) => {
    const g = gesture.current;
    if (!g) return;
    const p = toPage(e);
    if (g.kind === "move") {
      const nodes = pageOf(g.start, pageId).nodes.filter((n) => g.ids.includes(n.id));
      if (!nodes.length) return;
      let dx = p.x - g.px, dy = p.y - g.py;
      const box = { x: Math.min(...nodes.map((n) => n.x)) + dx, y: Math.min(...nodes.map((n) => n.y)) + dy, w: 0, h: 0 };
      box.w = Math.max(...nodes.map((n) => n.x + n.w)) + dx - box.x;
      box.h = Math.max(...nodes.map((n) => n.y + n.h)) + dy - box.y;
      if (!e.altKey) { const s = snap(g.start, pageId, g.ids, box, 6 * unit); dx += s.dx; dy += s.dy; setGuides(s.guides); }
      onChange(moveBy(g.start, pageId, g.ids, dx, dy), false);
    } else if (g.kind === "resize") {
      const n = pageOf(g.start, pageId).nodes.find((x) => x.id === g.id);
      if (!n) return;
      // The pointer's movement in the node's own (rotated) frame.
      const a = (-n.rotation * Math.PI) / 180;
      const rx = p.x - g.px, ry = p.y - g.py;
      const dx = rx * Math.cos(a) - ry * Math.sin(a), dy = rx * Math.sin(a) + ry * Math.cos(a);
      onChange(updateNodes(g.start, pageId, [g.id], resizeBox(n, g.handle, dx, dy, e.shiftKey)), false);
    } else if (g.kind === "rotate") {
      let deg = (Math.atan2(p.y - g.cy, p.x - g.cx) * 180) / Math.PI + 90;
      if (e.shiftKey) deg = Math.round(deg / 15) * 15;
      onChange(rotateTo(g.start, pageId, [g.id], deg), false);
    } else {
      const r = { x: Math.min(g.px, p.x), y: Math.min(g.py, p.y), w: Math.abs(p.x - g.px), h: Math.abs(p.y - g.py) };
      setMarquee(r);
      if (r.w > 2 || r.h > 2) onSelect([...new Set([...g.add, ...inMarquee(page, r)])]);
    }
  };

  const onUp = () => {
    const g = gesture.current;
    gesture.current = null;
    setGuides({ x: [], y: [] });
    setMarquee(null);
    if (g && g.kind !== "marquee") onChange(doc, true);
  };

  const sel = page.nodes.filter((n) => selection.includes(n.id));
  const one = sel.length === 1 && !sel[0].locked ? sel[0] : null;
  const hs = 10 * unit;

  return (
    <svg
      ref={svg}
      className="ds-canvas"
      role="application"
      aria-label={tn("design.canvas.label", page.nodes.length, { name: page.name })}
      aria-roledescription={t("design.canvas.role")}
      viewBox={`0 0 ${doc.width} ${doc.height}`}
      width={doc.width * zoom}
      height={doc.height * zoom}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
      tabIndex={0}
    >
      <rect className="ds-canvas-bg" width={doc.width} height={doc.height} fill={page.background === "transparent" ? "none" : page.background} onPointerDown={onBackgroundDown} />
      {page.nodes.map((n) => (n.hidden ? null : (
        <g
          key={n.id}
          data-id={n.id}
          className={n.locked ? "ds-node is-locked" : "ds-node"}
          transform={nodeTransform(n)}
          opacity={n.opacity < 1 ? n.opacity : undefined}
          onPointerDown={(e) => onNodeDown(e, n.id)}
          onDoubleClick={() => n.type === "text" && onEditText(n.id)}
          dangerouslySetInnerHTML={{ __html: nodeInner(n) }}
        />
      )))}
      {sel.map((n) => (
        <g key={`s-${n.id}`} transform={nodeTransform(n)} pointerEvents="none">
          <rect className="ds-sel" x={0} y={0} width={n.w} height={n.h} strokeWidth={1.5 * unit} />
        </g>
      ))}
      {one && (
        <g transform={nodeTransform(one)}>
          <line className="ds-sel" x1={one.w / 2} y1={0} x2={one.w / 2} y2={-28 * unit} strokeWidth={1.5 * unit} pointerEvents="none" />
          <circle
            className="ds-rot" cx={one.w / 2} cy={-28 * unit} r={hs * 0.7} strokeWidth={1.5 * unit}
            onPointerDown={(e) => down(e, { kind: "rotate", start: doc, id: one.id, cx: one.x + one.w / 2, cy: one.y + one.h / 2 })}
          ><title>{t("design.canvas.rotate")}</title></circle>
          {HANDLES.map((h) => {
            const x = h.includes("w") ? 0 : h.includes("e") ? one.w : one.w / 2;
            const y = h.includes("n") ? 0 : h.includes("s") ? one.h : one.h / 2;
            return (
              <rect
                key={h} className={`ds-handle ds-h-${h}`} x={x - hs / 2} y={y - hs / 2} width={hs} height={hs} rx={2 * unit} strokeWidth={1.5 * unit}
                onPointerDown={(e) => { const p = toPage(e); down(e, { kind: "resize", start: doc, px: p.x, py: p.y, id: one.id, handle: h }); }}
              />
            );
          })}
        </g>
      )}
      {guides.x.map((x) => <line key={`gx${x}`} className="ds-guide" x1={x} x2={x} y1={0} y2={doc.height} strokeWidth={unit} />)}
      {guides.y.map((y) => <line key={`gy${y}`} className="ds-guide" y1={y} y2={y} x1={0} x2={doc.width} strokeWidth={unit} />)}
      {marquee && <rect className="ds-marquee" {...marquee} strokeWidth={unit} />}
    </svg>
  );
}
