/**
 * V1-052 « Graphiques interactifs »: the pure part of the hover tooltips of components/ChatChart.tsx (docs/GRAPHIQUES.md).
 * Which point, slice or row is under the pointer (in drawing units, the SVG's viewBox), which one a key moves to, and
 * where the tooltip goes so it stays inside the chart. No DOM here: tested in web/scripts/chat-chart-hover.test.mjs.
 */

/** The label under x on a line or bar chart: the band [L + i·band, L + (i+1)·band), or null outside the plot. */
export function bandAt(vx: number, left: number, band: number, n: number): number | null {
  if (!(n > 0) || !(band > 0) || !Number.isFinite(vx)) return null;
  const i = Math.floor((vx - left) / band);
  return i >= 0 && i < n ? i : null;
}

/** The slice under (vx, vy) of a pie (inner 0) or donut, from 12 o'clock clockwise like pieSlices; null outside the ring. */
export function sliceAt(vx: number, vy: number, cx: number, cy: number, r: number, inner: number, slices: { start: number; end: number }[]): number | null {
  const dx = vx - cx, dy = vy - cy, d = Math.hypot(dx, dy);
  if (!Number.isFinite(d) || d > r || d < inner) return null;
  let a = Math.atan2(dx, -dy);
  if (a < 0) a += 2 * Math.PI;
  const i = slices.findIndex((s) => a >= s.start && a < s.end);
  return i >= 0 ? i : slices.length ? slices.length - 1 : null;
}

/** The row under y of the planning: rows of `row` units from `top`, or null above or below them. */
export function rowAt(vy: number, top: number, row: number, n: number): number | null {
  if (!(n > 0) || !(row > 0) || !Number.isFinite(vy)) return null;
  const i = Math.floor((vy - top) / row);
  return i >= 0 && i < n ? i : null;
}

/** Where a key moves the highlighted item (arrows, Home, End; Escape clears). `undefined`: the key is not ours. */
export function stepTo(cur: number | null, key: string, n: number): number | null | undefined {
  if (!(n > 0)) return undefined;
  switch (key) {
    case "ArrowRight": case "ArrowDown": return cur === null ? 0 : Math.min(n - 1, cur + 1);
    case "ArrowLeft": case "ArrowUp": return cur === null ? n - 1 : Math.max(0, cur - 1);
    case "Home": return 0;
    case "End": return n - 1;
    case "Escape": return null;
    default: return undefined;
  }
}

export interface TipPlace { left: number; top: number; h: "start" | "mid" | "end" | "right" | "left"; v: "above" | "below" }

/**
 * The tooltip's anchor in % of the drawing, and which way it opens so it stays inside on the edges (a 390 px screen too).
 * With `beside` (half the width of a column, in drawing units) it sits next to the column instead of over it — on its
 * right in the left half of the chart, on its left in the right half — from the anchor's height downwards.
 */
export function tipPlace(ax: number, ay: number, w: number, h: number, beside?: number): TipPlace {
  const pct = (v: number, of: number) => Math.round(Math.min(1, Math.max(0, v / (of || 1))) * 1000) / 10;
  const fx = Math.min(1, Math.max(0, ax / (w || 1))), fy = Math.min(1, Math.max(0, ay / (h || 1)));
  if (beside !== undefined) {
    const right = fx <= 0.5;
    return { left: pct(right ? ax + beside : ax - beside, w), top: pct(ay, h), h: right ? "right" : "left", v: "below" };
  }
  return { left: pct(ax, w), top: pct(ay, h), h: fx < 0.3 ? "start" : fx > 0.7 ? "end" : "mid", v: fy < 0.35 ? "below" : "above" };
}
