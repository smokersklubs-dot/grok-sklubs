/**
 * Design Studio (DS03): agents never change a design directly. They PROPOSE a list of operations; the owner sees the
 * diff (each change with its before → after) next to a preview of the result, then accepts (a new version is saved,
 * author "agent") or rejects. This module checks the operations, applies them to a copy (for the preview and on
 * accept) and writes the diff. It also holds the free local assistant: proposals computed by rules, without any model
 * or paid call (apply a design system's colours and fonts, tidy to an 8 px grid, fix unreadable text, bring back what
 * fell outside the canvas).
 */
import { checkDoc, checkNode, color, DesignDocError } from "./design-doc.js";
import type { DesignOp } from "./design-store.js";
import type { DesignDocData, DesignNode, DesignPage } from "./design-svg.js";

export const MAX_OPS = 80;
const EDITABLE = new Set(["name", "x", "y", "w", "h", "rotation", "opacity", "fill", "fill2", "gradientAngle", "stroke", "strokeWidth", "radius", "text", "fontSize", "fontFamily", "fontWeight", "align", "lineHeight", "sides", "hidden", "locked", "anim", "animDelay", "animDuration", "src"]);

/** The operations as given (from a bot or the assistant), checked for shape. Throws DesignDocError. */
export function checkOps(raw: unknown): DesignOp[] {
  if (!Array.isArray(raw) || !raw.length || raw.length > MAX_OPS) throw new DesignDocError("design.err.ops");
  return raw.map((o): DesignOp => {
    const r = (o ?? {}) as Record<string, unknown>;
    switch (r.op) {
      case "update": {
        const set = (r.set ?? {}) as Record<string, unknown>;
        const keys = Object.keys(set).filter((k) => EDITABLE.has(k));
        if (typeof r.id !== "string" || !keys.length) throw new DesignDocError("design.err.ops");
        return { op: "update", id: r.id, set: Object.fromEntries(keys.map((k) => [k, set[k]])) as Partial<DesignNode> };
      }
      case "add": {
        const node = (r.node ?? {}) as DesignNode;
        checkNode(node, new Set()); // shape check only; the final check is on the whole design
        return { op: "add", node, index: typeof r.index === "number" ? r.index : undefined };
      }
      case "remove": if (typeof r.id === "string") return { op: "remove", id: r.id }; break;
      case "reorder": if (typeof r.id === "string" && Number.isFinite(Number(r.to))) return { op: "reorder", id: r.id, to: Number(r.to) }; break;
      case "background": return { op: "background", color: color(r.color, "#ffffff") };
    }
    throw new DesignDocError("design.err.ops");
  });
}

/** The design with the operations applied to one page (a checked copy; the input is not changed). */
export function applyOps(doc: DesignDocData, pageId: string, ops: DesignOp[]): DesignDocData {
  const copy = structuredClone(doc);
  const page = copy.pages.find((p) => p.id === pageId);
  if (!page) throw new DesignDocError("design.err.page");
  for (const o of ops) {
    const at = "id" in o ? page.nodes.findIndex((x) => x.id === o.id) : -1;
    if ((o.op === "update" || o.op === "remove" || o.op === "reorder") && at < 0) throw new DesignDocError("design.err.node_missing");
    if (o.op === "update") page.nodes[at] = { ...page.nodes[at], ...o.set, id: page.nodes[at].id, type: page.nodes[at].type };
    else if (o.op === "remove") page.nodes.splice(at, 1);
    else if (o.op === "reorder") { const [x] = page.nodes.splice(at, 1); page.nodes.splice(Math.max(0, Math.min(page.nodes.length, Math.round(o.to))), 0, x); }
    else if (o.op === "add") page.nodes.splice(o.index === undefined ? page.nodes.length : Math.max(0, Math.min(page.nodes.length, Math.round(o.index))), 0, o.node as DesignNode);
    else if (o.op === "background") page.background = o.color;
  }
  return checkDoc(copy);
}

export interface DiffLine { kind: "update" | "add" | "remove" | "reorder" | "background"; target: string; field?: string; before?: string; after?: string }
const show = (v: unknown) => (v === undefined ? "—" : typeof v === "string" ? (v.startsWith("data:") ? "(image)" : v.slice(0, 80)) : typeof v === "number" ? String(Math.round(v * 100) / 100) : JSON.stringify(v));

/** The reviewed diff: one line per changed value. */
export function diffOps(doc: DesignDocData, pageId: string, ops: DesignOp[]): DiffLine[] {
  const page = doc.pages.find((p) => p.id === pageId);
  if (!page) return [];
  const byId = new Map(page.nodes.map((x) => [x.id, x]));
  const out: DiffLine[] = [];
  for (const o of ops) {
    if (o.op === "update") {
      const cur = byId.get(o.id);
      for (const [k, v] of Object.entries(o.set)) {
        const before = cur?.[k as keyof DesignNode];
        if (show(before) !== show(v)) out.push({ kind: "update", target: cur?.name ?? o.id, field: k, before: show(before), after: show(v) });
      }
    } else if (o.op === "add") out.push({ kind: "add", target: o.node.name ?? o.node.type, after: o.node.type === "text" ? show(o.node.text) : o.node.type });
    else if (o.op === "remove") out.push({ kind: "remove", target: byId.get(o.id)?.name ?? o.id });
    else if (o.op === "reorder") out.push({ kind: "reorder", target: byId.get(o.id)?.name ?? o.id, after: String(o.to) });
    else out.push({ kind: "background", target: page.name, before: page.background, after: o.color });
  }
  return out;
}

// ── The free local assistant ─────────────────────────────────────────────────
export interface SystemTokens { bg: string; surface: string; fg: string; accent: string; muted: string; fontDisplay: string; fontBody: string }
export const ASSIST_KINDS = ["system", "tidy", "contrast", "bounds"] as const;
export type AssistKind = (typeof ASSIST_KINDS)[number];

function lum(hex: string): number {
  const h = hex.length === 4 ? hex.replace(/#(.)(.)(.)/, "#$1$1$2$2$3$3") : hex.slice(0, 7);
  const ch = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}
export const contrastRatio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((m, k) => k - m); return (x + 0.05) / (y + 0.05); };
const isHex = (c: string) => /^#[0-9a-f]{3,8}$/i.test(c);

/** What lies under a node: the topmost filled shape before it that covers its centre, else the page background. */
function under(page: DesignPage, i: number): string {
  const t = page.nodes[i];
  const cx = t.x + t.w / 2, cy = t.y + t.h / 2;
  for (let k = i - 1; k >= 0; k--) {
    const s = page.nodes[k];
    if (s.hidden || s.type === "text" || s.type === "line" || s.type === "image" || !isHex(s.fill) || s.opacity < 0.9) continue;
    if (cx >= s.x && cx <= s.x + s.w && cy >= s.y && cy <= s.y + s.h) return s.fill;
  }
  return isHex(page.background) ? page.background : "#ffffff";
}

/** The local assistant's proposal for one page (empty: nothing to change). */
export function assist(kind: AssistKind, doc: DesignDocData, pageId: string, tokens?: SystemTokens | null): DesignOp[] {
  const page = doc.pages.find((p) => p.id === pageId);
  if (!page) return [];
  const ops: DesignOp[] = [];
  const g = (v: number) => Math.round(v / 8) * 8;
  page.nodes.forEach((x, i) => {
    if (x.locked) return;
    if (kind === "tidy") {
      const set: Partial<DesignNode> = {};
      for (const k of ["x", "y", "w", "h"] as const) if (g(x[k]) !== x[k] && g(x[k]) > 0) set[k] = g(x[k]);
      if (Math.abs(x.rotation) < 3 && x.rotation !== 0) set.rotation = 0;
      if (Object.keys(set).length) ops.push({ op: "update", id: x.id, set });
    } else if (kind === "contrast" && x.type === "text" && isHex(x.fill)) {
      const bg = under(page, i);
      const need = (x.fontSize ?? 32) >= 24 ? 3 : 4.5;
      if (contrastRatio(x.fill, bg) < need) ops.push({ op: "update", id: x.id, set: { fill: lum(bg) > 0.4 ? "#141c33" : "#ffffff" } });
    } else if (kind === "bounds") {
      const set: Partial<DesignNode> = {};
      if (x.w > doc.width) set.w = doc.width;
      if (x.h > doc.height) set.h = doc.height;
      const w = set.w ?? x.w, h = set.h ?? x.h;
      if (x.x < 0 || x.x + w > doc.width) set.x = Math.max(0, Math.min(doc.width - w, x.x));
      if (x.y < 0 || x.y + h > doc.height) set.y = Math.max(0, Math.min(doc.height - h, x.y));
      if (Object.keys(set).length) ops.push({ op: "update", id: x.id, set });
    } else if (kind === "system" && tokens) {
      if (x.type === "text") {
        const big = (x.fontSize ?? 32) >= 40;
        const set: Partial<DesignNode> = { fontFamily: big ? tokens.fontDisplay : tokens.fontBody };
        if (isHex(x.fill)) set.fill = contrastRatio(tokens.fg, under(page, i)) >= 4.5 ? tokens.fg : x.fill;
        ops.push({ op: "update", id: x.id, set });
      } else if ((x.type === "rect" || x.type === "ellipse" || x.type === "polygon") && isHex(x.fill)) {
        // The first shape becomes the surface, the others take the accent: a simple, readable mapping.
        const first = page.nodes.findIndex((k) => k.type === "rect" || k.type === "ellipse" || k.type === "polygon") === i;
        ops.push({ op: "update", id: x.id, set: { fill: first ? tokens.surface : tokens.accent, ...(x.fill2 ? { fill2: tokens.accent } : {}) } });
      }
    }
  });
  if (kind === "system" && tokens && page.background !== tokens.bg) ops.push({ op: "background", color: tokens.bg });
  return ops.slice(0, MAX_OPS);
}
