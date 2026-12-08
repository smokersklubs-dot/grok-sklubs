/**
 * The constellation's drawing engine: one Canvas 2D, no DOM node per bot. It stamps each bot's cached character image
 * (sprites.tsx), its badge (icons.ts) and its live state, draws the dotted links and the small dots that travel on them,
 * and handles pan and zoom (mouse, trackpad, touch). It draws only when something changed, runs a frame loop only while
 * something moves, and stops entirely while paused (page hidden, view off screen). Under reduced motion: no travelling
 * dot and no pulse, the states stay as still marks.
 */
import type { NodeState } from "../../lib/constellation";
import type { IconName } from "../Icon";
import { badgeImage } from "./icons";
import { spriteOf } from "./sprites";

export interface EngineNode { id: string; name: string; x: number; y: number; r: number; primary: boolean; sprite: string; fill: string; badge: IconName; state: NodeState; speaking: boolean; match: boolean }
export interface EngineEdge { id: string; a: string; b: string; live: boolean }
export interface EngineGroup { id: string; x: number; y: number; r: number; label: string }
export interface EngineTheme { badge: string; link: string; linkLive: string; dot: string; mint: string; blue: string; text: string; text2: string; surface: string; border: string; focus: string; halo: string; font: string }
export interface EngineOptions {
  interactive: boolean;
  /** The landing page's quiet version: softer, no labels, no hover. */
  muted?: boolean;
  onHover?: (id: string | null) => void;
  onActivate?: (id: string, how: "mouse" | "touch") => void;
  /** A tap or click on no bot. */
  onEmpty?: () => void;
  /** The view moved (pan, zoom): the tooltip follows. */
  onCamera?: () => void;
}

interface Pulse { a: string; b: string; t0: number; dur: number }
const PULSE_MS = 1500;
const MIN_K = 0.2, MAX_K = 3.2;
/** The zoom under which a character gets too small to read on the first view. */
const READABLE_K = 0.8;

export class ConstellationEngine {
  private ctx: CanvasRenderingContext2D;
  private nodes: EngineNode[] = [];
  private byId = new Map<string, EngineNode>();
  private edges: EngineEdge[] = [];
  private groups: EngineGroup[] = [];
  /** The team web: faint lines that tie every bot to the master or a teammate (lib/constellation.ts layout). */
  private mesh: [string, string][] = [];
  private pulses: Pulse[] = [];
  private theme: EngineTheme | null = null;
  private k = 1; private tx = 0; private ty = 0;
  private w = 0; private h = 0; private dpr = 1;
  private touched = false;
  private raf = 0;
  private dirty = true;
  private paused = false;
  private reduced = false;
  private hover: string | null = null;
  private focus: string | null = null;
  private pointers = new Map<number, { x: number; y: number }>();
  private down: { x: number; y: number; t: number; moved: boolean; type: string } | null = null;
  private pinch: { d: number; k: number } | null = null;
  private off: (() => void)[] = [];

  constructor(private canvas: HTMLCanvasElement, private opts: EngineOptions) {
    this.ctx = canvas.getContext("2d")!;
    if (opts.interactive) this.listen();
  }

  destroy(): void {
    cancelAnimationFrame(this.raf);
    for (const f of this.off) f();
    this.off = [];
  }

  // ── Data ──
  setScene(nodes: EngineNode[], edges: EngineEdge[], groups: EngineGroup[], mesh: [string, string][] = []): void {
    const first = !this.nodes.length;
    this.nodes = [...nodes].sort((a, b) => Number(a.primary) - Number(b.primary));
    this.byId = new Map(nodes.map((n) => [n.id, n]));
    this.edges = edges.filter((e) => this.byId.has(e.a) && this.byId.has(e.b));
    this.groups = groups;
    this.mesh = mesh.filter(([a, b]) => this.byId.has(a) && this.byId.has(b));
    if (first || !this.touched) this.fit();
    this.invalidate();
  }
  setTheme(t: EngineTheme): void { this.theme = t; this.invalidate(); }
  setReducedMotion(on: boolean): void { this.reduced = on; if (on) this.pulses = []; this.invalidate(); }
  setPaused(on: boolean): void { this.paused = on; if (on) cancelAnimationFrame(this.raf), (this.raf = 0); else this.invalidate(); }
  setFocus(id: string | null): void { this.focus = id; this.invalidate(); }
  setHover(id: string | null): void { if (this.hover !== id) { this.hover = id; this.invalidate(); } }
  hasNode(id: string): boolean { return this.byId.has(id); }

  /** A small glowing dot from `a` to `b` along their link (nothing under reduced motion or while paused). */
  pulse(a: string, b: string): void {
    if (this.reduced || this.paused || !this.byId.has(a) || !this.byId.has(b)) return;
    if (this.pulses.length > 80) this.pulses.shift();
    this.pulses.push({ a, b, t0: performance.now(), dur: PULSE_MS });
    this.invalidate();
  }

  // ── Camera ──
  resize(w: number, h: number): void {
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.w = w; this.h = h;
    this.canvas.width = Math.max(1, Math.round(w * this.dpr));
    this.canvas.height = Math.max(1, Math.round(h * this.dpr));
    if (!this.touched) this.fit();
    this.invalidate();
  }
  fit(): void {
    if (!this.nodes.length || !this.w) return;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const n of this.nodes) { x0 = Math.min(x0, n.x - n.r); y0 = Math.min(y0, n.y - n.r); x1 = Math.max(x1, n.x + n.r); y1 = Math.max(y1, n.y + n.r); }
    for (const g of this.groups) { x0 = Math.min(x0, g.x - g.r); y0 = Math.min(y0, g.y - g.r - 14); x1 = Math.max(x1, g.x + g.r); y1 = Math.max(y1, g.y + g.r); }
    const pad = Math.min(48, this.w * 0.06);
    const contain = Math.min((this.w - pad * 2) / (x1 - x0), (this.h - pad * 2) / (y1 - y0));
    // The web fills the whole screen and runs past its edges (pan to travel through it), at a size where each
    // character stays readable; a small team that fits is shown whole.
    const cover = Math.max(this.w / (x1 - x0), this.h / (y1 - y0));
    this.k = Math.max(MIN_K, Math.min(1.1, Math.max(cover, contain, READABLE_K)));
    // Centred on the master bot (the world's origin) when there is one.
    const master = this.nodes.find((n) => n.primary);
    const cx = master ? master.x : (x0 + x1) / 2, cy = master ? master.y : (y0 + y1) / 2;
    this.tx = this.w / 2 - cx * this.k;
    this.ty = this.h / 2 - cy * this.k;
    this.touched = false;
    this.invalidate();
    this.opts.onCamera?.();
  }
  zoomBy(f: number, cx = this.w / 2, cy = this.h / 2): void {
    const k = Math.max(MIN_K, Math.min(MAX_K, this.k * f));
    this.tx = cx - ((cx - this.tx) * k) / this.k;
    this.ty = cy - ((cy - this.ty) * k) / this.k;
    this.k = k;
    this.touched = true;
    this.invalidate();
    this.opts.onCamera?.();
  }
  panBy(dx: number, dy: number): void { this.tx += dx; this.ty += dy; this.touched = true; this.invalidate(); this.opts.onCamera?.(); }
  /** Brings a bot into view (keyboard moves) without moving when it is already well inside. */
  reveal(id: string): void {
    const n = this.byId.get(id);
    if (!n) return;
    const p = this.toScreen(n.x, n.y), m = 70;
    if (p.x > m && p.x < this.w - m && p.y > m && p.y < this.h - m) return;
    this.tx += this.w / 2 - p.x; this.ty += this.h / 2 - p.y;
    this.touched = true;
    this.invalidate();
    this.opts.onCamera?.();
  }
  toScreen(x: number, y: number): { x: number; y: number } { return { x: x * this.k + this.tx, y: y * this.k + this.ty }; }
  /** Where a bot is on screen (CSS px in the canvas), with its radius on screen. */
  screenOf(id: string): { x: number; y: number; r: number } | null {
    const n = this.byId.get(id);
    if (!n) return null;
    const p = this.toScreen(n.x, n.y);
    return { ...p, r: n.r * this.k };
  }
  hitTest(sx: number, sy: number): string | null {
    const x = (sx - this.tx) / this.k, y = (sy - this.ty) / this.k;
    const slack = Math.max(0, 10 / this.k - 4);
    for (let i = this.nodes.length - 1; i >= 0; i--) {
      const n = this.nodes[i];
      if (Math.hypot(n.x - x, n.y - y) <= n.r + slack) return n.id;
    }
    return null;
  }

  // ── Frames ──
  invalidate(): void {
    this.dirty = true;
    if (!this.raf && !this.paused) this.raf = requestAnimationFrame((t) => this.frame(t));
  }
  private animating(): boolean {
    if (this.reduced || this.paused) return false;
    return this.pulses.length > 0 || this.nodes.some((n) => n.match && (n.state === "working" || n.speaking));
  }
  private frame(now: number): void {
    this.raf = 0;
    if (this.paused) return;
    this.pulses = this.pulses.filter((p) => now - p.t0 < p.dur);
    const moving = this.animating();
    if (this.dirty || moving) this.draw(now);
    this.dirty = false;
    if (moving) this.raf = requestAnimationFrame((t) => this.frame(t));
  }

  /** The curve of a link: a gentle arc, bent to one side or the other by the pair (stable). */
  private curve(a: EngineNode, b: EngineNode): { cx: number; cy: number } {
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    const dx = b.x - a.x, dy = b.y - a.y;
    const bend = ((a.id.charCodeAt(a.id.length - 1) + b.id.charCodeAt(b.id.length - 1)) % 2 ? 0.14 : -0.14);
    return { cx: mx - dy * bend, cy: my + dx * bend };
  }

  private draw(now: number): void {
    const t = this.theme;
    const ctx = this.ctx;
    if (!t) return;
    const { dpr, k } = this;
    const muted = !!this.opts.muted;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.setTransform(dpr * k, 0, 0, dpr * k, dpr * this.tx, dpr * this.ty);
    const view = { x0: -this.tx / k - 60, y0: -this.ty / k - 60, x1: (this.w - this.tx) / k + 60, y1: (this.h - this.ty) / k + 60 };
    const inView = (x: number, y: number, r: number) => x + r > view.x0 && x - r < view.x1 && y + r > view.y0 && y - r < view.y1;

    // The team web: thin straight lines, faint, under everything (every bot is tied to the master or a teammate).
    ctx.beginPath();
    for (const [ia, ib] of this.mesh) {
      const a = this.byId.get(ia)!, b = this.byId.get(ib)!;
      if (!a.match || !b.match) continue;
      if (!inView((a.x + b.x) / 2, (a.y + b.y) / 2, Math.hypot(a.x - b.x, a.y - b.y) / 2)) continue;
      ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y);
    }
    ctx.lineWidth = 1 / Math.max(0.6, k);
    ctx.strokeStyle = t.link;
    ctx.globalAlpha = muted ? 0.25 : 0.38;
    ctx.stroke();
    ctx.globalAlpha = 1;

    // Links: fine dotted arcs; those used lately in blue.
    const dash = [0.01, 5.5];
    ctx.lineCap = "round";
    for (const live of [false, true]) {
      ctx.beginPath();
      let any = false;
      for (const e of this.edges) {
        if (e.live !== live) continue;
        const a = this.byId.get(e.a)!, b = this.byId.get(e.b)!;
        if (!a.match || !b.match) continue;
        if (!inView((a.x + b.x) / 2, (a.y + b.y) / 2, Math.hypot(a.x - b.x, a.y - b.y))) continue;
        const c = this.curve(a, b);
        ctx.moveTo(a.x, a.y); ctx.quadraticCurveTo(c.cx, c.cy, b.x, b.y);
        any = true;
      }
      if (!any) continue;
      ctx.setLineDash(dash);
      ctx.lineWidth = live ? 2 : 1.6;
      ctx.strokeStyle = live ? t.linkLive : t.link;
      ctx.globalAlpha = muted ? 0.75 : 1;
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;

    // Travelling dots: a glowing head with a short fading tail.
    for (const p of this.pulses) {
      const a = this.byId.get(p.a), b = this.byId.get(p.b);
      if (!a || !b) continue;
      const c = this.curve(a.id < b.id ? a : b, a.id < b.id ? b : a);
      const u = Math.min(1, (now - p.t0) / p.dur);
      const ease = u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2;
      for (let i = 4; i >= 0; i--) {
        const s = Math.max(0, ease - i * 0.035);
        const q = bez(a, c, b, s);
        ctx.globalAlpha = (1 - i / 5) * (u > 0.9 ? (1 - u) * 10 : 1) * (i ? 0.35 : 1);
        ctx.fillStyle = t.dot;
        ctx.shadowColor = t.dot;
        ctx.shadowBlur = i ? 0 : 10 * dpr;
        ctx.beginPath(); ctx.arc(q.x, q.y, i ? 2.1 : 3, 0, Math.PI * 2); ctx.fill();
      }
      ctx.shadowBlur = 0;
    }
    ctx.globalAlpha = 1;

    // Bots.
    const phase = (period: number, id: string) => (((now + (id.charCodeAt(0) * 97 + id.length * 131)) % period) / period);
    for (const n of this.nodes) {
      if (!inView(n.x, n.y, n.r * 2)) continue;
      const dim = !n.match ? 0.13 : n.state === "idle" ? 0.5 : 1;
      if (n.match && n.state === "working") {
        ctx.lineWidth = 2;
        ctx.strokeStyle = t.mint;
        if (this.reduced) { ctx.globalAlpha = 0.75; ctx.beginPath(); ctx.arc(n.x, n.y, n.r + 3, 0, Math.PI * 2); ctx.stroke(); }
        else {
          const ph = phase(2600, n.id);
          ctx.globalAlpha = 0.45 * (1 - ph);
          ctx.beginPath(); ctx.arc(n.x, n.y, n.r + 2 + ph * 10, 0, Math.PI * 2); ctx.stroke();
          ctx.globalAlpha = 0.18;
          ctx.beginPath(); ctx.arc(n.x, n.y, n.r + 2.5, 0, Math.PI * 2); ctx.stroke();
        }
      }
      if (n.match && n.state === "waiting") {
        ctx.globalAlpha = 1;
        ctx.lineWidth = 2;
        ctx.strokeStyle = t.blue;
        ctx.beginPath(); ctx.arc(n.x, n.y, n.r + 3, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.globalAlpha = dim * (muted ? 0.92 : 1);
      const sp = spriteOf(n.sprite);
      if (sp) {
        const full = n.r * 2 * (1 + 2 * sp.pad);
        ctx.drawImage(sp.canvas, n.x - full / 2, n.y - full / 2, full, full);
      } else {
        ctx.fillStyle = n.fill;
        ctx.beginPath(); ctx.arc(n.x, n.y, n.r * 0.86, 0, Math.PI * 2); ctx.fill();
      }
      // Badge: bottom right, its pixel size follows the zoom (crisp at any zoom).
      if (n.match || !muted) {
        const bd = n.r * (n.primary ? 0.6 : 0.84);
        const px = Math.max(8, Math.round(bd * k * dpr));
        const img = badgeImage(n.badge, px, { bg: t.badge, rim: t.border, fg: t.text });
        const bx = n.x + n.r * 0.66, by = n.y + n.r * 0.62;
        ctx.drawImage(img, bx - bd / 2, by - bd / 2, bd, bd);
      }
      if (n.match && n.state === "waiting") {
        const dx = n.x + n.r * 0.72, dy = n.y - n.r * 0.72;
        ctx.globalAlpha = 1;
        ctx.fillStyle = t.surface;
        ctx.beginPath(); ctx.arc(dx, dy, 4.6, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = t.blue;
        ctx.beginPath(); ctx.arc(dx, dy, 3.2, 0, Math.PI * 2); ctx.fill();
      }
      if (n.match && n.speaking) {
        // « … »: a small bubble with three dots that rise in turn (still under reduced motion).
        const bx = n.x - n.r * 0.95, by = n.y - n.r * 1.05;
        ctx.globalAlpha = 0.96;
        ctx.fillStyle = t.surface;
        ctx.strokeStyle = t.border;
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.roundRect(bx - 11, by - 6, 22, 12, 6); ctx.fill(); ctx.stroke();
        ctx.fillStyle = t.text2;
        for (let i = 0; i < 3; i++) {
          const lift = this.reduced ? 0 : Math.max(0, Math.sin((phase(1100, n.id) - i * 0.16) * Math.PI * 2)) * 1.8;
          ctx.globalAlpha = this.reduced ? 0.9 : 0.55 + lift * 0.25;
          ctx.beginPath(); ctx.arc(bx - 5.5 + i * 5.5, by - lift, 1.5, 0, Math.PI * 2); ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
      if (this.focus === n.id || this.hover === n.id) {
        ctx.lineWidth = 2 / k;
        ctx.strokeStyle = this.focus === n.id ? t.focus : t.text2;
        ctx.beginPath(); ctx.arc(n.x, n.y, n.r + 7, 0, Math.PI * 2); ctx.stroke();
      }
    }

    // Words in screen space, never smaller than 12.5 px: team names, and bot names once zoomed in.
    if (muted) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = t.text2;
    ctx.font = `600 12.5px ${t.font}`;
    if ("letterSpacing" in ctx) (ctx as unknown as { letterSpacing: string }).letterSpacing = "0.06em";
    if ("letterSpacing" in ctx) (ctx as unknown as { letterSpacing: string }).letterSpacing = "0px";
    if (k >= 1.35) {
      ctx.font = `550 12.5px ${t.font}`;
      ctx.fillStyle = t.text;
      for (const n of this.nodes) {
        if (!n.match) continue;
        const p = this.toScreen(n.x, n.y + n.r);
        if (p.x < -80 || p.x > this.w + 80 || p.y < -20 || p.y > this.h + 30) continue;
        ctx.fillText(n.name.length > 18 ? `${n.name.slice(0, 17)}…` : n.name, p.x, p.y + 17);
      }
    }
  }

  // ── Pointer, wheel and touch ──
  private listen(): void {
    const c = this.canvas;
    const local = (e: { clientX: number; clientY: number }) => { const r = c.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    const on = <K extends keyof HTMLElementEventMap>(type: K, fn: (e: HTMLElementEventMap[K]) => void, o?: AddEventListenerOptions) => { c.addEventListener(type, fn as EventListener, o); this.off.push(() => c.removeEventListener(type, fn as EventListener, o)); };
    on("pointerdown", (e) => {
      const p = local(e);
      this.pointers.set(e.pointerId, p);
      c.setPointerCapture?.(e.pointerId);
      if (this.pointers.size === 1) this.down = { ...p, t: performance.now(), moved: false, type: e.pointerType };
      if (this.pointers.size === 2) {
        const [a, b] = [...this.pointers.values()];
        this.pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), k: this.k };
        if (this.down) this.down.moved = true;
      }
    });
    on("pointermove", (e) => {
      const p = local(e);
      const prev = this.pointers.get(e.pointerId);
      if (!prev) {
        if (e.pointerType === "mouse") { const id = this.hitTest(p.x, p.y); c.style.cursor = id ? "pointer" : "grab"; if (id !== this.hover) { this.setHover(id); this.opts.onHover?.(id); } }
        return;
      }
      this.pointers.set(e.pointerId, p);
      if (this.pointers.size === 2 && this.pinch) {
        const [a, b] = [...this.pointers.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        this.zoomBy((this.pinch.k * d) / this.pinch.d / this.k, (a.x + b.x) / 2, (a.y + b.y) / 2);
        return;
      }
      if (this.down && !this.down.moved && Math.hypot(p.x - this.down.x, p.y - this.down.y) > 5) { this.down.moved = true; if (this.hover) { this.setHover(null); this.opts.onHover?.(null); } c.style.cursor = "grabbing"; }
      if (this.down?.moved && this.pointers.size === 1) this.panBy(p.x - prev.x, p.y - prev.y);
    });
    const end = (e: PointerEvent) => {
      const p = local(e);
      this.pointers.delete(e.pointerId);
      if (this.pointers.size < 2) this.pinch = null;
      if (this.pointers.size === 0 && this.down) {
        const d = this.down;
        this.down = null;
        c.style.cursor = "grab";
        if (!d.moved && e.type === "pointerup") {
          const id = this.hitTest(p.x, p.y);
          if (id) this.opts.onActivate?.(id, d.type === "mouse" ? "mouse" : "touch");
          else this.opts.onEmpty?.();
        }
      }
    };
    on("pointerup", end);
    on("pointercancel", end);
    on("pointerleave", (e) => { if (e.pointerType === "mouse" && !this.pointers.size && this.hover) { this.setHover(null); this.opts.onHover?.(null); } });
    on("wheel", (e) => {
      e.preventDefault();
      const p = local(e);
      // Pinch on a trackpad (ctrl) or a mouse wheel (whole lines or big steps): zoom; two-finger scroll: pan.
      const mouseWheel = e.deltaMode !== 0 || (e.deltaX === 0 && Math.abs(e.deltaY) >= 50 && Number.isInteger(e.deltaY));
      if (e.ctrlKey || e.metaKey || mouseWheel) this.zoomBy(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0022) * (e.deltaMode ? 16 : 1)), p.x, p.y);
      else this.panBy(-e.deltaX, -e.deltaY);
    }, { passive: false });
  }
}

function bez(a: { x: number; y: number }, c: { cx: number; cy: number }, b: { x: number; y: number }, s: number): { x: number; y: number } {
  const u = 1 - s;
  return { x: u * u * a.x + 2 * u * s * c.cx + s * s * b.x, y: u * u * a.y + 2 * u * s * c.cy + s * s * b.y };
}
