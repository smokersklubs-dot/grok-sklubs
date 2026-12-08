/**
 * The constellation's drawing engine: one Canvas 2D, no DOM node per bot. It stamps each bot's cached character image
 * (sprites.tsx), its role badge (icons.ts), the mark of the model it thinks with (modelmarks.ts) and its live state;
 * draws the team's structure as one clean, gently curved line per bot (a tree around the master, lib/constellation.ts
 * treeOf); lights the way between two bots that work together, and sends a glowing packet along it when a message or a
 * hand-off passes (motion.ts); hovering or focusing a bot lights the ways to its real partners and dims the rest.
 *
 * Life: a working bot breathes and now and then shows what it does (an action chip with its role's icon), a bot waiting
 * for you pulses a soft ring, a bot that receives something gives a small bounce. It draws only when something changed,
 * runs a frame loop only while something moves (at most about 30 frames a second when only the quiet life moves), and
 * stops entirely while paused (page hidden, view off screen). Under reduced motion: nothing moves at all; the states,
 * the lit ways and the marks stay as still, readable signs.
 */
import { treePath, type NodeState } from "../../lib/constellation";
import type { ModelBrand } from "../../lib/modelbrand";
import type { IconName } from "../Icon";
import { badgeImage } from "./icons";
import { modelBadgeImage } from "./modelmarks";
import { BUBBLE_MAX, BUBBLE_MS, bubbleBox, chipImage, drawBubble, drawDoc, drawFlow, easeInOut, easeOutBack, fitText, FLOW_SPEED, FLOW_SPEED_LIVE, glowImage, packetAt, PACKET_LINGER_MS, PACKET_MAX_MS, PACKET_MIN_MS, PACKET_SPEED, pointOn, segOf, traceSeg, traceSegPart, type Bubble, type Hop, type Packet, type Seg } from "./motion";
import { spriteOf } from "./sprites";

export interface EngineNode {
  id: string; name: string; x: number; y: number; r: number; primary: boolean; sprite: string; fill: string; badge: IconName; state: NodeState; speaking: boolean; match: boolean;
  /** What its action chips show (its role's icon). */
  action?: IconName;
  /** The model it thinks with (null: unknown, no mark). */
  model?: { brand: ModelBrand; family: string } | null;
}
export interface EngineEdge { id: string; a: string; b: string; live: boolean }
export interface EngineGroup { id: string; x: number; y: number; r: number; label: string }
export interface EngineTheme { badge: string; link: string; linkLive: string; dot: string; flow: string; mint: string; blue: string; text: string; text2: string; surface: string; border: string; focus: string; halo: string; font: string; shadow: string }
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

const MIN_K = 0.2, MAX_K = 3.2;
/** The zoom under which a character gets too small to read on the first view. */
const READABLE_K = 0.8;
/** The quiet life (breathing, chips, rings) is drawn at about this many frames a second; packets at the screen's rate. */
const AMBIENT_MS = 33;
const BOUNCE_MS = 620;
/** An action chip: shown CHIP_MS within a cycle of CHIP_EVERY ± a little, per bot. */
const CHIP_MS = 1900, CHIP_EVERY = 6200;
const MAX_PACKETS = 40;

const keyOf = (a: string, b: string) => `${a}>${b}`;

export class ConstellationEngine {
  private ctx: CanvasRenderingContext2D;
  private nodes: EngineNode[] = [];
  private byId = new Map<string, EngineNode>();
  private edges: EngineEdge[] = [];
  private groups: EngineGroup[] = [];
  /** The team's structure: `[parent, child]` (lib/constellation.ts treeOf), and each line's geometry. */
  private tree: [string, string][] = [];
  private segs = new Map<string, Seg>();
  /** The side lines between neighbours (lib/constellation.ts tiesOf), and which way the calm flow runs on each line. */
  private ties = new Map<string, Seg>();
  private flowDir = new Map<string, boolean>();
  private bubbles: Bubble[] = [];
  /** Bubble texts already measured (measuring every frame costs). */
  private fits = new Map<string, { text: string; w: number }>();
  /** Lines on the way between two bots that worked together lately (lit softly). */
  private liveSegs = new Set<string>();
  /** Who works with whom (every link of the command view), for the hover. */
  private partners = new Map<string, Set<string>>();
  /** Hovered or focused bot: the ways to its partners (lit), its own way to the master, the bots kept bright. */
  private hl: { id: string; partnerSegs: Set<string>; chainSegs: Set<string>; bright: Set<string> } | null = null;
  private packets: Packet[] = [];
  private bounces = new Map<string, number>();
  private theme: EngineTheme | null = null;
  private k = 1; private tx = 0; private ty = 0;
  private w = 0; private h = 0; private dpr = 1;
  private touched = false;
  private raf = 0;
  private dirty = true;
  private paused = false;
  private reduced = false;
  private lastDraw = 0;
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
  setScene(nodes: EngineNode[], edges: EngineEdge[], groups: EngineGroup[], tree: [string, string][] = [], ties: [string, string][] = []): void {
    const first = !this.nodes.length;
    this.nodes = [...nodes].sort((a, b) => Number(a.primary) - Number(b.primary));
    this.byId = new Map(nodes.map((n) => [n.id, n]));
    this.edges = edges.filter((e) => this.byId.has(e.a) && this.byId.has(e.b));
    this.groups = groups;
    this.tree = tree.filter(([a, b]) => this.byId.has(a) && this.byId.has(b));
    this.segs = new Map(this.tree.map(([a, b]) => [keyOf(a, b), segOf(this.byId.get(a)!, this.byId.get(b)!)]));
    // Side lines: drawn from the bot nearer the centre, so the calm flow runs outwards there too.
    this.ties = new Map(ties.filter(([a, b]) => this.byId.has(a) && this.byId.has(b)).map(([a, b]) => {
      const [u, v] = [this.byId.get(a)!, this.byId.get(b)!].sort((x, y) => Math.hypot(x.x, x.y) - Math.hypot(y.x, y.y));
      return [keyOf(u.id, v.id), segOf(u, v)];
    }));
    this.flowDir = new Map();
    this.partners = new Map();
    const tie = (a: string, b: string) => { const s = this.partners.get(a) ?? new Set<string>(); s.add(b); this.partners.set(a, s); };
    for (const e of this.edges) { tie(e.a, e.b); tie(e.b, e.a); }
    this.liveSegs = new Set();
    for (const e of this.edges) if (e.live) for (const h of this.hopsOf(e.a, e.b)) { this.liveSegs.add(keyOf(h.seg.a, h.seg.b)); this.flowDir.set(keyOf(h.seg.a, h.seg.b), h.forward); }
    this.highlight();
    if (first || !this.touched) this.fit();
    this.invalidate();
  }
  setTheme(t: EngineTheme): void { this.theme = t; this.invalidate(); }
  setReducedMotion(on: boolean): void { this.reduced = on; if (on) { this.packets = []; this.bounces.clear(); } this.invalidate(); }
  setPaused(on: boolean): void { this.paused = on; if (on) cancelAnimationFrame(this.raf), (this.raf = 0); else this.invalidate(); }
  setFocus(id: string | null): void { this.focus = id; this.highlight(); this.invalidate(); }
  setHover(id: string | null): void { if (this.hover !== id) { this.hover = id; this.highlight(); this.invalidate(); } }
  hasNode(id: string): boolean { return this.byId.has(id); }

  /** The steps of the way from `a` to `b` along the tree. */
  private hopsOf(a: string, b: string): Hop[] {
    const path = treePath(this.tree, a, b);
    const hops: Hop[] = [];
    for (let i = 1; i < path.length; i++) {
      const down = this.segs.get(keyOf(path[i - 1], path[i]));
      const up = down ? null : this.segs.get(keyOf(path[i], path[i - 1]));
      if (down) hops.push({ seg: down, forward: true });
      else if (up) hops.push({ seg: up, forward: false });
    }
    return hops;
  }

  /** The hovered (else focused) bot's partners and ways. */
  private highlight(): void {
    const id = this.hover ?? this.focus;
    if (!id || !this.byId.has(id) || this.opts.muted) { this.hl = null; return; }
    const partnerSegs = new Set<string>(), chainSegs = new Set<string>(), bright = new Set<string>([id]);
    for (const p of this.partners.get(id) ?? []) {
      bright.add(p);
      for (const h of this.hopsOf(id, p)) partnerSegs.add(keyOf(h.seg.a, h.seg.b));
    }
    const root = this.nodes.find((n) => n.primary)?.id ?? this.tree[0]?.[0];
    if (root) for (const h of this.hopsOf(id, root)) { const k = keyOf(h.seg.a, h.seg.b); if (!partnerSegs.has(k)) chainSegs.add(k); }
    this.hl = { id, partnerSegs, chainSegs, bright };
  }

  /**
   * Something passes from `a` to `b`: their way along the tree lights up and a packet travels on it — a glowing dot for
   * a message, a small document for a hand-off — and `b` gives a small bounce when it lands (nothing under reduced
   * motion or while paused: the lit ways of recent work stay).
   */
  pulse(a: string, b: string, kind: "message" | "handoff" = "message"): void {
    if (this.reduced || this.paused || a === b || !this.byId.has(a) || !this.byId.has(b)) return;
    const hops = this.hopsOf(a, b);
    if (!hops.length) return;
    const length = hops.reduce((s, h) => s + h.seg.len, 0);
    if (this.packets.length >= MAX_PACKETS) this.packets.shift();
    // From now on the work on these lines flows the way this one went (who sends to whom).
    for (const h of hops) this.flowDir.set(keyOf(h.seg.a, h.seg.b), h.forward);
    this.packets.push({ from: a, to: b, hops, length, t0: performance.now(), dur: Math.max(PACKET_MIN_MS, Math.min(PACKET_MAX_MS, length / PACKET_SPEED)), kind, arrived: false });
    this.invalidate();
  }

  /**
   * A little phrase above bot `id` for a few seconds. Refused (false) under reduced motion, while paused, on the quiet
   * landing version, when BUBBLE_MAX are already shown, or when it would leave the screen, cover the controls along the
   * bottom and right edges, another bot or another bubble: the caller may try another bot.
   */
  say(id: string, text: string, ms = BUBBLE_MS): boolean {
    if (this.reduced || this.paused || this.opts.muted || !this.theme || !text.trim()) return false;
    const now = performance.now();
    this.bubbles = this.bubbles.filter((b) => now - b.t0 < b.ms);
    if (this.bubbles.length >= BUBBLE_MAX || this.bubbles.some((b) => b.id === id)) return false;
    const box = this.bubbleOf(id, text);
    if (!box) return false;
    const m = 8;
    if (box.x < m || box.y < m || box.x + box.w > this.w - 64 || box.y + box.h > this.h - 64) return false;
    // Nor over another bot's face.
    for (const n of this.nodes) {
      if (n.id === id || !n.match) continue;
      const c = this.toScreen(n.x, n.y), r = n.r * this.k + 4;
      const nx = Math.max(box.x, Math.min(c.x, box.x + box.w)), ny = Math.max(box.y, Math.min(c.y, box.y + box.h));
      if (Math.hypot(c.x - nx, c.y - ny) < r) return false;
    }
    for (const b of this.bubbles) {
      const o = this.bubbleOf(b.id, b.text);
      if (o && box.x < o.x + o.w + m && o.x < box.x + box.w + m && box.y < o.y + o.h + m && o.y < box.y + box.h + m) return false;
    }
    this.bubbles.push({ id, text, t0: now, ms });
    this.invalidate();
    return true;
  }
  /** Where the bubble of a bot sits on screen now (null: not on the map). */
  private bubbleOf(id: string, text: string): { x: number; y: number; w: number; h: number; text: string } | null {
    const n = this.byId.get(id);
    if (!n || !n.match || !this.theme) return null;
    const p = this.toScreen(n.x, n.y);
    const max = Math.min(230, this.w * 0.6);
    const fk = `${text}|${max}|${this.theme.font}`;
    let fit = this.fits.get(fk);
    if (!fit) { fit = fitText(this.ctx, text, max, this.theme.font); if (this.fits.size > 60) this.fits.clear(); this.fits.set(fk, fit); }
    return { ...bubbleBox(p.x, p.y - n.r * this.k - 4, fit.w), text: fit.text };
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
  /** The quiet life: someone matched is working, waiting for you or writing. */
  private alive(): boolean {
    return this.nodes.some((n) => n.match && (n.state === "working" || n.state === "waiting" || n.speaking));
  }
  private frame(now: number): void {
    this.raf = 0;
    if (this.paused) return;
    this.packets = this.packets.filter((p) => now - p.t0 < p.dur + PACKET_LINGER_MS);
    for (const [id, t0] of this.bounces) if (now - t0 > BOUNCE_MS) this.bounces.delete(id);
    this.bubbles = this.bubbles.filter((b) => now - b.t0 < b.ms);
    const busy = !this.reduced && (this.packets.length > 0 || this.bounces.size > 0);
    // The quiet life, and the fluid: it flows as long as there are lines to flow on.
    const ambient = !this.reduced && (this.alive() || this.bubbles.length > 0 || this.segs.size > 0);
    if (this.dirty || busy || (ambient && now - this.lastDraw >= AMBIENT_MS)) { this.draw(now); this.lastDraw = now; this.dirty = false; }
    if (busy || ambient) this.raf = requestAnimationFrame((t) => this.frame(t));
  }

  /** A bot's per-id phase in [0, 1) for a period (stable, spread so they never move in step). */
  private phase(id: string, period: number, now: number): number {
    let h = 0;
    for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
    return ((now + (h % 100_000)) % period) / period;
  }

  private draw(now: number): void {
    const t = this.theme;
    const ctx = this.ctx;
    if (!t) return;
    const { dpr, k } = this;
    const muted = !!this.opts.muted;
    const still = this.reduced;
    const hl = this.hl;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.setTransform(dpr * k, 0, 0, dpr * k, dpr * this.tx, dpr * this.ty);
    const view = { x0: -this.tx / k - 60, y0: -this.ty / k - 60, x1: (this.w - this.tx) / k + 60, y1: (this.h - this.ty) / k + 60 };
    const inView = (x: number, y: number, r: number) => x + r > view.x0 && x - r < view.x1 && y + r > view.y0 && y - r < view.y1;
    const segIn = (g: Seg) => inView((g.ax + g.bx) / 2, (g.ay + g.by) / 2, g.len / 2 + 20);
    const shown = (g: Seg) => this.byId.get(g.a)!.match && this.byId.get(g.b)!.match;
    /** A stroke of constant width on screen (px), a touch heavier when zoomed in. */
    const px = (w: number) => (w * Math.min(1.5, Math.max(0.85, Math.sqrt(k)))) / k;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    // 1. The web: side lines between neighbours, softer; then the structure, one thin curved line per bot.
    ctx.beginPath();
    for (const g of this.ties.values()) if (shown(g) && segIn(g)) traceSeg(ctx, g);
    ctx.lineWidth = px(1);
    ctx.strokeStyle = t.link;
    ctx.globalAlpha = (muted ? 0.4 : 0.62) * (hl ? 0.45 : 1);
    ctx.stroke();
    ctx.beginPath();
    for (const g of this.segs.values()) if (shown(g) && segIn(g)) traceSeg(ctx, g);
    ctx.lineWidth = px(1.15);
    ctx.globalAlpha = (muted ? 0.6 : 1) * (hl ? 0.45 : 1);
    ctx.stroke();

    // The transfer fluid: soft particles flowing from bot to bot — outwards from the master when nothing passes, the
    // way the work goes on lit lines (denser, brighter). Not under reduced motion; not drawn when too small to see.
    if (!still && k > 0.3) {
      const size = 9, gpx = Math.max(4, Math.round(size * k * dpr));
      const calm = glowImage(t.flow, gpx), hot = glowImage(t.dot, gpx);
      const seed = (g: Seg) => ((g.a.charCodeAt(g.a.length - 1) * 31 + g.b.charCodeAt(g.b.length - 1) * 17) % 97) / 97;
      const flow = (key: string, g: Seg, liveLine: boolean, dimmed: boolean, tie = false) => {
        if (!shown(g) || !segIn(g)) return;
        const fwd = this.flowDir.get(key) ?? true;
        if (liveLine) drawFlow(ctx, g, fwd, now, 44, FLOW_SPEED_LIVE, seed(g), hot, size, dimmed ? 0.3 : 0.85);
        else drawFlow(ctx, g, fwd, now, tie ? 130 : 80, FLOW_SPEED, seed(g), calm, size * 0.85, (muted ? 0.45 : 0.7) * (dimmed ? 0.25 : 1) * (tie ? 0.7 : 1));
      };
      for (const [key, g] of this.ties) flow(key, g, false, !!hl, true);
      for (const [key, g] of this.segs) {
        const liveLine = hl ? hl.partnerSegs.has(key) : this.liveSegs.has(key);
        flow(key, g, liveLine, !!hl && !liveLine && !hl.chainSegs.has(key));
      }
      ctx.globalAlpha = 1;
    }

    // 2. Real work, shown on the structure: the ways between bots that worked together lately, softly lit.
    const lit = (keys: Iterable<string>, color: string, width: number, alpha: number) => {
      ctx.beginPath();
      let any = false;
      for (const key of keys) { const g = this.segs.get(key); if (g && shown(g) && segIn(g)) { traceSeg(ctx, g); any = true; } }
      if (!any) return;
      ctx.lineWidth = px(width);
      ctx.strokeStyle = color;
      ctx.globalAlpha = alpha;
      ctx.stroke();
    };
    if (!hl) lit(this.liveSegs, t.linkLive, 1.3, muted ? 0.22 : 0.26);
    else {
      lit(hl.chainSegs, t.text2, 1.35, 0.55);
      lit(hl.partnerSegs, t.linkLive, 2.1, 0.95);
    }

    // 3. Packets: the way lights up behind a glowing head (a document for a hand-off).
    for (const p of this.packets) {
      const u = Math.min(1, (now - p.t0) / p.dur);
      const fade = u < 1 ? Math.min(1, (now - p.t0) / 180) : Math.max(0, 1 - (now - p.t0 - p.dur) / PACKET_LINGER_MS);
      const at = packetAt(p, easeInOut(u) * p.length);
      // The lit trail: every hop up to the head.
      ctx.beginPath();
      for (let i = 0; i <= at.hop; i++) {
        const h = p.hops[i];
        if (!segIn(h.seg)) continue;
        traceSegPart(ctx, h.seg, h.forward, 0, i < at.hop ? 1 : at.s);
      }
      ctx.lineWidth = px(2.2);
      ctx.strokeStyle = t.dot;
      ctx.globalAlpha = 0.75 * fade;
      ctx.stroke();
      // The way still ahead, faintly.
      ctx.beginPath();
      for (let i = at.hop; i < p.hops.length; i++) {
        const h = p.hops[i];
        if (!segIn(h.seg)) continue;
        traceSegPart(ctx, h.seg, h.forward, i === at.hop ? at.s : 0, 1);
      }
      ctx.lineWidth = px(1.6);
      ctx.globalAlpha = 0.28 * fade;
      ctx.stroke();
      if (u >= 1) {
        if (!p.arrived) { p.arrived = true; this.bounces.set(p.to, now); }
        continue;
      }
      if (!inView(at.x, at.y, 20)) continue;
      ctx.globalAlpha = fade;
      if (p.kind === "handoff") {
        ctx.shadowColor = t.dot; ctx.shadowBlur = 12 * dpr;
        drawDoc(ctx, at.x, at.y, 11, t.surface, t.dot, k);
        ctx.shadowBlur = 0;
      } else {
        const tail = pointOn(p.hops[at.hop].seg, Math.max(0, at.s - 0.08), p.hops[at.hop].forward);
        ctx.fillStyle = t.dot;
        ctx.globalAlpha = 0.35 * fade;
        ctx.beginPath(); ctx.arc(tail.x, tail.y, 2.4, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = fade;
        ctx.shadowColor = t.dot; ctx.shadowBlur = 14 * dpr;
        ctx.beginPath(); ctx.arc(at.x, at.y, 4, 0, Math.PI * 2); ctx.fill();
        ctx.shadowBlur = 0;
        ctx.fillStyle = t.surface;
        ctx.beginPath(); ctx.arc(at.x, at.y, 1.6, 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.globalAlpha = 1;

    // 4. Bots.
    const chipsToDraw: { n: EngineNode; x: number; y: number; u: number }[] = [];
    for (const n of this.nodes) {
      if (!inView(n.x, n.y, n.r * 2.2)) continue;
      const faded = hl && !hl.bright.has(n.id);
      const dim = (!n.match ? 0.13 : n.state === "idle" ? 0.55 : 1) * (faded ? 0.32 : 1);
      // Breathing (working), a small bounce (something landed): never under reduced motion.
      let y = n.y, scale = 1;
      if (!still && n.match && n.state === "working") { const ph = this.phase(n.id, 3400, now); y += Math.sin(ph * Math.PI * 2) * 1.3; scale = 1 + Math.sin(ph * Math.PI * 2 + 1.2) * 0.012; }
      const b0 = this.bounces.get(n.id);
      if (!still && b0 !== undefined) { const u = (now - b0) / BOUNCE_MS; scale *= 1 + Math.sin(Math.min(1, u) * Math.PI) * 0.16 * (1 - u * 0.5); }
      const r = n.r * scale;
      if (n.match && n.state === "working" && !faded) {
        // A thin mint ring, and a brighter arc running round it.
        ctx.lineWidth = px(1.6);
        ctx.strokeStyle = t.mint;
        ctx.globalAlpha = still ? 0.8 : 0.28;
        ctx.beginPath(); ctx.arc(n.x, y, r + 3.2, 0, Math.PI * 2); ctx.stroke();
        if (!still) {
          const a0 = this.phase(n.id, 2400, now) * Math.PI * 2;
          ctx.globalAlpha = 0.9;
          ctx.lineWidth = px(2);
          ctx.beginPath(); ctx.arc(n.x, y, r + 3.2, a0, a0 + Math.PI * 0.55); ctx.stroke();
        }
      }
      if (n.match && n.state === "waiting" && !faded) {
        ctx.lineWidth = px(1.8);
        ctx.strokeStyle = t.blue;
        ctx.globalAlpha = 1;
        ctx.beginPath(); ctx.arc(n.x, y, r + 3.2, 0, Math.PI * 2); ctx.stroke();
        if (!still) {
          const ph = this.phase(n.id, 2200, now);
          ctx.globalAlpha = 0.4 * (1 - ph);
          ctx.lineWidth = px(1.4);
          ctx.beginPath(); ctx.arc(n.x, y, r + 3.2 + ph * 9, 0, Math.PI * 2); ctx.stroke();
        }
      }
      ctx.globalAlpha = dim * (muted ? 0.92 : 1);
      const sp = spriteOf(n.sprite);
      if (sp) {
        const full = r * 2 * (1 + 2 * sp.pad);
        ctx.drawImage(sp.canvas, n.x - full / 2, y - full / 2, full, full);
      } else {
        ctx.fillStyle = n.fill;
        ctx.beginPath(); ctx.arc(n.x, y, r * 0.86, 0, Math.PI * 2); ctx.fill();
      }
      // Badges: the role bottom right, the model bottom left; their pixel size follows the zoom (crisp at any zoom).
      if (n.match || !muted) {
        const bd = n.r * (n.primary ? 0.6 : 0.84);
        const bpx = Math.max(8, Math.round(bd * k * dpr));
        ctx.drawImage(badgeImage(n.badge, bpx, { bg: t.badge, rim: t.border, fg: t.text }), n.x + n.r * 0.66 - bd / 2, y + n.r * 0.62 - bd / 2, bd, bd);
        if (n.model) {
          const md = n.r * (n.primary ? 0.62 : 0.88);
          const mpx = Math.max(8, Math.round(md * k * dpr));
          ctx.drawImage(modelBadgeImage(n.model.brand, n.model.family, mpx, { bg: t.surface, rim: t.border, fg: t.text, font: t.font }), n.x - n.r * 0.66 - md / 2, y + n.r * 0.62 - md / 2, md, md);
        }
      }
      if (n.match && n.state === "waiting") {
        const dx = n.x + n.r * 0.72, dy = y - n.r * 0.72;
        ctx.globalAlpha = faded ? 0.4 : 1;
        ctx.fillStyle = t.surface;
        ctx.beginPath(); ctx.arc(dx, dy, 4.6, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = t.blue;
        ctx.beginPath(); ctx.arc(dx, dy, 3.2, 0, Math.PI * 2); ctx.fill();
      }
      if (n.match && n.speaking && !faded) {
        // « … »: a small bubble with three dots that rise in turn (still under reduced motion).
        const bx = n.x - n.r * 0.95, by = y - n.r * 1.05;
        ctx.globalAlpha = 0.96;
        ctx.fillStyle = t.surface;
        ctx.strokeStyle = t.border;
        ctx.lineWidth = px(1);
        ctx.beginPath(); ctx.roundRect(bx - 11, by - 6, 22, 12, 6); ctx.fill(); ctx.stroke();
        ctx.fillStyle = t.text2;
        for (let i = 0; i < 3; i++) {
          const lift = still ? 0 : Math.max(0, Math.sin((this.phase(n.id, 1100, now) - i * 0.16) * Math.PI * 2)) * 1.8;
          ctx.globalAlpha = still ? 0.9 : 0.55 + lift * 0.25;
          ctx.beginPath(); ctx.arc(bx - 5.5 + i * 5.5, by - lift, 1.5, 0, Math.PI * 2); ctx.fill();
        }
      }
      // What it does, now and then (working bots, readable sizes, not under reduced motion).
      if (!still && !muted && n.match && n.state === "working" && !n.speaking && !faded && n.action && k * n.r >= 11) {
        const u = this.phase(n.id + "#chip", CHIP_EVERY + (n.id.length % 5) * 450, now) * (CHIP_EVERY / CHIP_MS);
        if (u < 1) chipsToDraw.push({ n, x: n.x + n.r * 0.95, y: y - n.r * 1.15, u });
      }
      ctx.globalAlpha = 1;
      if (this.focus === n.id || this.hover === n.id) {
        ctx.lineWidth = 2 / k;
        ctx.strokeStyle = this.focus === n.id ? t.focus : t.text2;
        ctx.beginPath(); ctx.arc(n.x, y, n.r + 8, 0, Math.PI * 2); ctx.stroke();
      }
    }

    // 5. Action chips, above the bots: pop in, float up a little, fade out.
    for (const c of chipsToDraw) {
      const size = 22;
      const pop = c.u < 0.18 ? easeOutBack(c.u / 0.18) : 1;
      const alpha = c.u < 0.12 ? c.u / 0.12 : c.u > 0.78 ? (1 - c.u) / 0.22 : 1;
      const s = size * Math.max(0.2, pop);
      const cpx = Math.max(10, Math.round(size * k * dpr));
      const img = chipImage(c.n.action!, cpx, { bg: t.surface, fg: t.text, rim: t.border, shadow: t.shadow });
      const outer = s * (img.width / cpx);
      ctx.globalAlpha = Math.max(0, alpha);
      ctx.drawImage(img, c.x - outer / 2, c.y - c.u * 6 - outer / 2, outer, outer);
    }
    ctx.globalAlpha = 1;

    // Words in screen space, never smaller than 12.5 px: bot names once zoomed in, then the little phrases.
    if (muted) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    if (k >= 1.35) {
      ctx.font = `550 12.5px ${t.font}`;
      ctx.fillStyle = t.text;
      for (const n of this.nodes) {
        if (!n.match) continue;
        const p = this.toScreen(n.x, n.y + n.r);
        if (p.x < -80 || p.x > this.w + 80 || p.y < -20 || p.y > this.h + 30) continue;
        ctx.globalAlpha = hl && !hl.bright.has(n.id) ? 0.35 : 1;
        ctx.fillText(n.name.length > 18 ? `${n.name.slice(0, 17)}…` : n.name, p.x, p.y + 17);
      }
      ctx.globalAlpha = 1;
    }
    this.drawBubbles(now);
  }

  private drawBubbles(now: number): void {
    const t = this.theme!;
    for (const b of this.bubbles) {
      const box = this.bubbleOf(b.id, b.text);
      if (!box) continue;
      const age = now - b.t0;
      const alpha = Math.min(1, age / 220, (b.ms - age) / 420);
      if (alpha <= 0) continue;
      const rise = (1 - Math.min(1, age / 260)) * 6;
      drawBubble(this.ctx, { ...box, y: box.y + rise }, box.text, alpha, { bg: t.surface, rim: t.border, fg: t.text, shadow: t.shadow, font: t.font });
    }
    this.ctx.globalAlpha = 1;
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
