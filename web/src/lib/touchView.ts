/**
 * The bot's screen on a touch screen (TouchScreen.tsx): the zoom and pan of the picture, the mapping from a finger to a
 * pixel of the remote screen, and the gesture recognizer that turns pointer events into taps, long presses, drags, pinches
 * and two-finger drags. Pure (no DOM, the time is passed in), unit-tested in web/scripts/touch-view.test.mjs.
 *
 * Coordinates: the "box" is the viewer's area in CSS pixels; the picture sits in it at `pic` (contain, letterboxed) when
 * the view is not zoomed; the view is `translate(tx, ty) scale(z)` with its origin at the box's top-left corner (CSS
 * transform, https://developer.mozilla.org/en-US/docs/Web/CSS/transform). The remote screen is rw × rh pixels.
 */

export type View = { z: number; tx: number; ty: number };
export type Rect = { x: number; y: number; w: number; h: number };
export type Size = { w: number; h: number };
export type Point = { x: number; y: number };

export const FIT: View = { z: 1, tx: 0, ty: 0 };
/** Under this zoom the view counts as "fitted" (a one-finger drag scrolls the remote page instead of panning). */
export const ZOOMED = 1.05;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Where a remote screen of rw × rh sits in a box (contain: centred, aspect kept). */
export function fitRect(box: Size, rw: number, rh: number): Rect {
  if (box.w <= 0 || box.h <= 0 || rw <= 0 || rh <= 0) return { x: 0, y: 0, w: 0, h: 0 };
  const s = Math.min(box.w / rw, box.h / rh);
  const w = rw * s, h = rh * s;
  return { x: (box.w - w) / 2, y: (box.h - h) / 2, w, h };
}

/** The zoom where one remote pixel is one CSS pixel (« Taille réelle »). */
export function realZoom(pic: Rect, rw: number): number {
  return pic.w > 0 ? rw / pic.w : 1;
}

/** The largest zoom: four times, or twice the real size on a big remote screen. */
export function maxZoom(pic: Rect, rw: number): number {
  return Math.max(4, 2 * realZoom(pic, rw));
}

function axis(t: number, boxLen: number, start: number, len: number, z: number): number {
  const scaled = len * z;
  if (scaled <= boxLen) return (boxLen - scaled) / 2 - start * z; // smaller than the box: centred
  return clamp(t, boxLen - (start + len) * z, -start * z); // larger: its edges never come inside the box
}

/** The view kept valid: zoom between 1 and max, the picture never pulled away from the box's edges. */
export function clampView(v: View, box: Size, pic: Rect, zMax: number): View {
  const z = clamp(v.z, 1, Math.max(1, zMax));
  if (z === 1) return { ...FIT };
  return { z, tx: axis(v.tx, box.w, pic.x, pic.w, z) + 0, ty: axis(v.ty, box.h, pic.y, pic.h, z) + 0 }; // + 0: never -0
}

/** Zoom by `factor` keeping the box point (cx, cy) under the finger. */
export function zoomAt(v: View, factor: number, cx: number, cy: number): View {
  const z = v.z * factor;
  const k = z / v.z;
  return { z, tx: cx - (cx - v.tx) * k, ty: cy - (cy - v.ty) * k };
}

/** The view zoomed to `z` and centred on the remote pixel (x, y) as far as the edges allow. */
export function centreOn(z: number, x: number, y: number, box: Size, pic: Rect, rw: number, rh: number, zMax: number): View {
  const cx = pic.x + (x * pic.w) / rw, cy = pic.y + (y * pic.h) / rh;
  return clampView({ z, tx: box.w / 2 - cx * z, ty: box.h / 2 - cy * z }, box, pic, zMax);
}

/** A box point → the remote pixel under it, or null outside the picture. */
export function toRemote(p: Point, v: View, pic: Rect, rw: number, rh: number): Point | null {
  if (pic.w <= 0 || pic.h <= 0) return null;
  const cx = (p.x - v.tx) / v.z, cy = (p.y - v.ty) / v.z;
  const x = Math.floor(((cx - pic.x) * rw) / pic.w), y = Math.floor(((cy - pic.y) * rh) / pic.h);
  if (x < 0 || y < 0 || x >= rw || y >= rh) return null;
  return { x, y };
}

/** A remote pixel → where it is drawn in the box. */
export function fromRemote(r: Point, v: View, pic: Rect, rw: number, rh: number): Point {
  return { x: v.tx + (pic.x + ((r.x + 0.5) * pic.w) / rw) * v.z, y: v.ty + (pic.y + ((r.y + 0.5) * pic.h) / rh) * v.z };
}

/** A remote pixel from a client point and the drawn picture's on-screen rectangle (getBoundingClientRect, transforms included). */
export function clientToRemote(clientX: number, clientY: number, drawn: Rect, rw: number, rh: number): Point | null {
  if (drawn.w <= 0 || drawn.h <= 0) return null;
  const x = Math.floor(((clientX - drawn.x) * rw) / drawn.w), y = Math.floor(((clientY - drawn.y) * rh) / drawn.h);
  if (x < 0 || y < 0 || x >= rw || y >= rh) return null;
  return { x, y };
}

// ── Gestures ────────────────────────────────────────────────────────────────────────────────────────────────────────

export const SLOP = 10; // px a finger may wander before a tap becomes a drag
export const HOLD_MS = 160; // the magnifier shows after this long
export const LONG_MS = 550; // a long press (right click)
export const DOUBLE_MS = 320; // two taps within this time and DOUBLE_PX make a double tap
export const DOUBLE_PX = 36;
export const TWO_TAP_MS = 320;
const DECIDE = 14; // px of change before two fingers count as a pinch (distance) or a drag (midpoint)

export type Gesture =
  | { t: "press"; x: number; y: number }
  | { t: "hold"; x: number; y: number }
  | { t: "longpress"; x: number; y: number }
  | { t: "tap"; x: number; y: number; n: 1 | 2 }
  | { t: "drag"; x: number; y: number; dx: number; dy: number; first: boolean }
  | { t: "twotap"; x: number; y: number }
  | { t: "pinch"; x: number; y: number; scale: number; dx: number; dy: number }
  | { t: "twodrag"; x: number; y: number; dx: number; dy: number }
  | { t: "end"; moved: boolean };

type Finger = { id: number; sx: number; sy: number; x: number; y: number };
type State =
  | { k: "none" }
  | { k: "one"; f: Finger; t0: number; moved: boolean; long: boolean; held: boolean }
  | { k: "two"; a: Finger; b: Finger; t0: number; kind: "?" | "pinch" | "drag"; d0: number; m0: Point; d: number; m: Point }
  | { k: "done"; ids: Set<number>; moved: boolean };

const dist = (a: Finger, b: Finger) => Math.hypot(a.x - b.x, a.y - b.y);
const mid = (a: Finger, b: Finger): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

/**
 * Pointer events in, gestures out. One finger: press, then hold (after HOLD_MS, for the magnifier), longpress (LONG_MS
 * without moving), a drag once it moved more than SLOP, or a tap when lifted (n: 2 for the second of a double tap). Two
 * fingers: a pinch when their distance changes first, a two-finger drag when their midpoint moves first, a two-finger tap
 * when both lift quickly without either. A third finger is ignored. Call `tick(now)` when a timer planned with `nextTick`
 * fires (the hold and the long press need no movement to happen).
 */
export class GestureRecognizer {
  private s: State = { k: "none" };
  private lastTap: { x: number; y: number; t: number } | null = null;

  /** When the next tick is due (ms, same clock as the events), or null. */
  nextTick(): number | null {
    if (this.s.k !== "one" || this.s.moved || this.s.long) return null;
    return this.s.t0 + (this.s.held ? LONG_MS : HOLD_MS);
  }

  active(): boolean {
    return this.s.k !== "none";
  }

  down(id: number, x: number, y: number, t: number): Gesture[] {
    const s = this.s;
    const f: Finger = { id, sx: x, sy: y, x, y };
    if (s.k === "none") {
      this.s = { k: "one", f, t0: t, moved: false, long: false, held: false };
      return [{ t: "press", x, y }];
    }
    if (s.k === "one" && !s.long) {
      const d = dist(s.f, f), m = mid(s.f, f);
      this.s = { k: "two", a: { ...s.f, sx: s.f.x, sy: s.f.y }, b: f, t0: t, kind: "?", d0: d, m0: m, d, m };
      return [];
    }
    if (s.k === "one") { this.s = { k: "done", ids: new Set([s.f.id, id]), moved: s.moved }; return []; }
    if (s.k === "two") { this.s = { k: "done", ids: new Set([s.a.id, s.b.id, id]), moved: true }; return [{ t: "end", moved: true }]; }
    s.ids.add(id);
    return [];
  }

  move(id: number, x: number, y: number, _t: number): Gesture[] {
    const s = this.s;
    if (s.k === "one" && s.f.id === id) {
      const px = s.f.x, py = s.f.y;
      s.f.x = x; s.f.y = y;
      if (s.long) return [];
      if (!s.moved) {
        if (Math.hypot(x - s.f.sx, y - s.f.sy) <= SLOP) return [];
        s.moved = true;
        return [{ t: "drag", x, y, dx: x - s.f.sx, dy: y - s.f.sy, first: true }];
      }
      return x === px && y === py ? [] : [{ t: "drag", x, y, dx: x - px, dy: y - py, first: false }];
    }
    if (s.k === "two") {
      const f = s.a.id === id ? s.a : s.b.id === id ? s.b : null;
      if (!f) return [];
      f.x = x; f.y = y;
      const d = dist(s.a, s.b), m = mid(s.a, s.b);
      if (s.kind === "?") {
        if (Math.abs(d - s.d0) > DECIDE) s.kind = "pinch";
        else if (Math.hypot(m.x - s.m0.x, m.y - s.m0.y) > DECIDE) s.kind = "drag";
        else return [];
      }
      const out: Gesture[] = s.kind === "pinch"
        ? [{ t: "pinch", x: m.x, y: m.y, scale: s.d > 0 ? d / s.d : 1, dx: m.x - s.m.x, dy: m.y - s.m.y }]
        : [{ t: "twodrag", x: m.x, y: m.y, dx: m.x - s.m.x, dy: m.y - s.m.y }];
      s.d = d; s.m = m;
      return out;
    }
    return [];
  }

  up(id: number, x: number, y: number, t: number): Gesture[] {
    const s = this.s;
    if (s.k === "one" && s.f.id === id) {
      this.s = { k: "none" };
      if (s.moved || s.long) { this.lastTap = null; return [{ t: "end", moved: s.moved }]; }
      const prev = this.lastTap;
      const double = !!prev && t - prev.t <= DOUBLE_MS && Math.hypot(x - prev.x, y - prev.y) <= DOUBLE_PX;
      this.lastTap = double ? null : { x, y, t };
      return [{ t: "tap", x, y, n: double ? 2 : 1 }, { t: "end", moved: false }];
    }
    if (s.k === "two" && (s.a.id === id || s.b.id === id)) {
      const other = s.a.id === id ? s.b : s.a;
      this.lastTap = null;
      const out: Gesture[] = s.kind === "?" && t - s.t0 <= TWO_TAP_MS ? [{ t: "twotap", x: s.m0.x, y: s.m0.y }] : [];
      this.s = { k: "done", ids: new Set([other.id]), moved: s.kind !== "?" };
      return out;
    }
    if (s.k === "done") {
      s.ids.delete(id);
      if (s.ids.size === 0) { this.s = { k: "none" }; return [{ t: "end", moved: s.moved }]; }
    }
    return [];
  }

  cancel(): Gesture[] {
    const was = this.s.k !== "none";
    this.s = { k: "none" };
    this.lastTap = null;
    return was ? [{ t: "end", moved: true }] : [];
  }

  tick(t: number): Gesture[] {
    const s = this.s;
    if (s.k !== "one" || s.moved || s.long) return [];
    if (t - s.t0 >= LONG_MS) { s.long = true; s.held = true; this.lastTap = null; return [{ t: "longpress", x: s.f.x, y: s.f.y }]; }
    if (!s.held && t - s.t0 >= HOLD_MS) { s.held = true; return [{ t: "hold", x: s.f.x, y: s.f.y }]; }
    return [];
  }
}

/** A finger drag of (dx, dy) CSS px → mouse-wheel pixels for the remote page (the page follows the finger). */
export const WHEEL_PER_PX = 2.5;
export function dragToWheel(dx: number, dy: number): { dx: number; dy: number } {
  return { dx: -dx * WHEEL_PER_PX, dy: -dy * WHEEL_PER_PX };
}

/** Trackpad mode: a finger drag of (dx, dy) CSS px → the remote cursor's move, faster for quick flicks. */
export function trackpadMove(dx: number, dy: number, remotePerCss: number): Point {
  const speed = Math.hypot(dx, dy);
  const accel = speed > 12 ? 2.2 : speed > 4 ? 1.5 : 1;
  return { x: dx * remotePerCss * accel, y: dy * remotePerCss * accel };
}
