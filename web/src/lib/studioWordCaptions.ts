/**
 * Word-by-word animated captions: lines of 1 to 4 words, lit up as they are spoken, in one of six looks
 * (highlight, pop, karaoke, box, one word, typewriter). A pure function of the time: the preview and the export
 * draw the same frame. Lines shrink to fit, then wrap, and always stay inside the free part of the picture
 * (the platform's covered zones, studioplatforms.ts).
 *
 * This module must import nothing at run time except shared pure modules (the export inlines them as data URLs).
 */
import { captionLines, emojiFor, type StudioWord, type StudioWordStyle } from "../../../server/src/studiowords.ts";
import { safeAreaOf, type StudioPlatform } from "../../../server/src/studioplatforms.ts";
import { easings, fitText } from "./studioMotionMath.ts";

type Ctx = CanvasRenderingContext2D;
/** A line stays on screen this long after its last word when the next line does not start before. */
const LINE_HOLD = 0.6;
const lineCache = new WeakMap<readonly StudioWord[], Map<number, number[][]>>();
function linesOf(words: readonly StudioWord[], perLine: number) {
  let byCount = lineCache.get(words);
  if (!byCount) lineCache.set(words, byCount = new Map());
  let lines = byCount.get(perLine);
  if (!lines) byCount.set(perLine, lines = captionLines(words, perLine));
  return lines;
}

/** The line shown at time `t` (indexes into `words`), or null. */
export function lineAt(words: readonly StudioWord[], perLine: number, t: number): number[] | null {
  const lines = linesOf(words, perLine);
  let low = 0, high = lines.length - 1, found = -1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (words[lines[mid][0]].start <= t) { found = mid; low = mid + 1; } else high = mid - 1;
  }
  if (found < 0) return null;
  const line = lines[found], next = lines[found + 1];
  const until = Math.min(next ? words[next[0]].start : Infinity, words[line[line.length - 1]].end + LINE_HOLD);
  return t < until ? line : null;
}

const rtl = /[֐-ࣿיִ-﷿ﹰ-ﻼ]/;

/** Where the caption block is centred (0–1 of the height), kept inside the free band of the picture. */
export function captionCentre(style: StudioWordStyle, platform: StudioPlatform | undefined, blockShare: number) {
  const safe = safeAreaOf(platform);
  const top = safe.top + blockShare / 2 + 0.02, bottom = 1 - safe.bottom - blockShare / 2 - 0.02;
  const wanted = style.place === "top" ? top : style.place === "middle" ? 0.5 : style.place === "bottom" ? bottom : style.place;
  return Math.min(Math.max(wanted, top), Math.max(top, bottom));
}

interface Placed { text: string; word: StudioWord; x: number; y: number; width: number }

/** The words of the line laid out in rows that fit `width` at `size` (right to left for Hebrew or Arabic). */
function layout(ctx: Ctx, items: { text: string; word: StudioWord }[], size: number, width: number) {
  // A little more than a space: the outline of each word takes room on both sides.
  const space = ctx.measureText(" ").width + size * 0.14;
  const rows: { text: string; word: StudioWord; width: number }[][] = [[]];
  let used = 0;
  for (const item of items) {
    const wide = ctx.measureText(item.text).width;
    if (rows[rows.length - 1].length && used + space + wide > width) { rows.push([]); used = 0; }
    used += (rows[rows.length - 1].length ? space : 0) + wide;
    rows[rows.length - 1].push({ ...item, width: wide });
  }
  const right = items.some(i => rtl.test(i.text));
  const placed: Placed[] = [];
  rows.forEach((row, r) => {
    const total = row.reduce((n, i) => n + i.width, 0) + space * (row.length - 1);
    let x = -total / 2;
    for (const item of right ? [...row].reverse() : row) {
      placed.push({ ...item, x, y: (r - (rows.length - 1) / 2) * size * 1.18 });
      x += item.width + space;
    }
  });
  return { placed, rows: rows.length };
}

export function drawWordCaptions(ctx: Ctx, words: readonly StudioWord[], style: StudioWordStyle, platform: StudioPlatform | undefined,
  t: number, w: number, h: number) {
  const single = style.look === "single";
  const line = lineAt(words, single ? 1 : style.perLine, t);
  if (!line) return;
  const safe = safeAreaOf(platform);
  const width = w * (1 - safe.left - safe.right) * 0.94;
  const base = Math.min(w, h) * (single ? 0.12 : 0.078), smallest = base * 0.55;
  const items = line.map(i => {
    const word = words[i], text = style.caps ? word.text.toLocaleUpperCase() : word.text, emoji = style.emoji ? emojiFor(word.text) : "";
    return { text: emoji ? text + " " + emoji : text, word };
  });
  ctx.save();
  const font = (size: number) => "800 " + size + "px system-ui, sans-serif";
  const all = items.map(i => i.text).join(" ");
  const size = fitText(s => { ctx.font = font(s); return ctx.measureText(all).width; }, width, base, smallest);
  ctx.font = font(size);
  const { placed, rows } = layout(ctx, items, size, width);
  const cx = w * (safe.left + (1 - safe.left - safe.right) / 2);
  const cy = h * captionCentre(style, platform, (rows * size * 1.18) / h);
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.lineJoin = "round";
  const activeIndex = placed.reduce((found, p, i) => (p.word.start <= t ? i : found), -1);
  // The box behind the active word glides from the previous word in 0.1 s.
  if (style.look === "box" && activeIndex >= 0) {
    const p = placed[activeIndex], before = placed[activeIndex - 1];
    const glide = before ? easings.cubicOut(Math.min(1, (t - p.word.start) / 0.1)) : 1;
    const x = before ? before.x + (p.x - before.x) * glide : p.x, bw = before ? before.width + (p.width - before.width) * glide : p.width;
    const y = before ? before.y + (p.y - before.y) * glide : p.y;
    ctx.fillStyle = style.accent;
    ctx.beginPath();
    ctx.roundRect(cx + x - size * 0.22, cy + y - size * 0.62, bw + size * 0.44, size * 1.24, size * 0.26);
    ctx.fill();
  }
  placed.forEach((p, i) => {
    const spoken = p.word.start <= t, active = i === activeIndex;
    const progress = Math.min(1, Math.max(0, (t - p.word.start) / Math.max(0.08, p.word.end - p.word.start)));
    let text = p.text, scale = 1, color = style.ink;
    if (style.look === "highlight" && active) color = style.accent;
    if (style.look === "pop" || single) {
      if (!spoken) return;
      scale = 0.8 + 0.2 * easings.backOut(Math.min(1, (t - p.word.start) / 0.18));
      if (active && !single) color = style.accent;
    }
    if (style.look === "typewriter") {
      if (!spoken) return;
      const letters = [...text];
      text = letters.slice(0, Math.max(1, Math.ceil(letters.length * Math.min(1, progress * 1.6)))).join("");
    }
    if (style.look === "karaoke" && spoken && !active) color = style.accent;
    ctx.save();
    ctx.translate(cx + p.x + p.width / 2, cy + p.y);
    ctx.scale(scale, scale);
    ctx.translate(-p.width / 2, 0);
    ctx.lineWidth = size * 0.16;
    ctx.strokeStyle = "rgba(0,0,0,.85)";
    ctx.strokeText(text, 0, 0);
    ctx.fillStyle = color;
    ctx.fillText(text, 0, 0);
    if (style.look === "karaoke" && active) {
      // The colour sweeps across the word while it is said.
      ctx.beginPath();
      ctx.rect(0, -size, p.width * progress, size * 2);
      ctx.clip();
      ctx.fillStyle = style.accent;
      ctx.fillText(text, 0, 0);
    }
    ctx.restore();
  });
  ctx.restore();
}

/** The rectangle the caption block can take at most (for the quality check): inside the free band. */
export function captionBox(style: StudioWordStyle, platform: StudioPlatform | undefined, w: number, h: number, rows = 2) {
  const safe = safeAreaOf(platform);
  const size = Math.min(w, h) * (style.look === "single" ? 0.12 : 0.078);
  const share = (rows * size * 1.18) / h, cy = captionCentre(style, platform, share);
  return { x: w * safe.left, y: h * (cy - share / 2), width: w * (1 - safe.left - safe.right), height: share * h };
}
