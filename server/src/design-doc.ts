/**
 * Design Studio (DS02): the checks every design passes before it is kept, drawn or exported. A design comes from the
 * owner's browser or from a bot's proposal, so nothing is trusted: sizes are bounded, colours are #hex (or
 * "transparent"), fonts are names made of letters, digits, spaces, commas and dashes, images are data: URLs of PNG,
 * JPEG or WebP only (an export never fetches anything), and unknown fields are dropped. A refusal is a DesignDocError
 * whose message is a stable code (`design.err.*`) the web translates.
 */
import type { DesignAnim, DesignDocData, DesignNode, DesignNodeType, DesignPage } from "./design-svg.js";

export class DesignDocError extends Error {}
export const DESIGN_STUDIOS = ["graphic", "uiux", "web", "presentation", "motion", "image", "brand", "wallpaper"] as const;
export type DesignStudio = (typeof DESIGN_STUDIOS)[number];
export const isStudio = (v: unknown): v is DesignStudio => typeof v === "string" && (DESIGN_STUDIOS as readonly string[]).includes(v);

export const LIMITS = { pages: 40, nodes: 400, side: 8000, minSide: 16, text: 4000, image: 3_000_000, doc: 12_000_000 } as const;
const TYPES: readonly DesignNodeType[] = ["rect", "ellipse", "text", "image", "line", "polygon"];
const ANIMS: readonly DesignAnim[] = ["none", "fade", "rise", "zoom", "spin", "pulse"];
const COLOR = /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const FONT = /^[\p{L}\p{N} ,'\-]{0,120}$/u;
const IMAGE = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
const ID = /^[A-Za-z0-9_-]{1,40}$/;

const fail = (code: string): never => { throw new DesignDocError(`design.err.${code}`); };
const num = (v: unknown, min: number, max: number, dflt: number) => {
  const x = typeof v === "number" ? v : Number(v);
  return Number.isFinite(x) ? Math.max(min, Math.min(max, x)) : dflt;
};
export const color = (v: unknown, dflt: string): string => {
  const s = String(v ?? "").trim();
  if (s === "transparent") return s;
  return COLOR.test(s) ? s.toLowerCase() : dflt;
};
const line = (v: unknown, max: number) => String(v ?? "").replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "").slice(0, max);

let seq = 0;
export const newNodeId = () => `n${Date.now().toString(36)}${(seq++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export function checkNode(raw: unknown, seen: Set<string>): DesignNode {
  if (!raw || typeof raw !== "object") fail("node");
  const r = raw as Record<string, unknown>;
  const type = r.type as DesignNodeType;
  if (!TYPES.includes(type)) fail("node_type");
  let id = typeof r.id === "string" && ID.test(r.id) ? r.id : newNodeId();
  if (seen.has(id)) id = newNodeId();
  seen.add(id);
  const S = LIMITS.side * 2;
  const node: DesignNode = {
    id, type, name: line(r.name, 60) || type,
    x: num(r.x, -S, S, 0), y: num(r.y, -S, S, 0), w: num(r.w, 1, S, 100), h: num(r.h, 1, S, 100),
    rotation: num(r.rotation, -360, 360, 0), opacity: num(r.opacity, 0, 1, 1),
    fill: color(r.fill, type === "text" ? "#1b2f5c" : "#d9d4f5"), stroke: color(r.stroke, "transparent"),
    strokeWidth: num(r.strokeWidth, 0, 200, 0), radius: num(r.radius, 0, 4000, 0),
  };
  if (r.fill2 !== undefined && r.fill2 !== null && r.fill2 !== "") { node.fill2 = color(r.fill2, node.fill); node.gradientAngle = num(r.gradientAngle, -360, 360, 90); }
  if (type === "text") {
    node.text = line(r.text, LIMITS.text);
    node.fontSize = num(r.fontSize, 4, 800, 32);
    const family = line(r.fontFamily, 120);
    if (family && !FONT.test(family)) fail("font");
    node.fontFamily = family || "Inter, system-ui, sans-serif";
    node.fontWeight = Math.round(num(r.fontWeight, 100, 900, 400) / 100) * 100;
    node.align = r.align === "middle" || r.align === "end" ? r.align : "start";
    node.lineHeight = num(r.lineHeight, 0.8, 3, 1.2);
  }
  if (type === "image") {
    const src = typeof r.src === "string" ? r.src : "";
    if (src && (!IMAGE.test(src) || src.length > LIMITS.image)) fail("image");
    if (src) node.src = src;
  }
  if (type === "polygon") node.sides = Math.round(num(r.sides, 3, 12, 6));
  if (r.hidden === true) node.hidden = true;
  if (r.locked === true) node.locked = true;
  if (r.anim !== undefined && r.anim !== "none") {
    if (!ANIMS.includes(r.anim as DesignAnim)) fail("anim");
    node.anim = r.anim as DesignAnim;
    node.animDelay = num(r.animDelay, 0, 30, 0);
    node.animDuration = num(r.animDuration, 0.1, 30, 0.8);
  }
  return node;
}

/** The checked copy of a design (throws DesignDocError). */
export function checkDoc(raw: unknown): DesignDocData {
  if (!raw || typeof raw !== "object") fail("doc");
  const r = raw as Record<string, unknown>;
  if (JSON.stringify(raw).length > LIMITS.doc) fail("too_big");
  const width = Math.round(num(r.width, LIMITS.minSide, LIMITS.side, NaN));
  const height = Math.round(num(r.height, LIMITS.minSide, LIMITS.side, NaN));
  if (!Number.isFinite(width) || !Number.isFinite(height)) fail("size");
  const pagesIn = Array.isArray(r.pages) ? r.pages : [];
  if (!pagesIn.length || pagesIn.length > LIMITS.pages) fail("pages");
  let count = 0;
  const pageIds = new Set<string>();
  const pages: DesignPage[] = pagesIn.map((p, i) => {
    const pr = (p ?? {}) as Record<string, unknown>;
    let id = typeof pr.id === "string" && ID.test(pr.id) ? pr.id : `p${i + 1}`;
    if (pageIds.has(id)) id = `p${i + 1}-${newNodeId()}`;
    pageIds.add(id);
    const nodesIn = Array.isArray(pr.nodes) ? pr.nodes : [];
    count += nodesIn.length;
    if (count > LIMITS.nodes) fail("nodes");
    const seen = new Set<string>();
    return { id, name: line(pr.name, 60) || `Page ${i + 1}`, background: color(pr.background, "#ffffff"), nodes: nodesIn.map((x) => checkNode(x, seen)) };
  });
  return { v: 1, width, height, pages };
}

/** A short text summary for a bot (what is on each page), never the image bytes. */
export function describeDoc(doc: DesignDocData): string {
  return doc.pages.map((p, i) => `Page ${i + 1} "${p.name}" (id ${p.id}, background ${p.background}):\n` + p.nodes.map((x) => {
    const base = `- ${x.id} ${x.type} "${x.name}" at ${Math.round(x.x)},${Math.round(x.y)} size ${Math.round(x.w)}×${Math.round(x.h)} fill ${x.fill}`;
    return x.type === "text" ? `${base} font ${x.fontSize}px ${x.fontFamily} text "${(x.text ?? "").slice(0, 120)}"` : x.type === "image" ? `${base} (image)` : base;
  }).join("\n")).join("\n");
}
