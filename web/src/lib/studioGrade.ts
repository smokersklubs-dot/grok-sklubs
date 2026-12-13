/**
 * Colour grading of the studio (phase 0 of docs/video-tools/PLAN-ETALONNAGE.md): exposure, contrast, saturation,
 * temperature, tint, highlights, shadows, whites and blacks. One pure function of the pixels, used by the preview and
 * by the export (same code in both). sRGB, 8 bits per channel; alpha is never touched. A neutral grade changes nothing.
 */
import type { StudioGrade } from "../../../server/src/studioeffects.ts";

// Same names as `gradeKeys` of studioeffects.ts (no run-time import: the export inlines this file into a headless browser).
const KEYS = ["exposure", "contrast", "saturation", "temperature", "tint", "highlights", "shadows", "whites", "blacks"] as const;

export const isNeutralGrade = (g: StudioGrade | undefined) => !g || KEYS.every(k => !g[k]);

const LUMA = [0.2126, 0.7152, 0.0722] as const;

/**
 * Grades RGBA bytes in place. `amount` (0–1) mixes the graded picture with the original.
 * Exposure, temperature and tint are tables of 256 entries; highlights, shadows, whites and blacks are a table on the
 * luminance of the source pixel; so the loop over the pixels only does a few multiplications.
 */
export function gradePixels(data: Uint8ClampedArray, grade: StudioGrade | undefined, amount = 1): void {
  if (isNeutralGrade(grade) || amount <= 0) return;
  const g = grade!;
  const gain = 2 ** (g.exposure ?? 0), contrast = 1 + (g.contrast ?? 0), sat = 1 + (g.saturation ?? 0);
  const temp = g.temperature ?? 0, tint = g.tint ?? 0;
  const mul = [1 + 0.25 * temp + 0.1 * tint, 1 - 0.2 * tint, 1 - 0.25 * temp + 0.1 * tint];
  const pre = mul.map(m => Float32Array.from({ length: 256 }, (_, v) => v / 255 * gain * m));
  const [preR, preG, preB] = pre;
  const hi = g.highlights ?? 0, sh = g.shadows ?? 0, wh = g.whites ?? 0, bl = g.blacks ?? 0;
  // Masks on the luminance: shadows below mid-grey, highlights above it, blacks and whites the extreme quarter.
  const sq = (v: number) => v > 0 ? v * v : 0;
  const tone = Float32Array.from({ length: 256 }, (_, v) => {
    const l = v / 255;
    return 0.3 * (sh * sq(1 - 2 * l) + hi * sq(2 * l - 1)) + 0.2 * (bl * sq(1 - 4 * l) + wh * sq(4 * l - 3));
  });
  const mix = Math.min(1, amount), half = 0.5 - 0.5 * contrast;
  for (let i = 0; i < data.length; i += 4) {
    const r0 = data[i], g0 = data[i + 1], b0 = data[i + 2];
    const d = tone[(54 * r0 + 183 * g0 + 19 * b0) >> 8];
    let r = (preR[r0] + d) * contrast + half, gg = (preG[g0] + d) * contrast + half, b = (preB[b0] + d) * contrast + half;
    const y = 0.2126 * r + 0.7152 * gg + 0.0722 * b;
    r = (y + (r - y) * sat) * 255; gg = (y + (gg - y) * sat) * 255; b = (y + (b - y) * sat) * 255;
    if (mix === 1) { data[i] = r; data[i + 1] = gg; data[i + 2] = b; continue; }
    data[i] = r0 + ((r < 0 ? 0 : r > 255 ? 255 : r) - r0) * mix;
    data[i + 1] = g0 + ((gg < 0 ? 0 : gg > 255 ? 255 : gg) - g0) * mix;
    data[i + 2] = b0 + ((b < 0 ? 0 : b > 255 ? 255 : b) - b0) * mix;
  }
}
