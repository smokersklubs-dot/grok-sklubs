import type { ChromaKey, StudioClip } from "../../../server/src/studioclips.ts";

type Ctx = CanvasRenderingContext2D;

export function frameClip(ctx: Ctx, c: StudioClip, degrees: number, x: number, y: number, w: number, h: number) {
  const mx = x + w / 2, my = y + h / 2;
  if (degrees || c.flipX || c.flipY) {
    ctx.translate(mx, my);
    ctx.rotate(degrees * Math.PI / 180);
    ctx.scale(c.flipX ? -1 : 1, c.flipY ? -1 : 1);
    ctx.translate(-mx, -my);
  }
  if (!c.shape) return;
  ctx.beginPath();
  switch (c.shape) {
    case "circle": ctx.arc(mx, my, Math.min(w, h) / 2, 0, Math.PI * 2); break;
    case "ellipse": ctx.ellipse(mx, my, w / 2, h / 2, 0, 0, Math.PI * 2); break;
    case "diamond":
      ctx.moveTo(mx, y); ctx.lineTo(x + w, my); ctx.lineTo(mx, y + h); ctx.lineTo(x, my); ctx.closePath();
      break;
    case "rounded": ctx.roundRect(x, y, w, h, Math.min(w, h) * .14); break;
    default: return;
  }
  ctx.clip();
}

/** Work only inside the visible rotated bounds. Compare colour relative to grey so
 * shadows on a screen still key out. Near grey, luminance matters more. */
export function keyBackground(ctx: Ctx, key: ChromaKey, degrees: number, x: number, y: number, w: number, h: number) {
  const radians = degrees * Math.PI / 180, co = Math.abs(Math.cos(radians)), si = Math.abs(Math.sin(radians));
  const dx = (co * w + si * h) / 2, dy = (si * w + co * h) / 2;
  const left = Math.max(0, Math.floor(x + w / 2 - dx)), top = Math.max(0, Math.floor(y + h / 2 - dy));
  const width = Math.min(ctx.canvas.width, Math.ceil(x + w / 2 + dx)) - left;
  const height = Math.min(ctx.canvas.height, Math.ceil(y + h / 2 + dy)) - top;
  if (width <= 0 || height <= 0) return;
  const rgb = parseInt(key.color.slice(1), 16);
  const r = rgb >> 16, g = (rgb >> 8) & 255, b = rgb & 255;
  const mean = (r + g + b) / 3, kr = r - mean, kg = g - mean, kb = b - mean;
  const energy = kr * kr + kg * kg + kb * kb;
  const lightWeight = 3 / (1 + energy / 900);
  const lower = key.tolerance * 255, fade = key.softness * 255;
  const image = ctx.getImageData(left, top, width, height), d = image.data;
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue;
    const avg = (d[i] + d[i + 1] + d[i + 2]) / 3;
    const cr = d[i] - avg, cg = d[i + 1] - avg, cb = d[i + 2] - avg;
    const dist = (cr - kr) ** 2 + (cg - kg) ** 2 + (cb - kb) ** 2 + lightWeight * (avg - mean) ** 2;
    if (dist <= lower * lower) { d[i + 3] = 0; continue; }
    if (dist >= (lower + fade) ** 2) continue;
    const u = (Math.sqrt(dist) - lower) / fade;
    const alpha = u * u * (3 - 2 * u);
    d[i + 3] *= alpha;
    if (key.spill && energy > 64) {
      const amount = Math.max(0, (cr * kr + cg * kg + cb * kb) / energy) * key.spill * (1 - alpha);
      d[i] -= kr * amount; d[i + 1] -= kg * amount; d[i + 2] -= kb * amount;
    }
  }
  ctx.putImageData(image, left, top);
}
