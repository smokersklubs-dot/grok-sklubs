/**
 * Stylised transitions between two shots (F20), drawn by the studio itself as a function of the transition's
 * progress `p` (0–1) and a seed: shape wipes (circle, diamond, diagonal bars), a liquid noise dissolve, a glitch cut, a
 * light flash, a page fold, a zoom through with radial blur, a pixelate in and out, a ripple and sliding strips.
 * Written by the team from distance fields, value noise and blend formulas; nothing is taken from a shader library.
 *
 * This module must not import anything at run time except studio modules (the export inlines them as data URLs).
 */
import { ease, surface } from "./studioPresets.ts";
import { hash01, noise2 } from "./studioEffects.ts";

type Ctx = CanvasRenderingContext2D;
type Surface = HTMLCanvasElement | HTMLImageElement | HTMLVideoElement;
const clamp01 = (n: number) => (n <= 0 ? 0 : n >= 1 ? 1 : n);

const kinds = new Set(["wipe-circle", "wipe-diamond", "wipe-bars", "dissolve-noise", "glitch", "flash", "fold", "zoom-through", "pixelate", "ripple", "strips", "sweep", "soft-reveal"]);
/** Whether a transition is one of these (their lengths are in TRANSITION_SECONDS of studioPresets.ts). */
export const isStylized = (kind: string) => kinds.has(kind);

function clipped(ctx: Ctx, path: () => void, img: Surface, w: number, h: number) {
  ctx.save();
  ctx.beginPath();
  path();
  ctx.clip();
  ctx.drawImage(img, 0, 0, w, h);
  ctx.restore();
}

/** Draws the frame of a stylised transition from `from` to `to` (both already drawn at the frame's size). */
export function compositeStylized(ctx: Ctx, kind: string, p: number, from: Surface, to: Surface, w: number, h: number, seed: number) {
  const e = ease.inOutCubic(p), unit = Math.min(w, h);
  ctx.save();
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(from, 0, 0, w, h);
  if (kind === "wipe-circle") {
    const r = e * Math.hypot(w, h) / 2;
    if (r > 0) clipped(ctx, () => ctx.arc(w / 2, h / 2, r, 0, Math.PI * 2), to, w, h);
  } else if (kind === "wipe-diamond") {
    const r = e * (w + h) / 2;
    if (r > 0) clipped(ctx, () => { ctx.moveTo(w / 2, h / 2 - r); ctx.lineTo(w / 2 + r, h / 2); ctx.lineTo(w / 2, h / 2 + r); ctx.lineTo(w / 2 - r, h / 2); ctx.closePath(); }, to, w, h);
  } else if (kind === "wipe-bars") {
    // Seven diagonal bars, each one opening a little after the previous one.
    const bars = 7, span = (w + h) / bars;
    clipped(ctx, () => {
      for (let i = 0; i < bars; i++) {
        const local = ease.inOutCubic(clamp01(p * 1.6 - i * 0.6 / bars)), x0 = i * span - h;
        const width = span * local;
        ctx.moveTo(x0, h); ctx.lineTo(x0 + h, 0); ctx.lineTo(x0 + h + width, 0); ctx.lineTo(x0 + width, h); ctx.closePath();
      }
    }, to, w, h);
  } else if (kind === "dissolve-noise") {
    // A soft noise field decides where the new shot shows first; the edge between them stays soft.
    const cols = 48, rows = Math.max(8, Math.round(cols * h / w)), mask = surface("sty:noise", cols, rows);
    const img = mask.ctx.createImageData(cols, rows);
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      const n = noise2(x / 7, y / 7, seed) * 0.7 + noise2(x / 3, y / 3, seed + 9) * 0.3;
      img.data[(y * cols + x) * 4 + 3] = Math.round(clamp01((p * 1.3 - n) / 0.3 + 0.5) * 255);
    }
    mask.ctx.putImageData(img, 0, 0);
    const layer = surface("sty:noise-to", w, h);
    layer.ctx.drawImage(to, 0, 0, w, h);
    layer.ctx.globalCompositeOperation = "destination-in";
    layer.ctx.imageSmoothingEnabled = true; layer.ctx.imageSmoothingQuality = "high";
    layer.ctx.drawImage(mask.canvas, 0, 0, w, h);
    ctx.drawImage(layer.canvas, 0, 0);
  } else if (kind === "glitch") {
    // A short burst: blocks of the picture jump sideways and the colours split, then the new shot settles.
    const base = p < 0.5 ? from : to, power = Math.sin(Math.PI * p), frame = Math.floor(p * 14);
    ctx.drawImage(base, 0, 0, w, h);
    const blocks = 14;
    for (let i = 0; i < blocks; i++) {
      if (hash01(i, frame, seed) > 0.55 * power + 0.1) continue;
      const y = hash01(i, frame, seed + 1) * h, bh = unit * (0.02 + 0.08 * hash01(i, frame, seed + 2));
      const dx = (hash01(i, frame, seed + 3) - 0.5) * unit * 0.25 * power, src = hash01(i, frame, seed + 4) > 0.5 ? from : to;
      ctx.drawImage(src, 0, y, w, bh, dx, y, w, bh);
    }
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = 0.35 * power;
    ctx.fillStyle = "#ff0044";
    ctx.fillRect(unit * 0.01 * power, 0, w, h * 0.5 * hash01(frame, seed));
    ctx.fillStyle = "#00e5ff";
    ctx.fillRect(-unit * 0.01 * power, h * hash01(frame, seed, 2), w, h * 0.2);
  } else if (kind === "flash") {
    ctx.drawImage(p < 0.5 ? from : to, 0, 0, w, h);
    const glow = Math.pow(1 - Math.abs(2 * p - 1), 1.5);
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = glow;
    ctx.fillStyle = "#fff6e8";
    ctx.fillRect(0, 0, w, h);
  } else if (kind === "fold") {
    // The old shot folds away to the left like a page, darkening as it turns; the new one is underneath.
    ctx.drawImage(to, 0, 0, w, h);
    const fold = Math.cos(e * Math.PI / 2);
    if (fold > 0.002) {
      ctx.save();
      ctx.transform(fold, -0.08 * e, 0, 1, 0, 0);
      ctx.shadowColor = "rgba(0,0,0,.45)";
      ctx.shadowBlur = unit * 0.05;
      ctx.drawImage(from, 0, 0, w, h);
      ctx.shadowColor = "transparent";
      ctx.fillStyle = `rgba(0,0,0,${0.55 * e})`;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    }
  } else if (kind === "zoom-through") {
    // Radial zoom blur: several enlarged copies of the picture added on top of each other.
    const src = p < 0.5 ? from : to, power = p < 0.5 ? ease.inOutCubic(p * 2) : 1 - ease.inOutCubic((p - 0.5) * 2);
    const copies = 6;
    ctx.globalAlpha = 1;
    ctx.drawImage(src, 0, 0, w, h);
    for (let i = 1; i <= copies; i++) {
      const s = 1 + power * 0.5 * i / copies;
      ctx.globalAlpha = 0.45 * power / i * 2 > 1 ? 1 : 0.45 * power / i * 2;
      ctx.drawImage(src, (w - w * s) / 2, (h - h * s) / 2, w * s, h * s);
    }
  } else if (kind === "pixelate") {
    const power = 1 - Math.abs(2 * p - 1), cell = Math.max(1, Math.round(unit * 0.08 * power * power));
    const small = surface("sty:pixel", Math.max(1, Math.round(w / cell)), Math.max(1, Math.round(h / cell)));
    small.ctx.imageSmoothingEnabled = true;
    small.ctx.drawImage(p < 0.5 ? from : to, 0, 0, small.canvas.width, small.canvas.height);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(small.canvas, 0, 0, w, h);
  } else if (kind === "ripple") {
    // Rows of the picture swing sideways in a wave while one shot dissolves into the other.
    const power = Math.sin(Math.PI * p), rows = 48, band = h / rows, mixed = surface("sty:ripple", w, h);
    mixed.ctx.drawImage(from, 0, 0, w, h);
    mixed.ctx.globalAlpha = e;
    mixed.ctx.drawImage(to, 0, 0, w, h);
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < rows; i++) {
      const dx = Math.sin(i * 0.45 + p * 9) * unit * 0.04 * power;
      ctx.drawImage(mixed.canvas, 0, i * band, w, band + 1, dx, i * band, w, band + 1);
    }
  } else if(kind==="sweep"){
    if(e>0)clipped(ctx,()=>ctx.rect(0,0,w*e,h),to,w,h);
  } else if(kind==="soft-reveal"){
    const feather=Math.max(1,w*.15),edge=e*(w+2*feather)-feather;
    const layer=surface("sty:soft-reveal",w,h);
    layer.ctx.drawImage(to,0,0,w,h);
    layer.ctx.globalCompositeOperation="destination-in";
    const g=layer.ctx.createLinearGradient(edge-feather,0,edge+feather,0);
    g.addColorStop(0,"#000");g.addColorStop(1,"rgba(0,0,0,0)");
    layer.ctx.fillStyle=g;layer.ctx.fillRect(0,0,w,h);
    ctx.drawImage(layer.canvas,0,0);
  } else if (kind === "strips") {
    // Vertical strips of the old shot slide out, up and down in turn, each a little after the previous one.
    ctx.drawImage(to, 0, 0, w, h);
    const strips = 8, sw = w / strips;
    for (let i = 0; i < strips; i++) {
      const local = ease.inOutCubic(clamp01(p * 1.5 - i * 0.5 / strips)), dir = i % 2 ? 1 : -1;
      if (local >= 1) continue;
      ctx.drawImage(from, i * sw, 0, sw + 1, h, i * sw, dir * local * h, sw + 1, h);
    }
  }
  ctx.restore();
}
