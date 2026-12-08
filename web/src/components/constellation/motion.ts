/**
 * The constellation's life, apart from the engine: the geometry of the tree's gently curved lines (each stops short of
 * the two bots it ties, so no line runs under a character), the packets that travel along a path of them (a glowing
 * dot for a message, a small document for a hand-off), and the small action chips a working bot shows now and then
 * (the icon of what it does: its role's badge). Pure drawing helpers on a Canvas 2D; the engine decides when.
 */
import type { IconName } from "../Icon";
import { drawIcon } from "./icons";

export interface Seg { a: string; b: string; ax: number; ay: number; cx: number; cy: number; bx: number; by: number; len: number }
/** How far a line stays from the rim of the bots it ties (world units). */
export const LINE_GAP = 5;
/** How much a line bends, to one side of its way (all the same side: the web turns gently, like a galaxy). */
const BEND = 0.13;

/** The line from `p` (parent) to `c` (child), trimmed at both rims, bent a little. */
export function segOf(p: { id: string; x: number; y: number; r: number }, c: { id: string; x: number; y: number; r: number }): Seg {
  const dx = c.x - p.x, dy = c.y - p.y;
  const d = Math.hypot(dx, dy) || 1;
  const ux = dx / d, uy = dy / d;
  const ax = p.x + ux * (p.r + LINE_GAP), ay = p.y + uy * (p.r + LINE_GAP);
  const bx = c.x - ux * (c.r + LINE_GAP), by = c.y - uy * (c.r + LINE_GAP);
  const span = Math.max(0, d - p.r - c.r - LINE_GAP * 2);
  const cx = (ax + bx) / 2 - uy * span * BEND, cy = (ay + by) / 2 + ux * span * BEND;
  return { a: p.id, b: c.id, ax, ay, cx, cy, bx, by, len: span * (1 + BEND * BEND * 2.6) };
}

/** A point on a segment at `s` (0 → 1), in its own direction or reversed. */
export function pointOn(g: Seg, s: number, forward: boolean): { x: number; y: number } {
  const t = forward ? s : 1 - s;
  const u = 1 - t;
  return { x: u * u * g.ax + 2 * u * t * g.cx + t * t * g.bx, y: u * u * g.ay + 2 * u * t * g.cy + t * t * g.by };
}
export function traceSeg(ctx: CanvasRenderingContext2D, g: Seg): void {
  ctx.moveTo(g.ax, g.ay);
  ctx.quadraticCurveTo(g.cx, g.cy, g.bx, g.by);
}
/** Part of a segment, from s0 to s1 along the way it is walked (for a packet's lit trail). */
export function traceSegPart(ctx: CanvasRenderingContext2D, g: Seg, forward: boolean, s0: number, s1: number): void {
  const n = Math.max(2, Math.ceil((s1 - s0) * 10));
  for (let i = 0; i <= n; i++) {
    const p = pointOn(g, s0 + ((s1 - s0) * i) / n, forward);
    if (i) ctx.lineTo(p.x, p.y); else ctx.moveTo(p.x, p.y);
  }
}

/** One step of a packet's way: a segment and the direction it is walked in. */
export interface Hop { seg: Seg; forward: boolean }
export interface Packet { from: string; to: string; hops: Hop[]; length: number; t0: number; dur: number; kind: "message" | "handoff"; arrived: boolean }
/** Packets move at about this speed (world units a millisecond), within these bounds. */
export const PACKET_SPEED = 0.34;
export const PACKET_MIN_MS = 900, PACKET_MAX_MS = 3400;
/** How long a path stays lit after its packet arrived. */
export const PACKET_LINGER_MS = 520;

/** Where a packet is (`d` world units along its way). */
export function packetAt(p: Packet, d: number): { x: number; y: number; hop: number; s: number } {
  let left = Math.max(0, d);
  for (let i = 0; i < p.hops.length; i++) {
    const h = p.hops[i];
    if (left <= h.seg.len || i === p.hops.length - 1) {
      const s = h.seg.len ? Math.min(1, left / h.seg.len) : 1;
      return { ...pointOn(h.seg, s, h.forward), hop: i, s };
    }
    left -= h.seg.len;
  }
  return { x: 0, y: 0, hop: 0, s: 0 };
}

export const easeInOut = (u: number) => (u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2);
export const easeOutBack = (u: number) => { const c = 1.7; return 1 + (c + 1) * (u - 1) ** 3 + c * (u - 1) ** 2; };

/** A small document (a hand-off): a page with a folded corner and two lines, centred on (x, y), `s` world units tall. */
export function drawDoc(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, fill: string, ink: string, k: number): void {
  const w = s * 0.78, h = s;
  const x0 = x - w / 2, y0 = y - h / 2, f = s * 0.3;
  ctx.beginPath();
  ctx.moveTo(x0, y0 + s * 0.12);
  ctx.quadraticCurveTo(x0, y0, x0 + s * 0.12, y0);
  ctx.lineTo(x0 + w - f, y0);
  ctx.lineTo(x0 + w, y0 + f);
  ctx.lineTo(x0 + w, y0 + h - s * 0.12);
  ctx.quadraticCurveTo(x0 + w, y0 + h, x0 + w - s * 0.12, y0 + h);
  ctx.lineTo(x0 + s * 0.12, y0 + h);
  ctx.quadraticCurveTo(x0, y0 + h, x0, y0 + h - s * 0.12);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = 1.2 / k;
  ctx.strokeStyle = ink;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x0 + w - f, y0); ctx.lineTo(x0 + w - f, y0 + f); ctx.lineTo(x0 + w, y0 + f);
  ctx.moveTo(x0 + w * 0.22, y0 + h * 0.5); ctx.lineTo(x0 + w * 0.78, y0 + h * 0.5);
  ctx.moveTo(x0 + w * 0.22, y0 + h * 0.7); ctx.lineTo(x0 + w * 0.62, y0 + h * 0.7);
  ctx.stroke();
}

const chips = new Map<string, HTMLCanvasElement>();
/** An action chip: a soft round tile with the icon of what the bot does, its shadow drawn in (cached per look and size). */
export function chipImage(icon: IconName, px: number, colors: { bg: string; fg: string; rim: string; shadow: string }): HTMLCanvasElement {
  const key = `${icon}|${px}|${colors.bg}|${colors.fg}|${colors.rim}|${colors.shadow}`;
  let c = chips.get(key);
  if (c) return c;
  c = document.createElement("canvas");
  const pad = Math.ceil(px * 0.3);
  c.width = c.height = px + pad * 2;
  const ctx = c.getContext("2d")!;
  const r = px / 2, m = pad + r;
  ctx.shadowColor = colors.shadow;
  ctx.shadowBlur = px * 0.32;
  ctx.shadowOffsetY = px * 0.08;
  ctx.beginPath(); ctx.arc(m, m, r - 0.5, 0, Math.PI * 2);
  ctx.fillStyle = colors.bg;
  ctx.fill();
  ctx.shadowColor = "transparent";
  ctx.lineWidth = Math.max(1, px * 0.045);
  ctx.strokeStyle = colors.rim;
  ctx.stroke();
  const s = px * 0.56;
  drawIcon(ctx, icon, m - s / 2, m - s / 2, s, colors.fg);
  if (chips.size > 300) chips.clear();
  chips.set(key, c);
  return c;
}
