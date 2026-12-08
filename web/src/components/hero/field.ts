/**
 * The landing hero's living network (decorative, simulated motion, no data): hundreds of tiny team characters drift in
 * a slow flow field and gather in loose clusters; dotted links come and go between near neighbours; small light
 * packets (mint, electric blue) travel along them; a « … » bubble pops up now and then; the lead character wanders
 * through and the ones it passes turn toward it while their links to it light up.
 *
 * One Canvas 2D, drawn by a frame loop that only runs while the hero is on screen and the tab visible. The number of
 * characters adapts to the screen and to the measured frame time. `still()` draws one settled frame (reduced motion).
 */
import type { HeroLook, HeroLooks } from "./looks";

interface Mote {
  x: number; y: number; vx: number; vy: number;
  z: number; look: number; cluster: number; phase: number;
  hop: number; typing: number; lit: number; turn: number;
  /** Where it was last drawn (screen CSS px), for taps. */
  sx: number; sy: number; ss: number;
}
interface Packet { a: number; b: number; t: number; speed: number; color: 0 | 1; lead: boolean }
interface Cluster { x: number; y: number; r: number; ax: number; ay: number }

export interface FieldOptions { phone: boolean; dprCap: number }

const MINT = [133, 214, 165] as const; // menthe (tokens.css --bot-menthe)
const BLUE = [138, 185, 234] as const; // bleu ciel (--bot-bleu-ciel)
const ICY = "200, 214, 236";
const LINK = 88; // px: neighbours closer than this may be linked
const MAX_LINKS = 3;

/** A small deterministic random source (the settled frame looks the same every time). */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A smooth, cheap flow angle (layered sines: organic enough, no table). */
function flow(x: number, y: number, t: number): number {
  return Math.sin(x * 0.0021 + t * 0.11 + Math.sin(y * 0.0017 - t * 0.07) * 1.9) * 2.2
    + Math.cos(y * 0.0026 - t * 0.09 + Math.cos(x * 0.0013 + t * 0.05) * 1.4) * 1.6;
}

/** How many characters fit this screen: about 250–400 on a computer, 120–180 on a phone. */
export function fieldCount(w: number, h: number, phone: boolean, cores = 8): number {
  const area = w * h;
  const n = phone ? Math.min(180, Math.max(120, area / 2000)) : Math.min(400, Math.max(250, area / 3300));
  return Math.round(cores <= 4 ? Math.max(phone ? 120 : 250, n * 0.85) : n);
}

function glowSprite(rgb: readonly number[]): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, "rgba(255, 255, 255, 1)");
  grad.addColorStop(0.18, `rgba(${rgb.join(",")}, 0.95)`);
  grad.addColorStop(0.45, `rgba(${rgb.join(",")}, 0.32)`);
  grad.addColorStop(1, `rgba(${rgb.join(",")}, 0)`);
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return c;
}

export class HeroField {
  private ctx: CanvasRenderingContext2D;
  private w = 0; private h = 0; private dpr = 1;
  private motes: Mote[] = [];
  private active = 0;
  private target = 0;
  private clusters: Cluster[] = [];
  private links: number[] = []; // flat [a, b, alpha*1000, ...]
  private packets: Packet[] = [];
  private looks: HeroLooks | null = null;
  private glow: HTMLCanvasElement[] = [];
  private rand = rng(20261207);
  private t = 0;
  private raf = 0;
  private last = 0;
  private running = false;
  private ema = 16.7;
  private slowFor = 0; private fastFor = 0;
  private spawnPacket = 0; private spawnTyping = 0;
  private pointer = { x: 0, y: 0, on: false, nx: 0, ny: 0 };
  private scroll = 0;
  private lead = { x: 0, y: 0, z: 1, hop: 0 };
  private fade = 0;
  private quiet: { x: number; y: number; w: number; h: number } | null = null;
  private dust: Float32Array = new Float32Array(0); // x, y, z, phase (0–1 of the box)

  constructor(private canvas: HTMLCanvasElement, private opt: FieldOptions) {
    this.ctx = canvas.getContext("2d", { alpha: true })!;
    this.glow = [glowSprite(MINT), glowSprite(BLUE)];
  }

  setLooks(l: HeroLooks): void { this.looks = l; }

  resize(w: number, h: number): void {
    if (w < 2 || h < 2) return;
    const ow = this.w, oh = this.h;
    this.dpr = Math.min(this.opt.dprCap, Math.max(1, window.devicePixelRatio || 1));
    this.canvas.width = Math.round(w * this.dpr);
    this.canvas.height = Math.round(h * this.dpr);
    this.w = w; this.h = h;
    if (ow && oh) {
      // Same field, stretched to the new box: nothing jumps.
      for (const m of this.motes) { m.x *= w / ow; m.y *= h / oh; }
      for (const c of this.clusters) { c.x *= w / ow; c.y *= h / oh; }
    } else {
      this.seed();
    }
    this.target = fieldCount(w, h, this.opt.phone, navigator.hardwareConcurrency || 8);
    while (this.motes.length < this.target) this.motes.push(this.mote());
    this.motes.sort((a, b) => a.z - b.z);
    this.active = Math.min(this.motes.length, this.target);
    if (!this.running && this.looks) this.draw(); // resizing a canvas clears it
  }

  private seed(): void {
    const k = Math.round(Math.min(12, Math.max(5, (this.w * this.h) / 130000)));
    this.clusters = Array.from({ length: k }, (_, i) => ({
      x: this.w * (0.08 + 0.84 * this.rand()), y: this.h * (0.08 + 0.84 * this.rand()),
      r: Math.min(this.w, this.h) * (0.14 + 0.1 * this.rand()), ax: this.rand() * 6.28 + i, ay: this.rand() * 6.28,
    }));
    this.dust = new Float32Array(Array.from({ length: (this.opt.phone ? 140 : 320) * 4 }, () => this.rand()));
    this.motes = [];
    this.lead = { x: this.w * 0.2, y: this.h * 0.7, z: 1, hop: 0 };
  }

  private mote(): Mote {
    const loose = this.rand() < 0.4;
    const cluster = loose ? -1 : Math.floor(this.rand() * this.clusters.length);
    const c = this.clusters[cluster];
    const a = this.rand() * Math.PI * 2, d = Math.sqrt(this.rand());
    const x = c ? c.x + Math.cos(a) * c.r * 1.3 * d : this.rand() * this.w;
    const y = c ? c.y + Math.sin(a) * c.r * 1.3 * d : this.rand() * this.h;
    return { x, y, vx: 0, vy: 0, z: Math.pow(this.rand(), 0.55), look: Math.floor(this.rand() * 1e6), cluster, phase: this.rand() * 6.28, hop: 0, typing: 0, lit: 0, turn: 0, sx: x, sy: y, ss: 0 };
  }

  /** Pointer in canvas CSS px (null when it leaves). */
  setPointer(p: { x: number; y: number } | null): void {
    if (!p) { this.pointer.on = false; return; }
    this.pointer.x = p.x; this.pointer.y = p.y; this.pointer.on = true;
    this.pointer.nx = (p.x / Math.max(1, this.w)) - 0.5;
    this.pointer.ny = (p.y / Math.max(1, this.h)) - 0.5;
  }

  /** The headline's box (canvas CSS px): characters behind it are drawn faint, so the text always reads first. */
  setQuiet(r: { x: number; y: number; w: number; h: number } | null): void { this.quiet = r; if (!this.running && this.looks) this.draw(); }

  /** 1 outside the headline's box, down to 0.3 inside it (0.5 on a phone), with a soft 40 px edge. */
  private calm(x: number, y: number): number {
    const q = this.quiet;
    if (!q) return 1;
    const dx = Math.max(q.x - x, 0, x - (q.x + q.w)), dy = Math.max(q.y - y, 0, y - (q.y + q.h));
    const d = Math.hypot(dx, dy);
    const floor = this.opt.phone ? 0.5 : 0.3; // a phone's headline covers most of the screen: fade less there
    return d >= 40 ? 1 : floor + (1 - floor) * (d / 40);
  }

  setScroll(px: number): void { this.scroll = Math.max(0, px); if (!this.running) this.draw(); }

  /** A tap: the character under it hops and sends a packet to a neighbour. True when one was hit. */
  tap(x: number, y: number): boolean {
    let best = -1, bd = Infinity;
    for (let i = 0; i < this.active; i++) {
      const m = this.motes[i];
      const d = Math.hypot(m.sx - x, m.sy - y);
      if (d < m.ss * 0.6 + 10 && d < bd) { bd = d; best = i; }
    }
    if (best < 0) return false;
    this.motes[best].hop = 1;
    let to = -1, td = Infinity;
    for (let i = 0; i < this.active; i++) {
      if (i === best) continue;
      const d = Math.hypot(this.motes[i].x - this.motes[best].x, this.motes[i].y - this.motes[best].y);
      if (d < td) { td = d; to = i; }
    }
    if (to >= 0) this.packets.push({ a: best, b: to, t: 0, speed: 1.4, color: this.rand() < 0.5 ? 0 : 1, lead: false });
    if (!this.running) this.draw();
    return true;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    const loop = (now: number) => {
      if (!this.running) return;
      const ms = Math.min(100, now - this.last);
      this.last = now;
      this.adapt(ms);
      this.step(Math.min(0.05, ms / 1000));
      this.draw();
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  stop(): void { this.running = false; cancelAnimationFrame(this.raf); }

  /** One settled, beautiful frame and no loop (reduced motion). */
  still(): void {
    this.stop();
    for (let i = 0; i < 260; i++) this.step(1 / 30, true);
    this.fade = 1;
    this.packets = [];
    // A few packets caught mid-way and a couple of « … », frozen.
    for (let i = 0; i + 2 < this.links.length && this.packets.length < 16; i += 3 * 7) {
      if (this.links[i + 2] > 250) this.packets.push({ a: this.links[i], b: this.links[i + 1], t: 0.35 + 0.3 * this.rand(), speed: 0, color: this.packets.length % 2 ? 1 : 0, lead: false });
    }
    let typed = 0;
    for (let i = this.active - 1; i >= 0 && typed < 3; i -= 37) { if (this.motes[i].z > 0.7) { this.motes[i].typing = 1.2; typed++; } }
    this.draw();
  }

  /** Fewer characters when frames come slow, back up when there is room (60 fps computer, 30+ fps phone). */
  private adapt(ms: number): void {
    this.ema += (ms - this.ema) * 0.05;
    const budget = this.opt.phone ? 1000 / 30 : 1000 / 52;
    if (this.ema > budget) { this.slowFor += ms; this.fastFor = 0; } else if (this.ema < budget * 0.7) { this.fastFor += ms; this.slowFor = 0; } else { this.slowFor = 0; this.fastFor = 0; }
    const floor = this.opt.phone ? 70 : 140;
    if (this.slowFor > 1500 && this.active > floor) { this.active = Math.max(floor, Math.round(this.active * 0.85)); this.slowFor = 0; }
    if (this.fastFor > 4000 && this.active < this.target) { this.active = Math.min(this.target, Math.round(this.active * 1.05) + 1); this.fastFor = 0; }
  }

  private step(dt: number, quiet = false): void {
    this.t += dt;
    const t = this.t, w = this.w, h = this.h;
    if (!quiet) this.fade = Math.min(1, this.fade + dt / 1.4);
    // Clusters drift slowly, staying on screen.
    for (const c of this.clusters) {
      c.x += Math.cos(t * 0.05 + c.ax) * 6 * dt;
      c.y += Math.sin(t * 0.043 + c.ay) * 5 * dt;
      c.x = Math.min(w * 0.95, Math.max(w * 0.05, c.x));
      c.y = Math.min(h * 0.95, Math.max(h * 0.05, c.y));
    }
    // The lead wanders on a slow, looping path through the whole field.
    const L = this.lead;
    L.x = w * (0.5 + 0.4 * Math.sin(t * 0.047 + 2.1) + 0.05 * Math.sin(t * 0.21));
    L.y = h * (0.52 + 0.34 * Math.sin(t * 0.071 + 0.4) + 0.04 * Math.cos(t * 0.17));
    L.hop = Math.max(0, L.hop - dt * 1.6);
    const n = this.active;
    const grid = new Map<number, number[]>();
    const cell = LINK;
    const key = (cx: number, cy: number) => cx * 4099 + cy;
    for (let i = 0; i < n; i++) {
      const m = this.motes[i];
      const k = key(Math.floor(m.x / cell), Math.floor(m.y / cell));
      const list = grid.get(k);
      if (list) list.push(i); else grid.set(k, [i]);
    }
    const P = this.pointer;
    for (let i = 0; i < n; i++) {
      const m = this.motes[i];
      const speed = 5 + 11 * m.z;
      const a = flow(m.x, m.y, t + m.z * 3);
      let tx = Math.cos(a) * speed, ty = Math.sin(a) * speed;
      const c = this.clusters[m.cluster];
      if (c) {
        const dx = c.x - m.x, dy = c.y - m.y, d = Math.hypot(dx, dy) || 1;
        if (d > c.r) { const k = Math.min(12, (d - c.r) * 0.08); tx += (dx / d) * k; ty += (dy / d) * k; }
      }
      // Soft walls, a little outside the screen (the field runs edge to edge).
      if (m.x < -10) tx += 12; else if (m.x > w + 10) tx -= 12;
      if (m.y < -10) ty += 12; else if (m.y > h + 10) ty -= 12;
      // The pointer parts the ones right under it and gently draws the ones around.
      if (P.on) {
        const dx = m.x - P.x, dy = m.y - P.y, d = Math.hypot(dx, dy) || 1;
        if (d < 80) { const k = (1 - d / 80) * 60; tx += (dx / d) * k; ty += (dy / d) * k; }
        else if (d < 220) { const k = (1 - (d - 80) / 140) * 7; tx -= (dx / d) * k; ty -= (dy / d) * k; }
      }
      // Personal space.
      const gx = Math.floor(m.x / cell), gy = Math.floor(m.y / cell);
      for (let ox = -1; ox <= 1; ox++) for (let oy = -1; oy <= 1; oy++) {
        const list = grid.get(key(gx + ox, gy + oy));
        if (!list) continue;
        for (const j of list) {
          if (j === i) continue;
          const o = this.motes[j];
          if (Math.abs(o.z - m.z) > 0.3) continue;
          const dx = m.x - o.x, dy = m.y - o.y, d2 = dx * dx + dy * dy;
          const min = 14 + 10 * m.z;
          if (d2 < min * min && d2 > 0.01) { const d = Math.sqrt(d2); const k = (1 - d / min) * 26; tx += (dx / d) * k; ty += (dy / d) * k; }
        }
      }
      // The lead passes: the ones near it turn toward it, and their link to it lights up.
      const lx = L.x - m.x, ly = L.y - m.y, ld = Math.hypot(lx, ly);
      const near = ld < 150 && m.z > 0.35;
      m.lit = near ? Math.min(1, m.lit + dt * 3) : Math.max(0, m.lit - dt * 0.8);
      const turnTo = near ? Math.max(-1, Math.min(1, lx / 120)) : 0;
      m.turn += (turnTo - m.turn) * Math.min(1, dt * 4);
      if (ld < 46 && ld > 0.1) { tx -= (lx / ld) * 30; ty -= (ly / ld) * 30; }
      const ease = Math.min(1, dt * 1.6);
      m.vx += (tx - m.vx) * ease; m.vy += (ty - m.vy) * ease;
      m.x += m.vx * dt; m.y += m.vy * dt;
      m.hop = Math.max(0, m.hop - dt * 2);
      m.typing = Math.max(0, m.typing - dt);
    }
    this.findLinks(grid, key, cell);
    if (quiet) return;
    // Packets: born on a live link, carried along it, gone at the end.
    this.spawnPacket -= dt;
    if (this.spawnPacket <= 0 && this.links.length) {
      this.spawnPacket = (this.opt.phone ? 0.16 : 0.065) * (0.6 + this.rand() * 0.8);
      const at = Math.floor(this.rand() * (this.links.length / 3)) * 3;
      if (this.links[at + 2] > 220) {
        const fwd = this.rand() < 0.5;
        this.packets.push({ a: fwd ? this.links[at] : this.links[at + 1], b: fwd ? this.links[at + 1] : this.links[at], t: 0, speed: 0.55 + this.rand() * 0.5, color: this.rand() < 0.55 ? 0 : 1, lead: false });
      }
      // Now and then one goes to (or comes from) the lead.
      if (this.rand() < 0.18) {
        const lit = [];
        for (let i = 0; i < n; i++) if (this.motes[i].lit > 0.6) lit.push(i);
        if (lit.length) this.packets.push({ a: lit[Math.floor(this.rand() * lit.length)], b: -1, t: 0, speed: 1.1, color: 1, lead: true });
      }
    }
    for (const p of this.packets) p.t += p.speed * dt;
    this.packets = this.packets.filter((p) => p.t < 1 && p.a < n && p.b < n);
    // A « … » pops on a near character now and then.
    this.spawnTyping -= dt;
    if (this.spawnTyping <= 0) {
      this.spawnTyping = 0.5 + this.rand() * 0.9;
      const i = Math.floor(this.rand() * n);
      if (this.motes[i] && this.motes[i].z > 0.55) this.motes[i].typing = 1.8 + this.rand() * 1.4;
    }
  }

  private findLinks(grid: Map<number, number[]>, key: (x: number, y: number) => number, cell: number): void {
    const out: number[] = [];
    const n = this.active;
    const deg = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const m = this.motes[i];
      if (deg[i] >= MAX_LINKS) continue;
      const gx = Math.floor(m.x / cell), gy = Math.floor(m.y / cell);
      for (let ox = 0; ox <= 1; ox++) for (let oy = -1; oy <= 1; oy++) {
        if (ox === 0 && oy < 0) continue;
        const list = grid.get(key(gx + ox, gy + oy));
        if (!list) continue;
        for (const j of list) {
          if (j <= i && ox === 0 && oy === 0) continue;
          if (deg[i] >= MAX_LINKS || deg[j] >= MAX_LINKS) continue;
          const o = this.motes[j];
          if (Math.abs(o.z - m.z) > 0.28) continue;
          const reach = LINK * (0.6 + 0.4 * Math.min(m.z, o.z));
          const d = Math.hypot(m.x - o.x, m.y - o.y);
          if (d >= reach) continue;
          const a = Math.pow(1 - d / reach, 1.3) * (0.35 + 0.65 * Math.min(m.z, o.z));
          out.push(i, j, Math.round(a * 1000));
          deg[i]++; deg[j]++;
        }
      }
    }
    this.links = out;
  }

  /** Where a character shows on screen: depth parallax with the pointer and the scroll, and a light zoom-out. */
  private place(x: number, y: number, z: number): [number, number] {
    const zoom = 1 - Math.min(0.14, this.scroll / Math.max(1, this.h) * 0.2);
    const cx = this.w / 2, cy = this.h / 2;
    const px = -this.pointer.nx * (z - 0.4) * 26;
    const py = -this.pointer.ny * (z - 0.4) * 18 - this.scroll * (0.08 + 0.32 * z);
    return [cx + (x - cx) * zoom + px, cy + (y - cy) * zoom + py];
  }

  private sizeOf(z: number): number { return this.opt.phone ? 9 + 11 * z : 10 + 12 * z; }

  draw(): void {
    const g = this.ctx, dpr = this.dpr;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, this.w, this.h);
    const looks = this.looks;
    if (!looks || !looks.looks.length) return;
    const n = this.active;
    const fade = this.fade;
    const pos = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      const m = this.motes[i];
      const [x, y] = this.place(m.x, m.y, m.z);
      const hop = m.hop > 0 ? Math.sin((1 - m.hop) * Math.PI) * 12 : 0;
      pos[i * 2] = x; pos[i * 2 + 1] = y - hop;
    }
    // Far dust: specks of light deep behind the team, for depth (they twinkle slowly).
    g.fillStyle = `rgb(${ICY})`;
    for (let k = 0; k < this.dust.length; k += 4) {
      const z = this.dust[k + 2] * 0.3;
      const [x, y] = this.place(this.dust[k] * this.w + Math.sin(this.t * 0.05 + k) * 8, this.dust[k + 1] * this.h, z - 0.4);
      g.globalAlpha = (0.12 + 0.3 * this.dust[k + 2] * (0.6 + 0.4 * Math.sin(this.t * 0.8 + this.dust[k + 3] * 40))) * fade;
      const r = 0.5 + this.dust[k + 2] * 0.8;
      g.fillRect(x - r / 2, y - r / 2, r, r);
    }
    g.globalAlpha = 1;
    // Dotted links, a few strokes for all (grouped by brightness).
    g.lineCap = "round";
    g.setLineDash([0.1, 4.2]);
    g.lineWidth = 1.25;
    const BUCKETS = 5;
    for (let bkt = 0; bkt < BUCKETS; bkt++) {
      g.beginPath();
      let any = false;
      for (let k = 0; k < this.links.length; k += 3) {
        const a = this.links[k + 2] / 1000;
        if (Math.min(BUCKETS - 1, Math.floor(a * BUCKETS)) !== bkt) continue;
        const i = this.links[k], j = this.links[k + 1];
        g.moveTo(pos[i * 2], pos[i * 2 + 1]);
        g.lineTo(pos[j * 2], pos[j * 2 + 1]);
        any = true;
      }
      if (any) { g.strokeStyle = `rgba(${ICY}, ${(0.16 + 0.7 * ((bkt + 0.5) / BUCKETS)) * fade})`; g.stroke(); }
    }
    g.setLineDash([]);
    // The lead and its lit links.
    const [lx, ly0] = this.place(this.lead.x, this.lead.y, 1);
    const ly = ly0 - (this.lead.hop > 0 ? Math.sin((1 - this.lead.hop) * Math.PI) * 10 : 0);
    g.globalCompositeOperation = "lighter";
    g.lineWidth = 1.2;
    for (let i = 0; i < n; i++) {
      const m = this.motes[i];
      if (m.lit < 0.02) continue;
      g.strokeStyle = `rgba(${MINT.join(",")}, ${0.5 * m.lit * fade * Math.min(this.calm(pos[i * 2], pos[i * 2 + 1]), this.calm(lx, ly))})`;
      g.beginPath();
      g.moveTo(pos[i * 2], pos[i * 2 + 1]);
      g.lineTo(lx, ly);
      g.stroke();
    }
    g.globalCompositeOperation = "source-over";
    // The characters, far to near (sorted by depth): smaller and dimmer far away, slightly blurred there.
    const pad = looks.pad;
    for (let i = 0; i < n; i++) {
      const m = this.motes[i];
      const look: HeroLook = looks.looks[m.look % looks.looks.length];
      const s = this.sizeOf(m.z);
      const full = s * (1 + 2 * pad);
      const x = pos[i * 2], y = pos[i * 2 + 1];
      g.globalAlpha = (0.26 + 0.74 * Math.pow(m.z, 1.15)) * fade * (1 - 0.1 * Math.abs(m.turn)) * this.calm(x, y);
      const img = m.z < 0.4 ? look.far : look.near;
      if (Math.abs(m.turn) > 0.02 || m.hop > 0) {
        g.setTransform(dpr * (1 - 0.12 * Math.abs(m.turn)), 0, 0, dpr, x * dpr, y * dpr);
        g.rotate(m.turn * 0.22);
        g.drawImage(img, -full / 2, -full / 2, full, full);
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
      } else {
        g.drawImage(img, x - full / 2, y - full / 2, full, full);
      }
      m.sx = x; m.sy = y; m.ss = s;
    }
    g.globalAlpha = 1;
    // The lead: bigger, with a soft halo.
    if (looks.lead) {
      const s = this.opt.phone ? 36 : 42;
      const full = s * (1 + 2 * pad);
      g.globalCompositeOperation = "lighter";
      const lc = this.calm(lx, ly);
      g.globalAlpha = 0.5 * fade * lc;
      g.drawImage(this.glow[1], lx - s * 1.5, ly - s * 1.5, s * 3, s * 3);
      g.globalCompositeOperation = "source-over";
      g.globalAlpha = fade * (0.4 + 0.6 * lc);
      g.drawImage(looks.lead.near, lx - full / 2, ly - full / 2, full, full);
      g.globalAlpha = 1;
    }
    // Packets, with a glow and a short trail.
    g.globalCompositeOperation = "lighter";
    for (const p of this.packets) {
      const ax = pos[p.a * 2], ay = pos[p.a * 2 + 1];
      const bx = p.lead ? lx : pos[p.b * 2], by = p.lead ? ly : pos[p.b * 2 + 1];
      if (ax === undefined || bx === undefined) continue;
      const z = this.motes[p.a]?.z ?? 1;
      const size = (14 + 16 * z) * (p.lead ? 1.2 : 1);
      const env = Math.sin(Math.min(1, p.t) * Math.PI);
      for (let k = 3; k >= 0; k--) {
        const tt = Math.max(0, p.t - k * 0.035);
        const x = ax + (bx - ax) * tt, y = ay + (by - ay) * tt;
        const sz = size * (1 - k * 0.2);
        g.globalAlpha = (k === 0 ? 1 : 0.35 / k) * (0.4 + 0.6 * env) * fade * this.calm(x, y);
        g.drawImage(this.glow[p.color], x - sz / 2, y - sz / 2, sz, sz);
      }
    }
    g.globalAlpha = 1;
    g.globalCompositeOperation = "source-over";
    // « … » bubbles.
    for (let i = 0; i < n; i++) {
      const m = this.motes[i];
      if (m.typing <= 0) continue;
      const s = this.sizeOf(m.z);
      const x = pos[i * 2] + s * 0.45, y = pos[i * 2 + 1] - s * 0.95;
      const appear = Math.min(1, m.typing * 4, (2.6 - Math.min(2.6, m.typing)) * 6 + 0.2);
      g.globalAlpha = Math.max(0, Math.min(1, appear)) * fade * this.calm(x, y);
      const bw = 15, bh = 9;
      g.fillStyle = "rgba(245, 241, 236, 0.94)";
      g.beginPath();
      g.roundRect(x - bw / 2, y - bh / 2, bw, bh, 4.5);
      g.fill();
      for (let d = 0; d < 3; d++) {
        const lift = Math.max(0, Math.sin(this.t * 7 - d * 0.9)) * 1.3;
        g.fillStyle = "rgba(30, 28, 34, 0.85)";
        g.beginPath();
        g.arc(x - 4 + d * 4, y - lift + 0.2, 1.1, 0, Math.PI * 2);
        g.fill();
      }
    }
    g.globalAlpha = 1;
  }
}
