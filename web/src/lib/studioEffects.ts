/**
 * The studio's own looks, light effects and procedural backgrounds (F20), written by the team from general image
 * processing: hashed value noise, blend modes, box blurs made of scaled copies, per-pixel colour maps. Every function
 * is a pure function of the frame's time and the effect's stored seed, so the preview and the export (which runs this
 * same file in a headless browser, server/src/studiocanvassource.ts) draw the same picture, and an export made twice
 * gives the same frames.
 *
 * This module must not import anything at run time except studio modules (the export inlines them as data URLs).
 */
import type { StudioEffect } from "../../../server/src/studioeffects.ts";
import { surface } from "./studioPresets.ts";
import { gradePixels, isNeutralGrade } from "./studioGrade.ts";

type Ctx = CanvasRenderingContext2D;
const clamp01 = (n: number) => (n <= 0 ? 0 : n >= 1 ? 1 : n);

/** A small, fast integer hash → 0–1 (the same on every machine). */
export function hash01(a: number, b = 0, c = 0): number {
  let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
/** Smooth value noise on a grid, 0–1. */
export function noise2(x: number, y: number, seed: number): number {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash01(xi, yi, seed), b = hash01(xi + 1, yi, seed), c = hash01(xi, yi + 1, seed), d = hash01(xi + 1, yi + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
/** Three octaves of value noise, 0–1. */
export const fbm = (x: number, y: number, seed: number) =>
  (noise2(x, y, seed) * 0.57 + noise2(x * 2.03, y * 2.03, seed + 17) * 0.29 + noise2(x * 4.01, y * 4.01, seed + 41) * 0.14);

export function rgbOf(color: string): [number, number, number] {
  const m = /^rgb\((\d+),(\d+),(\d+)\)$/.exec(color);
  if (m) return [+m[1], +m[2], +m[3]];
  const n = parseInt(color.replace("#", ""), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** A soft copy of `source` (drawn small in two steps, then stretched back): a portable blur. */
function soft(source: CanvasImageSource, w: number, h: number, factor: number, role: string) {
  const f = Math.max(1, factor);
  const mid = surface(role + ":m", Math.max(4, Math.round(w / Math.sqrt(f))), Math.max(4, Math.round(h / Math.sqrt(f))));
  mid.ctx.imageSmoothingEnabled = true; mid.ctx.imageSmoothingQuality = "high";
  mid.ctx.drawImage(source, 0, 0, mid.canvas.width, mid.canvas.height);
  const small = surface(role + ":s", Math.max(2, Math.round(w / f)), Math.max(2, Math.round(h / f)));
  small.ctx.imageSmoothingEnabled = true; small.ctx.imageSmoothingQuality = "high";
  small.ctx.drawImage(mid.canvas, 0, 0, small.canvas.width, small.canvas.height);
  return small.canvas;
}
function stretch(ctx: Ctx, img: CanvasImageSource, w: number, h: number) {
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0, w, h);
}
/** A copy of the canvas as it is now. */
function snapshot(ctx: Ctx, w: number, h: number, role: string) {
  const s = surface(role, w, h);
  s.ctx.drawImage(ctx.canvas, 0, 0, w, h);
  return s.canvas;
}

// The grain tile of each seed: 128 × 128 grey noise, built once.
const grainTiles = new Map<number, HTMLCanvasElement>();
function grainTile(seed: number) {
  let tile = grainTiles.get(seed);
  if (tile) return tile;
  tile = document.createElement("canvas");
  tile.width = tile.height = 128;
  const c = tile.getContext("2d")!, img = c.createImageData(128, 128);
  for (let i = 0; i < 128 * 128; i++) {
    const v = Math.round(hash01(i, seed, 7) * 255);
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v;
    img.data[i * 4 + 3] = 255;
  }
  c.putImageData(img, 0, 0);
  grainTiles.set(seed, tile);
  return tile;
}

/** Changes every pixel of the canvas with `map` (r, g, b in 0–255 → the new colour written into `out`). */
function perPixel(ctx: Ctx, w: number, h: number, map: (r: number, g: number, b: number, out: number[]) => void) {
  const img = ctx.getImageData(0, 0, w, h), d = img.data, out = [0, 0, 0];
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] === 0) continue;
    map(d[i], d[i + 1], d[i + 2], out);
    d[i] = out[0]; d[i + 1] = out[1]; d[i + 2] = out[2];
  }
  ctx.putImageData(img, 0, 0);
}
const luma = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/**
 * Draws one effect onto the whole canvas of `ctx` (the film, a layer's own surface, or what lies under an adjustment
 * layer). `t` is the film's time in seconds. Layer-only effects (shadow) are applied when the layer is composited.
 */
export function applyEffect(ctx: Ctx, fx: StudioEffect, w: number, h: number, t: number) {
  const a = clamp01(fx.amount), seed = fx.seed, speed = fx.speed ?? 1, unit = Math.min(w, h);
  if (a <= 0 || fx.id === "shadow") return;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  switch (fx.id) {
    case "grain": {
      // A fresh grain pattern 24 times a second (at speed 1), placed by a hash of the frame number.
      const frame = Math.floor(t * 24 * Math.max(0.05, speed)), tile = grainTile(seed);
      const pattern = ctx.createPattern(tile, "repeat")!, cell = Math.max(1, unit / 540);
      pattern.setTransform(new DOMMatrix([cell, 0, 0, cell, Math.floor(hash01(frame, seed) * 128) * cell, Math.floor(hash01(frame, seed, 3) * 128) * cell]));
      ctx.globalCompositeOperation = "overlay";
      ctx.globalAlpha = 0.55 * a;
      ctx.fillStyle = pattern;
      ctx.fillRect(0, 0, w, h);
      break;
    }
    case "vignette": {
      const g = ctx.createRadialGradient(w / 2, h / 2, unit * 0.25, w / 2, h / 2, Math.hypot(w, h) * 0.56);
      g.addColorStop(0, "rgba(0,0,0,0)");
      g.addColorStop(1, `rgba(0,0,0,${0.9 * a})`);
      ctx.globalCompositeOperation = "source-atop";
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      break;
    }
    case "leaks": {
      // Two or three warm blooms drifting slowly over the frame, added with a screen blend.
      const [r, g, b] = rgbOf(fx.color ?? "#ff8a3d");
      ctx.globalCompositeOperation = "screen";
      for (let i = 0; i < 3; i++) {
        const phase = t * 0.07 * speed + hash01(seed, i) * 6.28;
        const cx = w * (0.5 + 0.55 * Math.sin(phase + i * 2.1)), cy = h * (0.5 + 0.45 * Math.cos(phase * 0.8 + i * 1.3));
        const radius = unit * (0.45 + 0.35 * hash01(seed, i, 2));
        const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
        const alpha = a * (0.55 + 0.25 * Math.sin(phase * 1.7 + i));
        grad.addColorStop(0, `rgba(${r},${g},${b},${clamp01(alpha)})`);
        grad.addColorStop(0.5, `rgba(${r},${Math.round(g * 0.75)},${Math.round(b * 0.5)},${clamp01(alpha * 0.35)})`);
        grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, w, h);
      }
      break;
    }
    case "glow": {
      // Highlights only: the soft copy is multiplied by itself (dark parts get darker), then screened on top.
      const s = surface("fx:glow", Math.max(4, Math.round(w / 12)), Math.max(4, Math.round(h / 12)));
      s.ctx.drawImage(soft(ctx.canvas, w, h, 12, "fx:glowsoft"), 0, 0, s.canvas.width, s.canvas.height);
      s.ctx.globalCompositeOperation = "multiply";
      s.ctx.drawImage(s.canvas, 0, 0);
      s.ctx.drawImage(s.canvas, 0, 0);
      ctx.globalCompositeOperation = "screen";
      ctx.globalAlpha = Math.min(1, a * 1.3);
      stretch(ctx, s.canvas, w, h);
      break;
    }
    case "dream": {
      const blurred = soft(ctx.canvas, w, h, 10, "fx:dream");
      ctx.globalCompositeOperation = "screen";
      ctx.globalAlpha = 0.7 * a;
      stretch(ctx, blurred, w, h);
      ctx.globalCompositeOperation = "saturation";
      ctx.globalAlpha = 0.25 * a;
      ctx.fillStyle = "#808080";
      ctx.fillRect(0, 0, w, h);
      break;
    }
    case "blur": {
      const blurred = soft(ctx.canvas, w, h, 1 + a * 22, "fx:blur");
      ctx.globalCompositeOperation = "copy";
      stretch(ctx, blurred, w, h);
      break;
    }
    case "chroma": case "vhs": {
      // Colour split: the red and the cyan parts of the picture drawn apart (more at the edges than in the middle).
      const src = snapshot(ctx, w, h, "fx:chroma-src");
      const red = surface("fx:chroma-r", w, h), cyan = surface("fx:chroma-c", w, h);
      for (const [layer, color] of [[red, "#ff0000"], [cyan, "#00ffff"]] as const) {
        layer.ctx.drawImage(src, 0, 0);
        layer.ctx.globalCompositeOperation = "multiply";
        layer.ctx.fillStyle = color;
        layer.ctx.fillRect(0, 0, w, h);
        layer.ctx.globalCompositeOperation = "destination-in";
        layer.ctx.drawImage(src, 0, 0);
      }
      const k = (fx.id === "vhs" ? 0.006 : 0.014) * a;
      ctx.globalCompositeOperation = "copy";
      if (fx.id === "vhs") {
        ctx.drawImage(cyan.canvas, 0, 0);
        ctx.globalCompositeOperation = "lighter";
        ctx.drawImage(red.canvas, unit * k * 1.6, 0);
      } else {
        ctx.drawImage(cyan.canvas, w * k / 2, h * k / 2, w * (1 - k), h * (1 - k));
        ctx.globalCompositeOperation = "lighter";
        ctx.drawImage(red.canvas, -w * k / 2, -h * k / 2, w * (1 + k), h * (1 + k));
      }
      if (fx.id === "vhs") {
        // Tracking wobble: bands of rows shifted sideways, a soft noise line rolling down, and scan lines.
        const bands = 36, band = h / bands, wobble = snapshot(ctx, w, h, "fx:vhs-src"), frame = Math.floor(t * 30 * Math.max(0.1, speed));
        ctx.globalCompositeOperation = "source-over";
        for (let i = 0; i < bands; i++) {
          const dx = (noise2(i * 0.35, frame * 0.08, seed) - 0.5) * unit * 0.012 * a;
          ctx.drawImage(wobble, 0, i * band, w, band + 1, dx, i * band, w, band + 1);
        }
        ctx.globalCompositeOperation = "source-over";
        const roll = ((t * 0.18 * speed + hash01(seed)) % 1) * h;
        const g = ctx.createLinearGradient(0, roll - unit * 0.03, 0, roll + unit * 0.03);
        g.addColorStop(0, "rgba(255,255,255,0)"); g.addColorStop(0.5, `rgba(255,255,255,${0.18 * a})`); g.addColorStop(1, "rgba(255,255,255,0)");
        ctx.fillStyle = g;
        ctx.fillRect(0, roll - unit * 0.03, w, unit * 0.06);
        ctx.fillStyle = `rgba(0,0,0,${0.22 * a})`;
        const step = Math.max(2, Math.round(h / 320));
        for (let y = 0; y < h; y += step * 2) ctx.fillRect(0, y, w, step);
      }
      break;
    }
    case "mosaic": {
      const cell = Math.max(2, Math.round(unit * (0.006 + 0.05 * a)));
      const small = surface("fx:mosaic", Math.max(1, Math.round(w / cell)), Math.max(1, Math.round(h / cell)));
      small.ctx.imageSmoothingEnabled = true;
      small.ctx.drawImage(ctx.canvas, 0, 0, small.canvas.width, small.canvas.height);
      ctx.globalCompositeOperation = "copy";
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(small.canvas, 0, 0, w, h);
      break;
    }
    case "halftone": {
      // Ink dots on paper: each cell's dot grows with the darkness of the picture there.
      const cell = Math.max(3, unit * (0.008 + 0.022 * a));
      const cols = Math.ceil(w / cell), rows = Math.ceil(h / cell);
      const small = surface("fx:halftone", cols, rows);
      small.ctx.imageSmoothingEnabled = true;
      small.ctx.drawImage(ctx.canvas, 0, 0, cols, rows);
      const d = small.ctx.getImageData(0, 0, cols, rows).data;
      ctx.globalCompositeOperation = "source-atop";
      ctx.fillStyle = "#f6f1e6";
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = fx.color ?? "#111111";
      ctx.beginPath();
      for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
        const i = (y * cols + x) * 4, dark = 1 - luma(d[i], d[i + 1], d[i + 2]) / 255;
        const r = cell * 0.62 * Math.sqrt(dark);
        if (r < 0.3) continue;
        const cx = (x + 0.5) * cell + (y % 2 ? cell / 2 : 0), cy = (y + 0.5) * cell;
        ctx.moveTo(cx + r, cy);
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
      }
      ctx.fill();
      break;
    }
    case "duotone": {
      const [r1, g1, b1] = rgbOf(fx.color ?? "#1d1647"), [r2, g2, b2] = rgbOf(fx.color2 ?? "#ffcf3d");
      perPixel(ctx, w, h, (r, g, b, out) => {
        const l = luma(r, g, b) / 255;
        out[0] = r + (r1 + (r2 - r1) * l - r) * a;
        out[1] = g + (g1 + (g2 - g1) * l - g) * a;
        out[2] = b + (b1 + (b2 - b1) * l - b) * a;
      });
      break;
    }
    case "poster": {
      const levels = Math.max(2, Math.round(8 - 6 * a)), q = 255 / (levels - 1);
      perPixel(ctx, w, h, (r, g, b, out) => { out[0] = Math.round(r / q) * q; out[1] = Math.round(g / q) * q; out[2] = Math.round(b / q) * q; });
      break;
    }
    case "mono": {
      // Black and white with a steeper contrast curve around the middle grey.
      const k = 1 + 1.6 * a;
      perPixel(ctx, w, h, (r, g, b, out) => {
        const l = luma(r, g, b), v = Math.max(0, Math.min(255, (l - 128) * k + 128));
        out[0] = r + (v - r) * Math.min(1, a * 1.25); out[1] = g + (v - g) * Math.min(1, a * 1.25); out[2] = b + (v - b) * Math.min(1, a * 1.25);
      });
      break;
    }
    case "grade": {
      if (isNeutralGrade(fx.grade)) break;
      const img = ctx.getImageData(0, 0, w, h);
      gradePixels(img.data, fx.grade, a);
      ctx.putImageData(img, 0, 0);
      break;
    }
    case "sharpen": {
      const img = ctx.getImageData(0, 0, w, h), d = img.data, src = new Uint8ClampedArray(d), k = 1.4 * a, row = w * 4;
      for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
        const i = y * row + x * 4;
        for (let c = 0; c < 3; c++) {
          const v = src[i + c];
          d[i + c] = v + k * (4 * v - src[i + c - 4] - src[i + c + 4] - src[i + c - row] - src[i + c + row]);
        }
      }
      ctx.putImageData(img, 0, 0);
      break;
    }
    case "rain": {
      const n = Math.max(1, Math.round(130 * a)), sp = Math.max(0.05, speed), slant = unit * 0.035;
      ctx.globalCompositeOperation = "source-over";
      ctx.strokeStyle = `rgba(174,194,224,${0.38 * a})`;
      ctx.lineWidth = Math.max(1, unit * 0.0022);
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const x0 = hash01(i, seed) * (w + slant * 2) - slant;
        const fall = h * (0.75 + 0.65 * hash01(i, seed, 1)) * sp;
        const y = ((hash01(i, seed, 2) * h * 1.25 + t * fall) % (h * 1.25)) - h * 0.12;
        const len = unit * (0.03 + 0.05 * hash01(i, seed, 3));
        ctx.moveTo(x0, y); ctx.lineTo(x0 - slant, y + len);
      }
      ctx.stroke();
      break;
    }
    case "snow": {
      const n = Math.max(1, Math.round(140 * a)), sp = Math.max(0.05, speed);
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const fall = h * (0.05 + 0.09 * hash01(i, seed, 1)) * sp;
        const y = (hash01(i, seed, 2) * h + t * fall) % h;
        const x = hash01(i, seed) * w + Math.sin(t * (0.6 + hash01(i, seed, 4)) * sp + i) * unit * 0.025;
        const r = Math.max(0.7, unit * (0.0018 + 0.0042 * hash01(i, seed, 3)));
        ctx.globalAlpha = a * (0.35 + 0.65 * hash01(i, seed, 5));
        ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, Math.PI * 2);
      }
      ctx.fill();
      ctx.globalAlpha = 1;
      break;
    }
    case "dust": {
      const n = Math.max(1, Math.round(80 * a)), sp = Math.max(0.05, speed);
      ctx.globalCompositeOperation = "screen";
      ctx.fillStyle = "#fff3d9";
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const ph = t * (0.12 + 0.25 * hash01(i, seed, 5)) * sp + hash01(i, seed, 6) * 6.28;
        const x = (hash01(i, seed) + 0.08 * Math.sin(ph)) * w % w, y = (hash01(i, seed, 2) + 0.08 * Math.cos(ph * 0.8)) * h % h;
        const r = Math.max(1, unit * (0.008 + 0.026 * hash01(i, seed, 3)));
        ctx.globalAlpha = a * (0.10 + 0.22 * hash01(i, seed, 4));
        ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, Math.PI * 2);
      }
      ctx.fill();
      ctx.globalAlpha = 1;
      break;
    }
    case "sparks": {
      const n = Math.max(1, Math.round(70 * a)), sp = Math.max(0.05, speed);
      const [r, g, b] = rgbOf(fx.color ?? "#ffd27a");
      ctx.globalCompositeOperation = "lighter";
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const fall = h * (0.25 + 0.5 * hash01(i, seed, 1)) * sp;
        const y = (hash01(i, seed, 2) * h + t * fall) % h;
        const x = hash01(i, seed) * w + Math.sin(t * 3 * sp + i * 1.7) * unit * 0.01;
        const tw = 0.35 + 0.65 * Math.abs(Math.sin(t * (5 + 9 * hash01(i, seed, 4)) * sp + i));
        const rad = Math.max(0.8, unit * (0.0015 + 0.003 * hash01(i, seed, 3)));
        ctx.globalAlpha = a * tw;
        ctx.moveTo(x + rad, y); ctx.arc(x, y, rad, 0, Math.PI * 2);
      }
      ctx.fill();
      ctx.globalAlpha = 1;
      break;
    }
    case "wave": {
      const src = snapshot(ctx, w, h, "fx:wave-src"), bands = 36, band = h / bands, sp = Math.max(0.05, speed);
      ctx.globalCompositeOperation = "copy";
      for (let i = 0; i < bands; i++) {
        const dx = Math.sin(i * 0.55 + t * 2.2 * sp + seed) * unit * 0.018 * a;
        ctx.drawImage(src, 0, i * band, w, band + 1, dx, i * band, w, band + 1);
      }
      break;
    }
    case "shake": {
      const src = snapshot(ctx, w, h, "fx:shake-src"), frame = Math.floor(t * 24 * Math.max(0.05, speed));
      const dx = (noise2(frame * 0.7, seed, 5) - 0.5) * unit * 0.035 * a;
      const dy = (noise2(frame * 0.7, seed + 9, 6) - 0.5) * unit * 0.022 * a;
      const mx = unit * 0.04 * a;
      ctx.globalCompositeOperation = "copy";
      ctx.drawImage(src, -mx + dx, -mx + dy, w + mx * 2, h + mx * 2);
      break;
    }
    case "shine": {
      // A bright diagonal band sweeping across what is drawn (only where something is drawn).
      const pos = ((t * 0.45 * Math.max(0.05, speed) + hash01(seed)) % 1.6) - 0.3;
      const [r, g, b] = rgbOf(fx.color ?? "#ffffff");
      const x = pos * (w + h), grad = ctx.createLinearGradient(x - unit * 0.18, 0, x + unit * 0.18, unit * 0.36);
      grad.addColorStop(0, `rgba(${r},${g},${b},0)`); grad.addColorStop(0.5, `rgba(${r},${g},${b},${0.85 * a})`); grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
      ctx.globalCompositeOperation = "source-atop";
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
      break;
    }
  }
  ctx.restore();
}

export function applyEffects(ctx: Ctx, list: readonly StudioEffect[] | undefined, w: number, h: number, t: number) {
  for (const fx of list ?? []) applyEffect(ctx, fx, w, h, t);
}

/**
 * A procedural background filling (bx, by, bw, bh): moving gradient, noise clouds, waves, grid, dots, stars or drifting
 * shapes, in three colours (the brand's by default). `t` is the layer's own time.
 */
export function drawBackground(ctx: Ctx, kind: string, colors: [string, string, string], bx: number, by: number, bw: number, bh: number, t: number, speed: number, seed: number) {
  const [c1, c2, c3] = colors.map(rgbOf), rgb = (c: number[], alpha = 1) => `rgba(${c[0]},${c[1]},${c[2]},${alpha})`;
  const s = t * speed, unit = Math.min(bw, bh);
  ctx.save();
  ctx.beginPath(); ctx.rect(bx, by, bw, bh); ctx.clip();
  ctx.fillStyle = rgb(c1);
  ctx.fillRect(bx, by, bw, bh);
  if (kind === "gradient") {
    const angle = s * 0.25 + hash01(seed) * 6.28, cx = bx + bw / 2, cy = by + bh / 2, r = Math.hypot(bw, bh) / 2;
    const g = ctx.createLinearGradient(cx - Math.cos(angle) * r, cy - Math.sin(angle) * r, cx + Math.cos(angle) * r, cy + Math.sin(angle) * r);
    g.addColorStop(0, rgb(c1)); g.addColorStop(0.55 + 0.15 * Math.sin(s * 0.6), rgb(c2)); g.addColorStop(1, rgb(c3, 0.9));
    ctx.fillStyle = g;
    ctx.fillRect(bx, by, bw, bh);
  } else if (kind === "clouds") {
    const cols = 64, rows = Math.max(8, Math.round(cols * bh / bw)), cells = surface("bg:clouds", cols, rows);
    const img = cells.ctx.createImageData(cols, rows);
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      const n = fbm(x / 14 + s * 0.12, y / 14 - s * 0.05, seed), m = clamp01((n - 0.3) * 1.8), i = (y * cols + x) * 4;
      const mix = (k: number) => m < 0.5 ? c1[k] + (c2[k] - c1[k]) * m * 2 : c2[k] + (c3[k] - c2[k]) * (m - 0.5) * 2;
      img.data[i] = mix(0); img.data[i + 1] = mix(1); img.data[i + 2] = mix(2); img.data[i + 3] = 255;
    }
    cells.ctx.putImageData(img, 0, 0);
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
    ctx.drawImage(cells.canvas, bx, by, bw, bh);
  } else if (kind === "waves") {
    for (let i = 0; i < 5; i++) {
      const base = by + bh * (0.35 + i * 0.14), amp = bh * 0.05 * (1 + hash01(seed, i)), freq = (1.2 + i * 0.4) * Math.PI * 2 / bw;
      const shade = i / 4;
      ctx.fillStyle = rgb(c2.map((v, k) => v + (c3[k] - v) * shade), 0.55 + 0.1 * i);
      ctx.beginPath();
      ctx.moveTo(bx, by + bh);
      for (let x = 0; x <= bw; x += bw / 48) ctx.lineTo(bx + x, base + Math.sin(x * freq + s * (0.8 + 0.3 * i) + i) * amp);
      ctx.lineTo(bx + bw, by + bh);
      ctx.closePath();
      ctx.fill();
    }
  } else if (kind === "grid" || kind === "dots") {
    const step = unit / 9, ox = (s * step * 0.4) % step, oy = (s * step * 0.25) % step;
    ctx.strokeStyle = rgb(c2, 0.55);
    ctx.fillStyle = rgb(c2, 0.8);
    ctx.lineWidth = Math.max(1, unit * 0.003);
    ctx.beginPath();
    for (let x = bx - step + ox; x < bx + bw + step; x += step) for (let y = by - step + oy; y < by + bh + step; y += step) {
      if (kind === "grid") { ctx.moveTo(x, by); ctx.lineTo(x, by + bh); ctx.moveTo(bx, y); ctx.lineTo(bx + bw, y); }
      else {
        const r = step * (0.08 + 0.06 * Math.sin(s * 1.5 + (x + y) / step * 0.7));
        ctx.moveTo(x + r, y); ctx.arc(x, y, Math.max(0.5, r), 0, Math.PI * 2);
      }
    }
    if (kind === "grid") ctx.stroke(); else ctx.fill();
    const glow = ctx.createRadialGradient(bx + bw / 2, by + bh / 2, 0, bx + bw / 2, by + bh / 2, Math.hypot(bw, bh) / 2);
    glow.addColorStop(0, rgb(c3, 0.25)); glow.addColorStop(1, rgb(c1, 0.6));
    ctx.fillStyle = glow;
    ctx.fillRect(bx, by, bw, bh);
  } else if (kind === "stars") {
    for (let i = 0; i < 140; i++) {
      const x = bx + ((hash01(i, seed) + s * 0.004 * (1 + hash01(i, seed, 5))) % 1) * bw, y = by + hash01(i, seed, 1) * bh;
      const twinkle = 0.45 + 0.55 * Math.sin(s * (1 + 2 * hash01(i, seed, 2)) + i);
      ctx.fillStyle = rgb(i % 7 ? c3 : c2, clamp01(twinkle));
      const r = unit * (0.0015 + 0.004 * hash01(i, seed, 3));
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    }
  } else if (kind === "shapes") {
    for (let i = 0; i < 9; i++) {
      const phase = s * 0.12 * (0.6 + hash01(i, seed)) + hash01(i, seed, 4) * 6.28;
      const x = bx + bw * (0.5 + 0.45 * Math.sin(phase + i)), y = by + bh * (0.5 + 0.45 * Math.cos(phase * 0.7 + i * 2));
      const r = unit * (0.06 + 0.12 * hash01(i, seed, 2));
      ctx.fillStyle = rgb(i % 2 ? c2 : c3, 0.22 + 0.2 * hash01(i, seed, 6));
      ctx.save(); ctx.translate(x, y); ctx.rotate(phase);
      ctx.beginPath();
      if (i % 3 === 0) ctx.arc(0, 0, r, 0, Math.PI * 2);
      else if (i % 3 === 1) { ctx.moveTo(0, -r); ctx.lineTo(r * 0.87, r * 0.5); ctx.lineTo(-r * 0.87, r * 0.5); ctx.closePath(); }
      else ctx.rect(-r * 0.7, -r * 0.7, r * 1.4, r * 1.4);
      ctx.fill(); ctx.restore();
    }
  }
  ctx.restore();
}
