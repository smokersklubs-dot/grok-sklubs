/**
 * Drawing of the motion layers (server/src/studiolayers.ts): text, shapes, solids, procedural backgrounds, adjustment
 * layers and groups with their own clock, keyframes with easing on any animatable property, masks, blend modes,
 * effects, and values that follow the beats of the music. Everything is a pure function of the film's time, so a frame
 * can be drawn alone, in any order, and the preview and the export (the same file in a headless browser) agree.
 *
 * This module must not import anything at run time except studio modules (the export inlines them as data URLs).
 */
import type { StudioBrand, StudioLayer, StudioLayerKey } from "../../../server/src/studiolayers.ts";
import { easings, fitText, mixColor, spring, steps } from "./studioMotionMath.ts";
import { surface } from "./studioPresets.ts";
import { applyEffect, drawBackground } from "./studioEffects.ts";

type Ctx = CanvasRenderingContext2D;
const brandDefault: [string, string, string] = ["#6c4cf5", "#ffcf3d", "#ffffff"];
const clamp01 = (n: number) => (n <= 0 ? 0 : n >= 1 ? 1 : n);
export const fontStack: Record<string, string> = {
  sans: "system-ui, 'Segoe UI', Roboto, 'DejaVu Sans', sans-serif",
  serif: "Georgia, 'DejaVu Serif', 'Times New Roman', serif",
  mono: "ui-monospace, 'DejaVu Sans Mono', Menlo, monospace",
  rounded: "'Nunito', 'Varela Round', 'Arial Rounded MT Bold', system-ui, sans-serif",
  condensed: "'Roboto Condensed', 'Arial Narrow', 'DejaVu Sans Condensed', sans-serif",
};
const blendOp: Record<string, GlobalCompositeOperation> = { normal: "source-over", multiply: "multiply", screen: "screen", overlay: "overlay",
  lighten: "lighten", darken: "darken", add: "lighter" };
const easeOf = (name: StudioLayerKey["e"]): ((u: number) => number) =>
  name === "ease" ? easings.cubicInOut : name === "in" ? easings.cubicIn : name === "out" ? easings.cubicOut : name === "back" ? easings.backOut
    : name === "elastic" ? easings.elasticOut : name === "spring" ? (u => spring(u * 30, 30, { stiffness: 170, damping: 12, settle: 30 }))
      : name === "steps" ? steps(4) : easings.linear;
/** Effects whose result may spill outside what the layer draws (the others stay inside its own pixels). */
const spills = new Set(["blur", "glow", "dream"]);

export interface LayerContext { brand?: StudioBrand; beats?: number[]; offset?: number; time: number }

/** A colour with the brand tokens resolved. */
export function colorOf(c: string | undefined, brand: StudioBrand | undefined, fallback: string) {
  if (!c) return fallback;
  if (c[0] === "@") return (brand?.colors ?? brandDefault)[Number(c[1]) - 1] ?? fallback;
  return c;
}

/** The value of property `p` of layer `l` at `local` seconds of its own clock: its own value, or its keyframes. */
export function valueAt(l: StudioLayer, p: string, local: number, brand: StudioBrand | undefined, fallback: number | string): number | string {
  const own = (l as unknown as Record<string, unknown>)[p];
  const keys = l.keys?.filter(k => k.p === p);
  const resolve = (v: unknown) => typeof v === "string" ? colorOf(v, brand, String(fallback)) : v as number;
  if (!keys?.length) return own === undefined ? fallback : resolve(own) as number | string;
  if (local <= keys[0].t) return resolve(keys[0].v) as number | string;
  const last = keys[keys.length - 1];
  if (local >= last.t) return resolve(last.v) as number | string;
  let i = 1;
  while (keys[i].t < local) i++;
  const a = keys[i - 1], b = keys[i], u = easeOf(a.e)((local - a.t) / (b.t - a.t));
  if (typeof a.v === "number" && typeof b.v === "number") return a.v + (b.v - a.v) * u;
  const from = resolve(a.v) as string, to = resolve(b.v) as string;
  return /^#/.test(from) && /^#/.test(to) ? mixColor(from, to, u) : u < 0.5 ? from : to;
}

/** How much a layer swells at film time `t` from the last beat of the music (0 between beats, 1 on a beat). */
export function beatPulse(beats: number[] | undefined, offset: number, t: number) {
  if (!beats?.length) return 0;
  let last = -Infinity;
  for (const b of beats) { const at = offset + b; if (at <= t) last = at; else break; }
  return last === -Infinity ? 0 : Math.exp(-(t - last) / 0.14);
}

interface Pose { x: number; y: number; w: number; h: number; ax: number; ay: number; scale: number; rotation: number; opacity: number }
function poseOf(l: StudioLayer, local: number, lc: LayerContext, defaultsFull: boolean): Pose {
  const n = (p: string, d: number) => valueAt(l, p, local, lc.brand, d) as number;
  const pulse = l.pulse ? 1 + 0.18 * l.pulse * beatPulse(lc.beats, lc.offset ?? 0, lc.time) : 1;
  return { x: n("x", 0.5), y: n("y", 0.5), w: n("w", defaultsFull ? 1 : 0.8), h: n("h", defaultsFull ? 1 : 0.2), ax: l.ax ?? 0.5, ay: l.ay ?? 0.5,
    scale: Math.max(0, n("scale", 1)) * pulse, rotation: n("rotation", 0), opacity: clamp01(n("opacity", 1)) };
}
/** Moves the canvas so that the layer's box is at (−ax·bw, −ay·bh) around its anchor. */
function place(ctx: Ctx, pose: Pose, W: number, H: number) {
  ctx.translate(pose.x * W, pose.y * H);
  if (pose.rotation) ctx.rotate(pose.rotation * Math.PI / 180);
  if (pose.scale !== 1) ctx.scale(pose.scale, pose.scale);
}

const rtl = /[֐-ࣿיִ-﷿ﹰ-ﻼ]/;
function formatCount(l: StudioLayer, progress: number) {
  const c = l.count!, v = c.from + (c.to - c.from) * progress, d = c.decimals ?? 0;
  const fixed = v.toFixed(d), [whole, frac] = fixed.split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  return (c.prefix ?? "") + grouped + (frac ? "," + frac : "") + (c.suffix ?? "");
}

/** Text of a layer in its box: the largest size that fits on one line down to 55 %, then wrapped (4 lines at most). */
function drawText(ctx: Ctx, l: StudioLayer, local: number, lc: LayerContext, bw: number, bh: number, W: number, H: number) {
  const progress = clamp01(valueAt(l, "progress", local, lc.brand, 1) as number);
  let content = l.count ? formatCount(l, progress) : l.text ?? "";
  if (l.upper) content = content.toLocaleUpperCase();
  if (!content.trim()) return;
  const wanted = (valueAt(l, "size", local, lc.brand, 0.06) as number) * H, weight = l.weight ?? 700;
  const family = fontStack[l.font ?? "sans"];
  const fontAt = (s: number) => `${weight} ${Math.max(1, Math.round(s))}px ${family}`;
  ctx.textBaseline = "middle";
  const right = rtl.test(content);
  ctx.direction = right ? "rtl" : "ltr";
  const measure = (s: number) => { ctx.font = fontAt(s); return ctx.measureText(content).width; };
  const size = fitText(measure, bw, wanted, wanted * 0.55);
  ctx.font = fontAt(size);
  const lines: string[] = [];
  if (ctx.measureText(content).width <= bw) lines.push(content);
  else {
    let line = "";
    for (const word of content.split(/\s+/)) {
      const next = line ? line + " " + word : word;
      if (line && ctx.measureText(next).width > bw) { lines.push(line); line = word; } else line = next;
    }
    if (line) lines.push(line);
  }
  const shown = lines.slice(0, 4);
  const lead = size * 1.15, top = -(l.ay ?? 0.5) * bh + bh / 2 - (shown.length - 1) * lead / 2;
  const align = l.align ?? "center";
  const xFor = (width: number) => {
    const left = -(l.ax ?? 0.5) * bw;
    return align === "left" ? (right ? left + width : left) : align === "right" ? (right ? left + bw : left + bw - width) : left + (bw - width) / 2 + (right ? width : 0);
  };
  ctx.fillStyle = valueAt(l, "color", local, lc.brand, "#ffffff") as string;
  ctx.textAlign = right ? "right" : "left";
  const reveal = l.count ? undefined : l.reveal;
  const total = shown.reduce((n, s) => n + Array.from(s).length, 0);
  let before = 0;
  shown.forEach((line, i) => {
    const width = ctx.measureText(line).width, x = xFor(width), y = top + i * lead;
    const chars = Array.from(line);
    if (!reveal || progress >= 1) ctx.fillText(line, x, y);
    else if (reveal === "letters") {
      // Letters appear in reading order; the newest one fades in.
      const visible = progress * total - before;
      if (visible > 0) {
        const whole = Math.floor(visible), part = chars.slice(0, whole).join("");
        ctx.fillText(part, x, y);
        if (whole < chars.length) {
          const offset = ctx.measureText(part).width * (right ? -1 : 1);
          ctx.globalAlpha *= visible - whole;
          ctx.fillText(chars[whole], x + offset, y);
          ctx.globalAlpha /= Math.max(0.0001, visible - whole);
        }
      }
    } else if (reveal === "words") {
      const words = line.split(" "), count = shown.join(" ").split(" ").length;
      const firstWord = shown.slice(0, i).join(" ").split(" ").filter(Boolean).length;
      let dx = 0;
      words.forEach((word, k) => {
        const appear = clamp01(progress * count - (firstWord + k));
        if (appear > 0) {
          ctx.save();
          ctx.globalAlpha *= appear;
          ctx.fillText(word, x + dx * (right ? -1 : 1), y + (1 - easings.cubicOut(appear)) * size * 0.4);
          ctx.restore();
        }
        dx += ctx.measureText(word + " ").width;
      });
    } else if (reveal === "rise") {
      // Each line rises from behind an invisible edge, one after the other.
      const appear = easings.cubicOut(clamp01(progress * (shown.length + 0.6) - i * 0.8));
      ctx.save();
      ctx.beginPath(); ctx.rect(-bw * 2, y - lead / 2, bw * 4, lead); ctx.clip();
      ctx.fillText(line, x, y + (1 - appear) * lead);
      ctx.restore();
    } else if (reveal === "wipe") {
      ctx.save();
      const start = right ? x - width : x;
      ctx.beginPath();
      if (right) ctx.rect(start + width * (1 - progress), y - lead, width * progress + 2, lead * 2);
      else ctx.rect(start - 2, y - lead, width * progress + 2, lead * 2);
      ctx.clip();
      ctx.fillText(line, x, y);
      ctx.restore();
    }
    before += chars.length;
  });
  void W;
}

function shapePath(ctx: Ctx, l: StudioLayer, x: number, y: number, bw: number, bh: number, radius: number): number {
  const shape = l.shape ?? "rect";
  ctx.beginPath();
  if (shape === "rect") {
    const r = Math.min(bw, bh) * radius;
    if (r > 0 && typeof ctx.roundRect === "function") ctx.roundRect(x, y, bw, bh, r); else ctx.rect(x, y, bw, bh);
    return 2 * (bw + bh);
  }
  if (shape === "ellipse" || shape === "ring") {
    const rx = bw / 2, ry = bh / 2;
    if (shape === "ring") return 0;
    ctx.ellipse(x + rx, y + ry, Math.max(0, rx), Math.max(0, ry), 0, 0, Math.PI * 2);
    return Math.PI * (3 * (rx + ry) - Math.sqrt((3 * rx + ry) * (rx + 3 * ry)));
  }
  if (shape === "polygon" || shape === "star") {
    const n = l.sides ?? (shape === "star" ? 5 : 6), points = shape === "star" ? n * 2 : n, cx = x + bw / 2, cy = y + bh / 2;
    let length = 0, px = 0, py = 0;
    for (let i = 0; i <= points; i++) {
      const k = i % points, r = shape === "star" && k % 2 ? 0.45 : 1, a = -Math.PI / 2 + k * 2 * Math.PI / points;
      const qx = cx + Math.cos(a) * bw / 2 * r, qy = cy + Math.sin(a) * bh / 2 * r;
      if (i === 0) ctx.moveTo(qx, qy); else { ctx.lineTo(qx, qy); length += Math.hypot(qx - px, qy - py); }
      px = qx; py = qy;
    }
    ctx.closePath();
    return length;
  }
  // line and arrow: a polyline through the points (shares of the box).
  const pts = l.points ?? [[0, 0.5], [1, 0.5]];
  let length = 0;
  pts.forEach(([u, v], i) => {
    const qx = x + u * bw, qy = y + v * bh;
    if (i === 0) ctx.moveTo(qx, qy); else { const [pu, pv] = pts[i - 1]; length += Math.hypot(qx - (x + pu * bw), qy - (y + pv * bh)); ctx.lineTo(qx, qy); }
  });
  return length;
}

function drawShape(ctx: Ctx, l: StudioLayer, local: number, lc: LayerContext, bw: number, bh: number, W: number, H: number) {
  const x = -(l.ax ?? 0.5) * bw, y = -(l.ay ?? 0.5) * bh;
  const radius = valueAt(l, "radius", local, lc.brand, 0) as number;
  const trim = clamp01(valueAt(l, "trim", local, lc.brand, 1) as number);
  const fill = l.fill === "none" ? "" : valueAt(l, "fill", local, lc.brand, l.shape === "line" || l.shape === "arrow" || l.shape === "ring" ? "" : "#ffffff") as string;
  const stroke = l.stroke ? valueAt(l, "stroke", local, lc.brand, "#ffffff") as string : "";
  const sw = (valueAt(l, "strokeWidth", local, lc.brand, l.shape === "line" || l.shape === "arrow" || l.shape === "ring" ? 0.012 : 0) as number) * Math.min(W, H);
  ctx.lineCap = "round"; ctx.lineJoin = "round";
  if (l.shape === "ring") {
    const r = Math.max(0, Math.min(bw, bh) / 2 - sw / 2), cx = x + bw / 2, cy = y + bh / 2;
    ctx.lineWidth = sw;
    if (fill) { ctx.strokeStyle = fill; ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke(); }
    if (trim > 0) { ctx.strokeStyle = stroke || "#ffffff"; ctx.beginPath(); ctx.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + trim * Math.PI * 2); ctx.stroke(); }
    return;
  }
  const length = shapePath(ctx, l, x, y, bw, bh, radius);
  if (fill && l.shape !== "line" && l.shape !== "arrow") { ctx.fillStyle = fill; ctx.fill(); }
  const ink = stroke || (l.shape === "line" || l.shape === "arrow" ? fill || "#ffffff" : "");
  if (ink && sw > 0 && trim > 0) {
    ctx.strokeStyle = ink;
    ctx.lineWidth = sw;
    if (trim < 1) ctx.setLineDash([length * trim, length + sw * 4]);
    ctx.stroke();
    ctx.setLineDash([]);
    if (l.shape === "arrow" && trim > 0.92) {
      // The head appears when the line has almost finished drawing.
      const pts = l.points ?? [[0, 0.5], [1, 0.5]], [u1, v1] = pts[pts.length - 2], [u2, v2] = pts[pts.length - 1];
      const ex = x + u2 * bw, ey = y + v2 * bh, angle = Math.atan2((v2 - v1) * bh, (u2 - u1) * bw), head = sw * 3.2 * clamp01((trim - 0.92) / 0.08);
      ctx.beginPath();
      ctx.moveTo(ex - Math.cos(angle - 0.5) * head, ey - Math.sin(angle - 0.5) * head);
      ctx.lineTo(ex, ey);
      ctx.lineTo(ex - Math.cos(angle + 0.5) * head, ey - Math.sin(angle + 0.5) * head);
      ctx.stroke();
    }
  }
}

/** One layer drawn on `ctx` (already placed at its anchor), without its effects, mask or opacity. */
function drawContent(ctx: Ctx, l: StudioLayer, local: number, lc: LayerContext, pose: Pose, W: number, H: number, family: StudioLayer[], depth: number) {
  const bw = pose.w * W, bh = pose.h * H;
  if (l.kind === "text") drawText(ctx, l, local, lc, bw, bh, W, H);
  else if (l.kind === "shape") drawShape(ctx, l, local, lc, bw, bh, W, H);
  else if (l.kind === "solid") {
    ctx.fillStyle = valueAt(l, "fill", local, lc.brand, "#000000") as string;
    ctx.fillRect(-pose.ax * bw, -pose.ay * bh, bw, bh);
  } else if (l.kind === "background") {
    const colors: [string, string, string] = [valueAt(l, "fill", local, lc.brand, colorOf("@1", lc.brand, "#6c4cf5")) as string,
      valueAt(l, "color", local, lc.brand, colorOf("@2", lc.brand, "#ffcf3d")) as string, valueAt(l, "stroke", local, lc.brand, colorOf("@3", lc.brand, "#ffffff")) as string];
    drawBackground(ctx, l.bg ?? "gradient", colors, -pose.ax * bw, -pose.ay * bh, bw, bh, local, l.speed ?? 1, l.seed ?? 1);
  } else if (l.kind === "group") {
    // The group's children, on its own clock; the canvas is moved back so they use frame coordinates.
    ctx.translate(-pose.ax * W, -pose.ay * H);
    drawList(ctx, family.filter(c => c.parent === l.id), family, local, lc, W, H, depth + 1);
  }
}

/** Draws the layers of `list` that are visible at `clock` seconds (film time, or the time inside their group). */
function drawList(ctx: Ctx, list: StudioLayer[], family: StudioLayer[], clock: number, lc: LayerContext, W: number, H: number, depth: number) {
  const usedAsMask = new Set(list.map(l => l.mask).filter(Boolean));
  for (const l of list) {
    if (l.off || usedAsMask.has(l.id) || clock < l.start || clock >= l.start + l.length) continue;
    const local = clock - l.start;
    const full = l.kind === "solid" || l.kind === "background" || l.kind === "adjust" || l.kind === "group";
    const pose = poseOf(l, local, lc, full);
    if (pose.opacity <= 0) continue;
    if (l.kind === "adjust") {
      // Everything already drawn changes under the layer's box (with its opacity).
      const snap = surface("layer:adjust:" + depth, W, H);
      snap.ctx.drawImage(ctx.canvas, 0, 0);
      for (const fx of l.effects ?? []) applyEffect(snap.ctx, fx, W, H, lc.time);
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha *= pose.opacity;
      ctx.beginPath(); ctx.rect((pose.x - pose.ax * pose.w) * W, (pose.y - pose.ay * pose.h) * H, pose.w * W, pose.h * H); ctx.clip();
      ctx.globalCompositeOperation = blendOp[l.blend ?? "normal"];
      ctx.drawImage(snap.canvas, 0, 0);
      ctx.restore();
      continue;
    }
    const mask = l.mask ? list.find(m => m.id === l.mask) : undefined;
    const shadow = l.effects?.find(fx => fx.id === "shadow");
    const fancy = !!(l.effects?.some(fx => fx.id !== "shadow") || mask || (l.blend && l.blend !== "normal") || shadow || (l.kind === "group" && pose.opacity < 1));
    const base = ctx.getTransform();
    if (!fancy) {
      ctx.save();
      ctx.globalAlpha *= pose.opacity;
      place(ctx, pose, W, H);
      drawContent(ctx, l, local, lc, pose, W, H, family, depth);
      ctx.restore();
      continue;
    }
    // Drawn on its own surface first (same transform), then effects, mask, and composited with blend and shadow.
    const own = surface("layer:own:" + depth, W, H);
    own.ctx.setTransform(base);
    place(own.ctx, pose, W, H);
    drawContent(own.ctx, l, local, lc, pose, W, H, family, depth);
    own.ctx.setTransform(1, 0, 0, 1, 0, 0);
    const effects = (l.effects ?? []).filter(fx => fx.id !== "shadow");
    if (effects.length) {
      const keep = surface("layer:alpha:" + depth, W, H);
      keep.ctx.drawImage(own.canvas, 0, 0);
      for (const fx of effects) {
        applyEffect(own.ctx, fx, W, H, lc.time);
        if (!spills.has(fx.id)) {
          own.ctx.save();
          own.ctx.globalCompositeOperation = "destination-in";
          own.ctx.drawImage(keep.canvas, 0, 0);
          own.ctx.restore();
        }
      }
    }
    if (mask && !(clock < mask.start || clock >= mask.start + mask.length) && !mask.off) {
      const m = surface("layer:mask:" + depth, W, H), mLocal = clock - mask.start;
      const mPose = poseOf(mask, mLocal, lc, mask.kind === "solid" || mask.kind === "background");
      m.ctx.setTransform(base);
      m.ctx.globalAlpha = mPose.opacity;
      place(m.ctx, mPose, W, H);
      drawContent(m.ctx, mask, mLocal, lc, mPose, W, H, family, depth);
      own.ctx.save();
      own.ctx.globalCompositeOperation = l.maskInvert ? "destination-out" : "destination-in";
      if(l.maskFeather)own.ctx.filter=`blur(${Math.max(.5,Math.min(W,H)*l.maskFeather)}px)`;
      own.ctx.drawImage(m.canvas, 0, 0);
      own.ctx.restore();
    } else if (mask && !l.maskInvert) continue;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha *= pose.opacity;
    ctx.globalCompositeOperation = blendOp[l.blend ?? "normal"];
    if (shadow) {
      const unit = Math.min(W, H);
      ctx.shadowColor = colorOf(shadow.color, lc.brand, "#000000") + Math.round(clamp01(shadow.amount) * 200).toString(16).padStart(2, "0");
      ctx.shadowBlur = unit * 0.03 * (0.4 + shadow.amount);
      ctx.shadowOffsetX = unit * 0.008;
      ctx.shadowOffsetY = unit * 0.014;
    }
    ctx.drawImage(own.canvas, 0, 0);
    ctx.restore();
  }
}

/** The motion layers of a montage at film time `time`, drawn over what is already on the canvas. */
export function drawLayers(ctx: Ctx, layers: StudioLayer[] | undefined, lc: LayerContext, W: number, H: number) {
  if (!layers?.length) return;
  ctx.save();
  drawList(ctx, layers.filter(l => !l.parent), layers, lc.time, lc, W, H, 0);
  ctx.restore();
}
