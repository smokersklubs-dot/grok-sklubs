/**
 * Design Studio (DS02) — the editor's operations, pure and tested (web/scripts/design-studio.test.mjs): create nodes,
 * move / resize / rotate, align and distribute, reorder layers, duplicate, delete, snap to the canvas and other
 * nodes (guides), and a bounded undo/redo history. The drawing itself is designSvg.ts (shared with the server's exports).
 * Every function returns a new document; the input is never changed.
 */
import type { DesignDocData, DesignNode, DesignNodeType, DesignPage } from "./designSvg.ts";

export type { DesignDocData, DesignNode, DesignNodeType, DesignPage };
export const HISTORY_MAX = 100;
export const COLOR_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
/** A colour the editor accepts (the server checks again on save). */
export const safeColor = (v: string, dflt: string) => (v === "transparent" || COLOR_RE.test(v) ? v.toLowerCase() : dflt);

let seq = 0;
export const newId = (prefix = "n") => `${prefix}${Date.now().toString(36)}${(seq++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;

export interface NodeDefaults { fill: string; text: string; fontFamily: string }
/** A new node of a type, centred on the canvas, with sensible defaults. */
export function makeNode(type: DesignNodeType, doc: Pick<DesignDocData, "width" | "height">, d: NodeDefaults, extra: Partial<DesignNode> = {}): DesignNode {
  const w = type === "text" ? Math.round(doc.width * 0.6) : type === "line" ? Math.round(doc.width * 0.4) : Math.round(Math.min(doc.width, doc.height) * 0.3);
  const h = type === "text" ? Math.round(Math.max(48, doc.height * 0.1)) : type === "line" ? 8 : w;
  const base: DesignNode = { id: newId(), type, name: type, x: Math.round((doc.width - w) / 2), y: Math.round((doc.height - h) / 2), w, h, rotation: 0, opacity: 1, fill: d.fill, stroke: "transparent", strokeWidth: type === "line" ? 4 : 0, radius: type === "rect" ? 16 : 0 };
  if (type === "text") Object.assign(base, { text: d.text, fontSize: Math.round(Math.max(16, doc.height * 0.05)), fontFamily: d.fontFamily, fontWeight: 600, align: "start", lineHeight: 1.2 });
  if (type === "polygon") base.sides = 6;
  if (type === "line") base.stroke = d.fill;
  return { ...base, ...extra };
}

const mapPage = (doc: DesignDocData, pageId: string, fn: (p: DesignPage) => DesignPage): DesignDocData => ({ ...doc, pages: doc.pages.map((p) => (p.id === pageId ? fn(p) : p)) });
const mapNodes = (doc: DesignDocData, pageId: string, ids: string[], fn: (n: DesignNode) => DesignNode) => mapPage(doc, pageId, (p) => ({ ...p, nodes: p.nodes.map((n) => (ids.includes(n.id) && !n.locked ? fn(n) : n)) }));

export const pageOf = (doc: DesignDocData, pageId: string) => doc.pages.find((p) => p.id === pageId) ?? doc.pages[0];
export const addNode = (doc: DesignDocData, pageId: string, node: DesignNode) => mapPage(doc, pageId, (p) => ({ ...p, nodes: [...p.nodes, node] }));
export const updateNodes = (doc: DesignDocData, pageId: string, ids: string[], set: Partial<DesignNode>) => mapNodes(doc, pageId, ids, (n) => ({ ...n, ...set, id: n.id, type: n.type }));
/** Changes a node even when locked (the layers panel's own lock/visibility toggles). */
export const setNode = (doc: DesignDocData, pageId: string, id: string, set: Partial<DesignNode>) => mapPage(doc, pageId, (p) => ({ ...p, nodes: p.nodes.map((n) => (n.id === id ? { ...n, ...set } : n)) }));
export const removeNodes = (doc: DesignDocData, pageId: string, ids: string[]) => mapPage(doc, pageId, (p) => ({ ...p, nodes: p.nodes.filter((n) => !ids.includes(n.id) || n.locked) }));
export const moveBy = (doc: DesignDocData, pageId: string, ids: string[], dx: number, dy: number) => mapNodes(doc, pageId, ids, (n) => ({ ...n, x: Math.round(n.x + dx), y: Math.round(n.y + dy) }));
export const rotateTo = (doc: DesignDocData, pageId: string, ids: string[], deg: number) => mapNodes(doc, pageId, ids, (n) => ({ ...n, rotation: Math.round(((deg % 360) + 540) % 360 - 180) }));

export type Handle = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";
/** Resizes from a handle by (dx, dy) in page units; `keepRatio` (Shift) keeps the proportions. Never below 4 px. */
export function resizeBox(n: Pick<DesignNode, "x" | "y" | "w" | "h">, handle: Handle, dx: number, dy: number, keepRatio = false) {
  let { x, y, w, h } = n;
  if (handle.includes("e")) w += dx;
  if (handle.includes("w")) { w -= dx; x += dx; }
  if (handle.includes("s")) h += dy;
  if (handle.includes("n")) { h -= dy; y += dy; }
  if (keepRatio && n.w > 0 && n.h > 0) {
    const r = n.w / n.h;
    if (handle.length === 2 || handle === "e" || handle === "w") { const nh = w / r; if (handle.includes("n")) y += h - nh; h = nh; }
    else { const nw = h * r; if (handle.includes("w")) x += w - nw; w = nw; }
  }
  if (w < 4) { if (handle.includes("w")) x -= 4 - w; w = 4; }
  if (h < 4) { if (handle.includes("n")) y -= 4 - h; h = 4; }
  return { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) };
}

export type Align = "left" | "hcenter" | "right" | "top" | "vcenter" | "bottom";
/** Aligns the nodes to each other (two or more) or to the canvas (one). */
export function align(doc: DesignDocData, pageId: string, ids: string[], how: Align): DesignDocData {
  const nodes = pageOf(doc, pageId).nodes.filter((n) => ids.includes(n.id));
  if (!nodes.length) return doc;
  const box = nodes.length === 1 ? { x: 0, y: 0, r: doc.width, b: doc.height } : { x: Math.min(...nodes.map((n) => n.x)), y: Math.min(...nodes.map((n) => n.y)), r: Math.max(...nodes.map((n) => n.x + n.w)), b: Math.max(...nodes.map((n) => n.y + n.h)) };
  return mapNodes(doc, pageId, ids, (n) => {
    switch (how) {
      case "left": return { ...n, x: box.x };
      case "right": return { ...n, x: box.r - n.w };
      case "hcenter": return { ...n, x: Math.round((box.x + box.r - n.w) / 2) };
      case "top": return { ...n, y: box.y };
      case "bottom": return { ...n, y: box.b - n.h };
      case "vcenter": return { ...n, y: Math.round((box.y + box.b - n.h) / 2) };
    }
  });
}

/** Spreads three or more nodes evenly, horizontally or vertically (equal gaps). */
export function distribute(doc: DesignDocData, pageId: string, ids: string[], axis: "h" | "v"): DesignDocData {
  const nodes = pageOf(doc, pageId).nodes.filter((n) => ids.includes(n.id) && !n.locked);
  if (nodes.length < 3) return doc;
  const k = axis === "h" ? { p: "x", s: "w" } as const : { p: "y", s: "h" } as const;
  const sorted = [...nodes].sort((a, b) => a[k.p] - b[k.p]);
  const start = sorted[0][k.p], end = sorted[sorted.length - 1][k.p] + sorted[sorted.length - 1][k.s];
  const gap = (end - start - sorted.reduce((s, n) => s + n[k.s], 0)) / (sorted.length - 1);
  const pos = new Map<string, number>();
  let at = start;
  for (const n of sorted) { pos.set(n.id, Math.round(at)); at += n[k.s] + gap; }
  return mapNodes(doc, pageId, ids, (n) => (pos.has(n.id) ? { ...n, [k.p]: pos.get(n.id)! } : n));
}

/** Moves a node in the stack: "up"/"down" one step, "top"/"bottom" to the end. */
export function reorder(doc: DesignDocData, pageId: string, id: string, where: "up" | "down" | "top" | "bottom"): DesignDocData {
  return mapPage(doc, pageId, (p) => {
    const nodes = [...p.nodes];
    const i = nodes.findIndex((n) => n.id === id);
    if (i < 0) return p;
    const [n] = nodes.splice(i, 1);
    const j = where === "up" ? Math.min(nodes.length, i + 1) : where === "down" ? Math.max(0, i - 1) : where === "top" ? nodes.length : 0;
    nodes.splice(j, 0, n);
    return { ...p, nodes };
  });
}

/** Copies of the nodes, offset by 24 px, placed above the originals; returns the new ids. */
export function duplicate(doc: DesignDocData, pageId: string, ids: string[]): { doc: DesignDocData; ids: string[] } {
  const made: string[] = [];
  const next = mapPage(doc, pageId, (p) => ({ ...p, nodes: [...p.nodes, ...p.nodes.filter((n) => ids.includes(n.id)).map((n) => { const id = newId(); made.push(id); return { ...n, id, name: `${n.name} 2`, x: n.x + 24, y: n.y + 24, locked: false }; })] }));
  return { doc: next, ids: made };
}

export const addPage = (doc: DesignDocData, name: string, background: string): { doc: DesignDocData; id: string } => { const id = newId("p"); return { doc: { ...doc, pages: [...doc.pages, { id, name, background, nodes: [] }] }, id }; };
export const duplicatePage = (doc: DesignDocData, pageId: string, name: string): { doc: DesignDocData; id: string } => {
  const src = pageOf(doc, pageId);
  const id = newId("p");
  const i = doc.pages.indexOf(src);
  const copy: DesignPage = { ...src, id, name, nodes: src.nodes.map((n) => ({ ...n, id: newId() })) };
  return { doc: { ...doc, pages: [...doc.pages.slice(0, i + 1), copy, ...doc.pages.slice(i + 1)] }, id };
};
export const removePage = (doc: DesignDocData, pageId: string): DesignDocData => (doc.pages.length > 1 ? { ...doc, pages: doc.pages.filter((p) => p.id !== pageId) } : doc);
export const setBackground = (doc: DesignDocData, pageId: string, color: string) => mapPage(doc, pageId, (p) => ({ ...p, background: safeColor(color, p.background) }));

// ── Guides ───────────────────────────────────────────────────────────────────
export interface Guides { x: number[]; y: number[] }
/**
 * Snaps a moving box to the canvas edges and centre and to the other nodes' edges and centres, within `tolerance`
 * page units. Returns the corrected offset and the guide lines to draw.
 */
export function snap(doc: DesignDocData, pageId: string, moving: string[], box: { x: number; y: number; w: number; h: number }, tolerance: number): { dx: number; dy: number; guides: Guides } {
  const others = pageOf(doc, pageId).nodes.filter((n) => !moving.includes(n.id) && !n.hidden);
  const xs = [0, doc.width / 2, doc.width, ...others.flatMap((n) => [n.x, n.x + n.w / 2, n.x + n.w])];
  const ys = [0, doc.height / 2, doc.height, ...others.flatMap((n) => [n.y, n.y + n.h / 2, n.y + n.h])];
  const best = (targets: number[], edges: number[]) => {
    let d = Infinity, line = NaN;
    for (const t of targets) for (const e of edges) if (Math.abs(t - e) < Math.abs(d) && Math.abs(t - e) <= tolerance) { d = t - e; line = t; }
    return Number.isFinite(d) ? { d, line } : { d: 0, line: NaN };
  };
  const bx = best(xs, [box.x, box.x + box.w / 2, box.x + box.w]);
  const by = best(ys, [box.y, box.y + box.h / 2, box.y + box.h]);
  return { dx: bx.d, dy: by.d, guides: { x: Number.isNaN(bx.line) ? [] : [bx.line], y: Number.isNaN(by.line) ? [] : [by.line] } };
}

/** The nodes whose box intersects a marquee selection (page units). */
export function inMarquee(page: DesignPage, r: { x: number; y: number; w: number; h: number }): string[] {
  const x2 = r.x + r.w, y2 = r.y + r.h;
  return page.nodes.filter((n) => !n.hidden && !n.locked && n.x < x2 && n.x + n.w > r.x && n.y < y2 && n.y + n.h > r.y).map((n) => n.id);
}

// ── History ──────────────────────────────────────────────────────────────────
export interface History { past: DesignDocData[]; present: DesignDocData; future: DesignDocData[] }
export const historyOf = (doc: DesignDocData): History => ({ past: [], present: doc, future: [] });
/** Records a new state (nothing when it is the same object); the redo stack is cleared; at most HISTORY_MAX steps. */
export function commit(h: History, next: DesignDocData): History {
  if (next === h.present) return h;
  return { past: [...h.past, h.present].slice(-HISTORY_MAX), present: next, future: [] };
}
export const undo = (h: History): History => (h.past.length ? { past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future] } : h);
export const redo = (h: History): History => (h.future.length ? { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1) } : h);
