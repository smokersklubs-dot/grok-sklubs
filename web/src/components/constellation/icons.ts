/**
 * Our own line icons (components/Icon.tsx) drawn on a canvas: the icon's JSX tree is read once into Path2D shapes
 * (path, circle, rect, ellipse), then stamped as a small cached badge per icon and colour.
 */
import { isValidElement, type ReactElement, type ReactNode } from "react";
import { PATHS, type IconName } from "../Icon";

interface Part { path: Path2D; fill: boolean; stroke: boolean; width: number }
const parts = new Map<IconName, Part[]>();

function read(node: ReactNode, out: Part[]): void {
  if (Array.isArray(node)) { for (const n of node) read(n, out); return; }
  if (!isValidElement(node)) return;
  const el = node as ReactElement<Record<string, unknown>>;
  const p = el.props;
  if (typeof el.type !== "string") { read(p.children as ReactNode, out); return; }
  const path = new Path2D();
  const num = (k: string) => Number(p[k] ?? 0);
  if (el.type === "path") path.addPath(new Path2D(String(p.d ?? "")));
  else if (el.type === "circle") path.arc(num("cx"), num("cy"), num("r"), 0, Math.PI * 2);
  else if (el.type === "ellipse") path.ellipse(num("cx"), num("cy"), num("rx"), num("ry"), 0, 0, Math.PI * 2);
  else if (el.type === "rect") path.roundRect(num("x"), num("y"), num("width"), num("height"), num("rx"));
  else { read(p.children as ReactNode, out); return; }
  out.push({ path, fill: p.fill === "currentColor", stroke: p.stroke !== "none", width: Number(p.strokeWidth ?? 1.7) });
}

function partsOf(name: IconName): Part[] {
  let list = parts.get(name);
  if (!list) { list = []; read(PATHS[name], list); parts.set(name, list); }
  return list;
}

/** Draws icon `name` of `size` px with its top-left at (x, y), in `color`, with a slightly heavier line for small sizes. */
export function drawIcon(ctx: CanvasRenderingContext2D, name: IconName, x: number, y: number, size: number, color: string): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 24, size / 24);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const p of partsOf(name)) {
    if (p.fill) ctx.fill(p.path);
    if (p.stroke && !p.fill) { ctx.lineWidth = p.width * 1.35; ctx.stroke(p.path); }
  }
  ctx.restore();
}

const badges = new Map<string, HTMLCanvasElement>();
/** A round badge (surface disc, thin rim, icon), cached per icon, colours and pixel size. */
export function badgeImage(name: IconName, px: number, colors: { bg: string; rim: string; fg: string }): HTMLCanvasElement {
  const key = `${name}|${px}|${colors.bg}|${colors.rim}|${colors.fg}`;
  let c = badges.get(key);
  if (c) return c;
  c = document.createElement("canvas");
  c.width = c.height = px;
  const ctx = c.getContext("2d")!;
  const r = px / 2;
  ctx.beginPath();
  ctx.arc(r, r, r - px * 0.04, 0, Math.PI * 2);
  ctx.fillStyle = colors.bg;
  ctx.fill();
  ctx.lineWidth = px * 0.07;
  ctx.strokeStyle = colors.rim;
  ctx.stroke();
  const s = px * 0.58;
  drawIcon(ctx, name, r - s / 2, r - s / 2, s, colors.fg);
  if (badges.size > 400) badges.clear();
  badges.set(key, c);
  return c;
}
