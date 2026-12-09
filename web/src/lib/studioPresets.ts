/**
 * The drawing of the studio's premium presets: transitions, camera moves on stills, kinetic titles, colour looks and
 * reframing. Every function is a pure function of the time it is given, so the preview and the export (which runs
 * this same file in a headless browser, server/src/studiocanvassource.ts) draw the same frame for the same instant.
 * Only canvas features every browser has are used (no ctx.filter, no letterSpacing): blurs are built from scaled
 * copies and smears, colour looks from blend modes.
 *
 * This module must not import anything at run time (the export inlines it as a data URL).
 */
type Ctx = CanvasRenderingContext2D;
type Media = HTMLImageElement | HTMLVideoElement;
type Focus = { x: number; y: number };
type Surface = HTMLCanvasElement | Media;

export const clamp01 = (n: number) => (n <= 0 ? 0 : n >= 1 ? 1 : n);
/** Easing curves: nothing in the studio moves at constant speed. */
export const ease = {
  inOutCubic: (n: number) => { const x = clamp01(n); return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; },
  outCubic: (n: number) => 1 - Math.pow(1 - clamp01(n), 3),
  outExpo: (n: number) => { const x = clamp01(n); return x === 1 ? 1 : 1 - Math.pow(2, -10 * x); },
  inOutSine: (n: number) => -(Math.cos(Math.PI * clamp01(n)) - 1) / 2,
};

/** Length of each transition, in seconds, before it is shortened to fit short shots. */
export const TRANSITION_SECONDS: Record<string, number> = { fade: 0.6, "fade-black": 0.8, slide: 0.55, zoom: 0.6, blur: 0.45,
  "fade-white": 0.8, "slide-right": 0.55, "slide-up": 0.55, "slide-down": 0.55, "zoom-out": 0.6, "blur-dissolve": 0.6,
  // Stylised transitions (studioStylized.ts).
  "wipe-circle": 0.6, "wipe-diamond": 0.6, "wipe-bars": 0.7, "dissolve-noise": 0.8, glitch: 0.35, flash: 0.5, fold: 0.7, "zoom-through": 0.5,
  pixelate: 0.6, ripple: 0.7, strips: 0.6, sweep: 0.65, "soft-reveal": 0.8 };
/** `preferred`: the platform's length (export presets); without it, each transition keeps its own length. */
export function transitionLength(kind: string, before: number, after: number, preferred?: number) {
  return Math.min(preferred ?? TRANSITION_SECONDS[kind] ?? 0.6, before * 0.45, after * 0.45);
}
/** The transition running at `local` seconds into shot `index`, or null (a transition starts at the cut). */
export function transitionAt(scenes: { seconds: number; transition?: string }[], index: number, local: number, preferred?: number) {
  const kind = scenes[index]?.transition;
  if (!kind || index < 1) return null;
  const length = transitionLength(kind, scenes[index - 1].seconds, scenes[index].seconds, preferred);
  return local < length ? { kind, p: local / length } : null;
}

export function mediaSize(media: Media): [number, number] {
  return media instanceof HTMLVideoElement ? [media.videoWidth, media.videoHeight] : [media.naturalWidth, media.naturalHeight];
}

// Offscreen canvases, one per role and size, reused from frame to frame.
const pool = new Map<string, HTMLCanvasElement>();
export function surface(role: string, w: number, h: number) {
  const key = role + ":" + w + "x" + h;
  let canvas = pool.get(key);
  if (!canvas) {
    canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    pool.set(key, canvas);
  }
  const ctx = canvas.getContext("2d")!;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
  ctx.clearRect(0, 0, w, h);
  return { canvas, ctx };
}

/** Fill the frame with the picture, keeping the subject (focus) in view whatever the frame's shape. */
export function drawCover(ctx: Ctx, media: Media, w: number, h: number, focus: Focus | undefined, zoom = 1, panX = 0, panY = 0) {
  const [iw, ih] = mediaSize(media);
  if (!(iw > 0 && ih > 0)) return;
  const scale = Math.max(w / iw, h / ih) * zoom, dw = iw * scale, dh = ih * scale;
  const fx = focus?.x ?? 0.5, fy = focus?.y ?? 0.45;
  const x = Math.min(0, Math.max(w - dw, w / 2 - fx * dw + panX * w));
  const y = Math.min(0, Math.max(h - dh, h / 2 - fy * dh + panY * h));
  ctx.drawImage(media, x, y, dw, dh);
}

/** A soft copy of the picture: drawn tiny, then stretched back (a cheap, portable blur). */
function drawSoft(ctx: Ctx, media: Media, w: number, h: number, focus: Focus | undefined, zoom: number, panX: number) {
  const small = surface("soft", Math.max(8, Math.round(w / 28)), Math.max(8, Math.round(h / 28)));
  drawCover(small.ctx, media, small.canvas.width, small.canvas.height, focus, zoom, panX, 0);
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(small.canvas, 0, 0, w, h);
  ctx.fillStyle = "rgba(8,10,14,.32)";
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
}

/** The camera move on a still (or a clip), from `local` seconds of a shot lasting `seconds`. */
export function drawCamera(ctx: Ctx, media: Media, w: number, h: number, camera: string | undefined,
  local: number, seconds: number, focus: Focus | undefined, seed: number) {
  const p = clamp01(local / Math.max(0.001, seconds));
  if (camera === "ken-burns") {
    const s = ease.inOutSine(p), dir = seed % 2 ? 1 : -1;
    drawCover(ctx, media, w, h, focus, 1.06 + 0.1 * s, dir * (0.5 - s) * 0.06, (s - 0.5) * 0.025);
  } else if (camera === "push-in") {
    drawCover(ctx, media, w, h, focus, 1 + 0.15 * ease.inOutSine(p));
  } else if (camera === "parallax") {
    const s = ease.inOutSine(p);
    drawSoft(ctx, media, w, h, focus, 1.18 + 0.04 * s, (s - 0.5) * -0.05);
    const [iw, ih] = mediaSize(media);
    if (!(iw > 0 && ih > 0)) return;
    const fit = Math.min((w * 0.86) / iw, (h * 0.8) / ih) * (1 + 0.05 * s);
    const dw = iw * fit, dh = ih * fit, x = (w - dw) / 2 + (s - 0.5) * w * 0.05, y = (h - dh) / 2 - h * 0.03;
    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,.45)";
    ctx.shadowBlur = Math.round(Math.min(w, h) * 0.05);
    ctx.shadowOffsetY = Math.round(Math.min(w, h) * 0.015);
    ctx.beginPath();
    ctx.roundRect(x, y, dw, dh, Math.min(w, h) * 0.022);
    ctx.fillStyle = "#000";
    ctx.fill();
    ctx.shadowColor = "transparent";
    ctx.clip();
    ctx.drawImage(media, x, y, dw, dh);
    ctx.restore();
  } else drawCover(ctx, media, w, h, focus);
}

/**
 * Where the subject is at `t` seconds of the rush on a followed shot (server/src/studioreframe.ts makes the path): it
 * holds before the first point and after the last, glides with an ease between two points, and jumps on a cut.
 */
export function trackAt(path: readonly { t: number; x: number; y: number; cut?: true }[], t: number): Focus {
  const after = path.findIndex(k => k.t > t);
  if (after === 0) return { x: path[0].x, y: path[0].y };
  const a = path[after < 0 ? path.length - 1 : after - 1];
  if (after < 0) return { x: a.x, y: a.y };
  const b = path[after];
  if (b.cut) return { x: a.x, y: a.y };
  const e = ease.inOutSine((t - a.t) / (b.t - a.t));
  return { x: a.x + (b.x - a.x) * e, y: a.y + (b.y - a.y) * e };
}

const vignette = (ctx: Ctx, w: number, h: number, strength: number) => {
  const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.32, w / 2, h / 2, Math.hypot(w, h) * 0.56);
  g.addColorStop(0, "rgba(0,0,0,0)");
  g.addColorStop(1, `rgba(0,0,0,${strength})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
};
/** Colour look of the picture, applied before titles, layers and subtitles so text keeps its colours. */
export function applyLook(ctx: Ctx, look: string | undefined, w: number, h: number) {
  if (!look || look === "neutral") return;
  ctx.save();
  if (look === "warm") {
    ctx.globalCompositeOperation = "soft-light";
    ctx.fillStyle = "rgba(255,164,84,.42)";
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = "screen";
    ctx.fillStyle = "rgba(255,226,190,.05)";
    ctx.fillRect(0, 0, w, h);
  } else if (look === "cine") {
    ctx.globalCompositeOperation = "overlay";
    ctx.globalAlpha = 0.32;
    ctx.drawImage(ctx.canvas, 0, 0);
    ctx.globalAlpha = 0.22;
    ctx.globalCompositeOperation = "saturation";
    ctx.fillStyle = "#808080";
    ctx.fillRect(0, 0, w, h);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "soft-light";
    ctx.fillStyle = "rgba(0,86,108,.34)";
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = "source-over";
    vignette(ctx, w, h, 0.5);
  } else if (look === "soft-bw") {
    ctx.globalCompositeOperation = "saturation";
    ctx.fillStyle = "#808080";
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = "soft-light";
    ctx.fillStyle = "rgba(255,255,255,.16)";
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = "source-over";
    vignette(ctx, w, h, 0.28);
  }
  ctx.restore();
}

/** Several shifted copies averaged together: a light horizontal motion blur. */
function smear(ctx: Ctx, picture: Surface, x: number, y: number, w: number, h: number, spread: number) {
  const samples = spread > 1 ? 6 : 1;
  for (let i = 0; i < samples; i++) {
    ctx.globalAlpha = 1 / (i + 1);
    ctx.drawImage(picture, x + (samples > 1 ? (i / (samples - 1) - 0.5) * spread : 0), y, w, h);
  }
  ctx.globalAlpha = 1;
}
function scaled(ctx: Ctx, picture: Surface, w: number, h: number, scale: number, alpha: number) {
  ctx.globalAlpha = clamp01(alpha);
  ctx.drawImage(picture, (w - w * scale) / 2, (h - h * scale) / 2, w * scale, h * scale);
  ctx.globalAlpha = 1;
}
/** Draw the frame of a transition `p` (0–1) of the way from picture `from` to picture `to`. */
export function compositeTransition(ctx: Ctx, kind: string, p: number, from: Surface, to: Surface, w: number, h: number) {
  ctx.save();
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, w, h);
  if (kind === "fade-black" || kind === "fade-white") {
    if (kind === "fade-white") { ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, w, h); }
    if (p < 0.5) scaled(ctx, from, w, h, 1, 1 - ease.inOutCubic(p * 2));
    else scaled(ctx, to, w, h, 1, ease.inOutCubic((p - 0.5) * 2));
  } else if (kind === "slide-right" || kind === "slide-up" || kind === "slide-down") {
    // A push: both pictures move together in the chosen direction.
    const e = ease.inOutCubic(p), dx = kind === "slide-right" ? 1 : 0, dy = kind === "slide-up" ? -1 : kind === "slide-down" ? 1 : 0;
    ctx.drawImage(from, dx * e * w, dy * e * h, w, h);
    ctx.drawImage(to, dx * (e - 1) * w, dy * (e - 1) * h, w, h);
  } else if (kind === "zoom-out") {
    const e = ease.inOutCubic(p);
    scaled(ctx, to, w, h, 1.25 - 0.25 * e, 1);
    scaled(ctx, from, w, h, 1 - 0.3 * e, 1 - e);
  } else if (kind === "blur-dissolve") {
    // Both pictures go soft (drawn small, then stretched back) while one dissolves into the other.
    const soft = Math.round(Math.sin(Math.PI * p) * 8) / 8, small = surface("dissolve", Math.max(8, Math.round(w / (1 + 15 * soft))), Math.max(8, Math.round(h / (1 + 15 * soft))));
    small.ctx.imageSmoothingEnabled = true;
    small.ctx.drawImage(from, 0, 0, small.canvas.width, small.canvas.height);
    small.ctx.globalAlpha = ease.inOutCubic(p);
    small.ctx.drawImage(to, 0, 0, small.canvas.width, small.canvas.height);
    small.ctx.globalAlpha = 1;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(small.canvas, 0, 0, w, h);
  } else if (kind === "slide") {
    const e = ease.inOutCubic(p);
    ctx.drawImage(from, -e * w * 0.3, 0, w, h);
    ctx.fillStyle = `rgba(0,0,0,${0.4 * e})`;
    ctx.fillRect(0, 0, w, h);
    ctx.shadowColor = "rgba(0,0,0,.35)";
    ctx.shadowBlur = w * 0.04;
    ctx.drawImage(to, (1 - e) * w, 0, w, h);
  } else if (kind === "zoom") {
    const e = ease.inOutCubic(p);
    scaled(ctx, from, w, h, 1 + 0.28 * e, 1 - e);
    scaled(ctx, to, w, h, 1.16 - 0.16 * e, ease.outCubic(p * 1.15));
  } else if (kind === "blur") {
    const e = ease.inOutCubic(p), speed = 6 * p * (1 - p);
    smear(ctx, from, -e * w, 0, w, h, speed * w * 0.06);
    smear(ctx, to, (1 - e) * w, 0, w, h, speed * w * 0.06);
  } else {
    ctx.drawImage(from, 0, 0, w, h);
    scaled(ctx, to, w, h, 1, ease.inOutCubic(p));
  }
  ctx.restore();
}

/** The fade that a title (or anything drawn on a shot) gets in its last moments. */
export const exitAlpha = (local: number, seconds: number) => seconds < 1.6 ? 1 : ease.inOutSine((seconds - local) / 0.35);

/** A dark gradient at the bottom so a title stays readable over any photo. */
export function scrim(ctx: Ctx, w: number, h: number, alpha: number, top = 0.5) {
  const g = ctx.createLinearGradient(0, h * top, 0, h);
  g.addColorStop(0, "rgba(6,8,12,0)");
  g.addColorStop(1, `rgba(6,8,12,${0.62 * clamp01(alpha)})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, h * top, w, h * (1 - top));
}

function wrap(ctx: Ctx, text: string, limit: number, max: number) {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = line ? line + " " + word : word;
    if (line && ctx.measureText(next).width > limit) { lines.push(line); line = word; }
    else line = next;
  }
  if (line) lines.push(line);
  if (lines.length > max) { lines.length = max; lines[max - 1] += "…"; }
  return lines;
}

export interface TitleBox { w: number; h: number; pad: number; font: number; raised: boolean }
/**
 * A shot title animated with one of the kinetic styles. `local` is the time in the shot; `alpha` scales it all (the
 * outgoing title of a transition fades). `onPhoto` switches to white type with a soft shadow over full-bleed pictures.
 */
export function drawKineticTitle(ctx: Ctx, style: string, text: string, local: number, seconds: number,
  box: TitleBox, ink: string, accent: string, onPhoto: boolean, alpha = 1) {
  const { w, h, pad } = box;
  const fade = exitAlpha(local, seconds) * alpha;
  if (!text.trim() || fade <= 0) return;
  ctx.save();
  ctx.textBaseline = "top";
  ctx.textAlign = "left";
  if (style === "lower-third") {
    const size = Math.round(box.font * 0.6), bar = Math.max(3, Math.round(size * 0.14));
    ctx.font = "750 " + size + "px system-ui, sans-serif";
    const lines = wrap(ctx, text, w - pad * 2 - size * 1.4, 2);
    const textW = Math.max(...lines.map(l => ctx.measureText(l).width));
    const panelW = textW + size * 1.3, panelH = lines.length * size * 1.22 + size * 0.85;
    const y = h * (box.raised ? 0.6 : 0.8) - panelH, grow = ease.outExpo(local / 0.55), reveal = ease.outExpo((local - 0.12) / 0.7);
    ctx.globalAlpha = fade;
    ctx.fillStyle = accent;
    ctx.fillRect(pad, y + panelH, panelW * grow, bar);
    ctx.beginPath();
    ctx.rect(pad, y - 2, panelW * reveal, panelH + 2);
    ctx.clip();
    ctx.fillStyle = "rgba(10,12,17,.78)";
    ctx.fillRect(pad, y, panelW, panelH);
    ctx.fillStyle = "#fff";
    lines.forEach((line, i) => ctx.fillText(line, pad + size * 0.65, y + size * 0.45 + i * size * 1.22 + (1 - reveal) * size * 0.25));
    ctx.restore();
    return;
  }
  const font = box.font;
  ctx.font = "800 " + font + "px system-ui, sans-serif";
  const leading = font * 1.12;
  const lines = wrap(ctx, text, w - pad * 2, 3);
  const top = (box.raised ? h * 0.62 : h - h * 0.09) - lines.length * leading;
  ctx.fillStyle = onPhoto ? "#fff" : ink;
  if (onPhoto) { ctx.shadowColor = "rgba(0,0,0,.42)"; ctx.shadowBlur = font * 0.22; ctx.shadowOffsetY = font * 0.04; }
  if (style === "mask") {
    lines.forEach((line, i) => {
      const e = ease.outExpo((local - 0.05 - i * 0.12) / 0.8), y = top + i * leading;
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, y - font * 0.12, w, leading + font * 0.12);
      ctx.clip();
      ctx.globalAlpha = fade;
      ctx.fillText(line, pad, y + (1 - e) * leading * 1.05);
      ctx.restore();
    });
  } else {
    let index = 0;
    lines.forEach((line, row) => {
      const y = top + row * leading;
      const parts = style === "letters" ? Array.from(line) : line.split(" ");
      let prefix = "";
      for (const part of parts) {
        const x = pad + ctx.measureText(prefix).width;
        prefix += style === "letters" ? part : part + " ";
        const e = style === "letters"
          ? ease.outCubic((local - 0.05 - index * 0.028) / 0.5)
          : ease.outCubic((local - 0.08 - index * 0.075) / 0.5);
        index++;
        if (e <= 0) continue;
        ctx.globalAlpha = fade * e;
        if (style === "letters") ctx.fillText(part, x + (1 - e) * font * 0.45, y);
        else ctx.fillText(part, x, y + (1 - e) * font * 0.45);
      }
    });
  }
  ctx.restore();
}

/** Stable small number per shot, so a Ken Burns pans the same way every time the shot is drawn. */
export function seedOf(text: string) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** The preset names, mirrored from server/src/studiopresets.ts (studio-presets.test.mjs checks they match). */
export const presetIds = {
  transition: ["fade", "fade-black", "slide", "zoom", "blur", "fade-white", "slide-right", "slide-up", "slide-down", "zoom-out", "blur-dissolve",
    "wipe-circle", "wipe-diamond", "wipe-bars", "dissolve-noise", "glitch", "flash", "fold", "zoom-through", "pixelate", "ripple", "strips", "sweep", "soft-reveal"],
  camera: ["ken-burns", "push-in", "parallax"],
  textStyle: ["words", "mask", "letters", "lower-third"],
  look: ["neutral", "warm", "cine", "soft-bw"],
} as const;
const one = (list: readonly string[], v: unknown) => v === undefined || (typeof v === "string" && list.includes(v));
const unit = (n: unknown) => typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= 1;
/** The editor's own check of a shot's preset fields (the server checks them again on save). */
export function validPresets(c: { transition?: unknown; camera?: unknown; textStyle?: unknown; focus?: unknown; mediaIn?: unknown; track?: unknown }) {
  const f = c.focus as { x?: unknown; y?: unknown } | undefined;
  const track = c.track as { of?: unknown; path?: unknown; split?: { path?: unknown } } | undefined;
  const pathOk = (path: unknown) => Array.isArray(path) && path.length <= 400 &&
    path.every((k: { t?: unknown; x?: unknown; y?: unknown }) => !!k && typeof k.t === "number" && Number.isFinite(k.t) && unit(k.x) && unit(k.y));
  return one(presetIds.transition, c.transition) && one(presetIds.camera, c.camera) && one(presetIds.textStyle, c.textStyle) &&
    (f === undefined || (!!f && unit(f.x) && unit(f.y))) &&
    // The follow path (F4): fully checked and recomputed by the server, here only its shape for the drawing.
    (track === undefined || (!!track && typeof track.of === "string" && pathOk(track.path) &&
      (track.split === undefined || (!!track.split && pathOk(track.split.path))))) &&
    (c.mediaIn === undefined || (typeof c.mediaIn === "number" && Number.isFinite(c.mediaIn) && c.mediaIn >= 0 && c.mediaIn <= 86400));
}
export const validLookId = (v: unknown) => one(presetIds.look, v);
export const validBeatList = (v: unknown) => v === undefined || (Array.isArray(v) && v.length <= 600 &&
  v.every((b, i) => typeof b === "number" && Number.isFinite(b) && b >= 0 && b <= 86400 && (i === 0 || b > v[i - 1])));
