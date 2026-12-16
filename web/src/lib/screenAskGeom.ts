/** Screen-ask geometry (pure): coordinates are natural image pixels; the overlay canvas shares them. */
export interface Pt {
  x: number;
  y: number;
}
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The rectangle between two drag points, whichever corner came first. */
export function normalizeRect(a: Pt, b: Pt): Rect {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) };
}

/** Clamp a rectangle inside the image; a negative or overflowing side collapses to the edge. */
export function clampRect(r: Rect, width: number, height: number): Rect {
  const x = Math.max(0, Math.min(r.x, width));
  const y = Math.max(0, Math.min(r.y, height));
  return { x, y, w: Math.max(0, Math.min(r.w, width - x)), h: Math.max(0, Math.min(r.h, height - y)) };
}

/** Masks drawn on the full frame, re-expressed inside the cropped export (parts outside are clipped by the canvas). */
export function toCropSpace(rects: Rect[], crop: Rect): Rect[] {
  return rects.map((r) => ({ x: r.x - crop.x, y: r.y - crop.y, w: r.w, h: r.h }));
}

/** Freehand points after cropping (same shift as mask rectangles). */
export function translatePoints(points: Pt[], dx: number, dy: number): Pt[] {
  return points.map((p) => ({ x: p.x + dx, y: p.y + dy }));
}
