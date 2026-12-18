/**
 * The moving part of the team network (Network.tsx): DOM nodes (a companion picture or a model logo in a halo, a
 * speech bubble, a name tag) placed by network.ts, curved SVG links between them, and small light packets that travel
 * along the links. It runs a frame loop and three gentle schedules (two companions chat, a companion asks a model, a
 * companion finds a « pépite ») only between start() and stop(), which Network.tsx calls as the stage comes on and off
 * screen and the tab is shown or hidden. With `still` (reduced motion) nothing drifts and nothing happens by itself: a
 * tap or a mission still answers, at once, without travelling packets.
 */
import { curvePoint, layoutNetwork, levels, type NetLayout } from "./networkLayout";

export interface NetTexts {
  talk: [string, string][];
  greet: string[];
  modelHi: (name: string) => string;
  ask: (model: string) => string;
  thanks: (model: string) => string;
  modelReply: string[];
  idea: (name: string) => string;
  modelSend: string[];
  got: string[];
  takers: string[];
  gem: (score: number) => string;
  found: (name: string, score: number) => string;
  mission: (text: string) => string;
  tag: (name: string, role: string, model: string) => string;
  poked: (name: string) => string;
  thinkWith: (name: string, model: string) => string;
  shares: (name: string, text: string) => string;
  roles: string[];
}
export interface NetFeed { icon: string; who: string; text: string }
export interface NetBot { id: string; name: string }
export interface NetModel { name: string; maker: string; logo: string; color: string }
interface Node {
  i: number; kind: "bot" | "model"; el: HTMLDivElement; img: HTMLImageElement | null; bub: HTMLSpanElement;
  x: number; y: number; cx: number; cy: number; s: number; ph: number; f: number;
  busy: number; tm: number; bt: number; name: string; color: string; icon: string; bot?: NetBot;
}
interface Packet { a: Node; b: Node; c: SVGCircleElement; link: Link | undefined; t: number; d: number; cb?: () => void }
interface Link { a: number; b: number; bend: number; p: SVGPathElement }

const NS = "http://www.w3.org/2000/svg";
const GESTURES = ["wave", "joy", "peace", "wink", "love", "laugh"];
const pick = <T,>(a: readonly T[]): T => a[Math.floor(Math.random() * a.length)];

export class NetworkEngine {
  private nodes: Node[] = [];
  private links: Link[] = [];
  private packets: Packet[] = [];
  private lay: NetLayout | null = null;
  private W = 0;
  private raf = 0;
  private last = 0;
  private clock = 0;
  private timers: number[] = [];
  private running = false;
  private linkLayer = document.createElementNS(NS, "g");
  private packetLayer = document.createElementNS(NS, "g");

  constructor(
    private stage: HTMLElement,
    private svg: SVGSVGElement,
    private o: { bots: NetBot[]; models: NetModel[]; texts: () => NetTexts; onFeed: (f: NetFeed) => void; picture: (id: string, mood: string, size: number) => { src: string; srcset: string }; still: boolean },
  ) {
    svg.append(this.linkLayer, this.packetLayer);
  }

  get width(): number { return this.W; }

  /** (Re)builds every node and link for the stage's current size. */
  layout(): void {
    this.stage.querySelectorAll(".lx-nb").forEach((e) => e.remove());
    this.linkLayer.replaceChildren();
    this.packetLayer.replaceChildren();
    this.packets = [];
    const r = this.stage.getBoundingClientRect();
    this.W = r.width;
    const lay = (this.lay = layoutNetwork(r.width, r.height));
    const texts = this.o.texts();
    let b = 0, m = 0;
    this.nodes = lay.points.map((p, i) => {
      const el = document.createElement("div");
      const s = lay.sizes[i];
      const isModel = lay.models.includes(i);
      el.style.width = el.style.height = `${s}px`;
      const halo = document.createElement("span");
      halo.className = "lx-halo";
      const bub = document.createElement("span");
      bub.className = `lx-bub${lay.low[i] ? " is-dn" : ""}`;
      const tag = document.createElement("span");
      tag.className = "lx-nm";
      let node: Node;
      if (isModel) {
        const md = this.o.models[m++ % this.o.models.length];
        el.className = "lx-nb is-md";
        halo.style.background = md.color;
        const disc = document.createElement("span");
        disc.className = "lx-mdl";
        const logo = document.createElement("img");
        logo.src = md.logo; logo.alt = ""; logo.decoding = "async";
        disc.append(logo);
        tag.textContent = `${md.name} · ${md.maker}`;
        el.append(halo, disc, bub, tag);
        node = { i, kind: "model", el, img: null, bub, x: p.x, y: p.y, cx: p.x, cy: p.y, s, ph: 0, f: 0, busy: 0, tm: 0, bt: 0, name: md.name, color: md.color, icon: md.logo };
      } else {
        const bot = this.o.bots[b++ % this.o.bots.length];
        el.className = "lx-nb";
        const color = `var(--fur, #8ab9ea)`;
        halo.style.background = color;
        el.style.setProperty("--fur", furHex(bot.id));
        const img = document.createElement("img");
        const pic = this.o.picture(bot.id, "idle", s);
        img.src = pic.src; img.srcset = pic.srcset; img.sizes = `${Math.round(s)}px`; img.alt = ""; img.decoding = "async"; img.draggable = false;
        el.append(halo, img, bub, tag);
        node = { i, kind: "bot", el, img, bub, x: p.x, y: p.y, cx: p.x, cy: p.y, s, ph: 0, f: 0, busy: 0, tm: 0, bt: 0, name: bot.name, color: furHex(bot.id), icon: pic.src, bot };
      }
      node.ph = ((i * 2.399) % 6.28); node.f = 0.5 + ((i * 0.37) % 0.5);
      el.style.transform = `translate(${p.x - s / 2}px,${p.y - s / 2}px)`;
      el.addEventListener("pointerenter", () => this.light(node, true));
      el.addEventListener("pointerleave", () => this.light(node, false));
      el.addEventListener("click", () => this.poke(node));
      this.stage.append(el);
      return node;
    });
    this.nodes.forEach((n, i) => {
      if (n.kind !== "bot") return;
      const tag = n.el.querySelector(".lx-nm");
      if (tag) tag.textContent = texts.tag(n.name, texts.roles[(i - 1 + texts.roles.length) % texts.roles.length], this.nodes[lay.brain[i]].name);
    });
    this.links = lay.links.map((l) => {
      const p = document.createElementNS(NS, "path");
      p.setAttribute("class", "lx-lk");
      this.linkLayer.append(p);
      return { ...l, p };
    });
    this.draw();
  }

  start(): void {
    if (this.running || this.o.still) return;
    this.running = true;
    this.last = performance.now();
    const loop = (now: number) => { this.frame(now); this.raf = requestAnimationFrame(loop); };
    this.raf = requestAnimationFrame(loop);
    const every = (ms: number, fn: () => void) => this.timers.push(window.setInterval(fn, ms));
    every(850, () => { if (this.nodes.filter((n) => n.busy).length < (this.W < 620 ? 4 : 8)) this.chat(); });
    every(1300, () => this.think());
    every(9000, () => this.gem());
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.raf);
    for (const id of this.timers) window.clearInterval(id);
    this.timers = [];
  }

  destroy(): void {
    this.stop();
    this.stage.querySelectorAll(".lx-nb").forEach((e) => e.remove());
    this.linkLayer.remove();
    this.packetLayer.remove();
  }

  /** A first few lines for the feed, so it is never empty. */
  seed(): void {
    const texts = this.o.texts();
    this.nodes.filter((n) => n.kind === "bot" && n.i).slice(0, 3).forEach((n, k) => this.o.onFeed({ icon: n.icon, who: `${n.name} → ${this.nodes[0].name}`, text: clean(texts.talk[k][0]) }));
  }

  /** A mission for the whole team: the lead announces it, it travels link by link, a few companions take it. */
  cascade(text: string): void {
    const texts = this.o.texts();
    const hub = this.nodes[0];
    if (!hub || !this.lay) return;
    this.mood(hub, "talk", 2400);
    this.say(hub, texts.mission(text.length > 26 ? `${text.slice(0, 25)}…` : text), 2600, true);
    const lv = levels(this.lay.adj);
    let takers = 0;
    lv.forEach((d, j) => {
      if (!j || d === Infinity) return;
      const parent = this.lay!.adj[j].find((p) => lv[p] === d - 1) ?? 0;
      this.later(() => this.send(this.nodes[parent], this.nodes[j], "#e0a400", () => {
        const m = this.nodes[j];
        this.mood(m, "joy", 1800);
        if (takers < 3 && Math.random() < 0.5) this.say(m, texts.takers[takers++], 1600);
      }, 0.7), this.o.still ? 0 : 300 + d * 520);
    });
    this.o.onFeed({ icon: hub.icon, who: "", text: texts.shares(hub.name, text.slice(0, 42)) });
  }

  private later(fn: () => void, ms: number): void {
    if (ms <= 0) { fn(); return; }
    const id = window.setTimeout(() => { this.timers = this.timers.filter((t) => t !== id); fn(); }, ms);
    this.timers.push(id);
  }

  private light(n: Node, on: boolean): void {
    n.el.classList.toggle("is-top", on);
    for (const l of this.links) if (l.a === n.i || l.b === n.i) l.p.style.strokeOpacity = on ? "0.45" : "";
  }

  private mood(n: Node, m: string, ms?: number): void {
    if (!n.img || !n.bot || this.o.still) return;
    const pic = this.o.picture(n.bot.id, m, n.s);
    n.img.src = pic.src; n.img.srcset = pic.srcset;
    window.clearTimeout(n.tm);
    if (ms) n.tm = window.setTimeout(() => { if (!n.img || !n.bot) return; const p = this.o.picture(n.bot.id, "idle", n.s); n.img.src = p.src; n.img.srcset = p.srcset; }, ms);
  }

  private say(n: Node, text: string, ms = 1900, gold = false): void {
    const b = n.bub;
    b.textContent = text;
    b.classList.toggle("is-gold", gold);
    b.style.marginLeft = "0px";
    const h = b.offsetWidth / 2;
    let dx = 0;
    if (n.cx - h < 6) dx = 6 - (n.cx - h);
    else if (n.cx + h > this.W - 6) dx = this.W - 6 - (n.cx + h);
    b.style.marginLeft = `${dx}px`;
    b.style.setProperty("--tx", `${dx}px`);
    b.classList.add("is-on");
    n.el.classList.add("is-top");
    window.clearTimeout(n.bt);
    n.bt = window.setTimeout(() => { b.classList.remove("is-on"); n.el.classList.remove("is-top"); }, ms);
  }

  private linkOf(i: number, j: number): Link | undefined {
    return this.links.find((l) => (l.a === i && l.b === j) || (l.a === j && l.b === i));
  }

  private send(a: Node, b: Node, color: string, cb?: () => void, dur = 1.1): void {
    const link = this.linkOf(a.i, b.i);
    if (this.o.still) {
      if (link) { link.p.classList.add("is-on"); window.setTimeout(() => link.p.classList.remove("is-on"), 900); }
      cb?.();
      return;
    }
    const c = document.createElementNS(NS, "circle");
    c.setAttribute("r", this.W < 620 ? "4" : "5");
    c.setAttribute("fill", color);
    c.style.filter = `drop-shadow(0 0 6px ${color})`;
    this.packetLayer.append(c);
    if (link) { link.p.classList.add("is-on"); link.p.style.stroke = color; }
    this.packets.push({ a, b, c, link, t: 0, d: dur, cb });
    if (!this.running) this.frame(performance.now());
  }

  private point(p: Packet, u: number): { x: number; y: number } {
    const fwd = p.link ? p.link.a === p.a.i : true;
    const A = fwd ? p.a : p.b, B = fwd ? p.b : p.a;
    return curvePoint({ x: A.cx, y: A.cy }, { x: B.cx, y: B.cy }, p.link?.bend ?? 0, fwd ? u : 1 - u);
  }

  private draw(): void {
    for (const l of this.links) {
      const A = this.nodes[l.a], B = this.nodes[l.b];
      const q = curvePoint({ x: A.cx, y: A.cy }, { x: B.cx, y: B.cy }, l.bend, 0);
      l.p.setAttribute("d", `M${A.cx.toFixed(1)} ${A.cy.toFixed(1)}Q${q.qx.toFixed(1)} ${q.qy.toFixed(1)} ${B.cx.toFixed(1)} ${B.cy.toFixed(1)}`);
    }
  }

  private frame(now: number): void {
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    this.clock += dt;
    for (const n of this.nodes) {
      n.cx = n.x + Math.sin(this.clock * n.f + n.ph) * 3.5;
      n.cy = n.y + Math.cos(this.clock * n.f * 1.3 + n.ph) * 4.5;
      n.el.style.transform = `translate(${n.cx - n.s / 2}px,${n.cy - n.s / 2}px)`;
    }
    this.draw();
    for (let k = this.packets.length - 1; k >= 0; k--) {
      const p = this.packets[k];
      p.t += dt / p.d;
      const u = Math.min(1, p.t), e = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
      const at = this.point(p, e);
      p.c.setAttribute("cx", String(at.x));
      p.c.setAttribute("cy", String(at.y));
      if (u >= 1) {
        p.c.remove();
        this.packets.splice(k, 1);
        if (p.link && !this.packets.some((o) => o.link === p.link)) { p.link.p.classList.remove("is-on"); p.link.p.style.stroke = ""; }
        p.cb?.();
      }
    }
  }

  private poke(n: Node): void {
    if (n.busy > 1 || !this.lay) return;
    const texts = this.o.texts();
    n.busy = 2;
    this.mood(n, pick(GESTURES), 2200);
    this.say(n, n.kind === "model" ? texts.modelHi(n.name) : pick(texts.greet), 1800);
    this.lay.adj[n.i].forEach((j, k) => { const m = this.nodes[j]; this.later(() => this.send(n, m, n.color, () => { if (!m.busy) this.mood(m, "wave", 1800); }), k * 90); });
    this.o.onFeed({ icon: n.icon, who: "", text: texts.poked(n.name) });
    window.setTimeout(() => { n.busy = 0; }, 2300);
  }

  private chat(): void {
    const free = this.links.filter((l) => this.nodes[l.a].kind === "bot" && this.nodes[l.b].kind === "bot" && !this.nodes[l.a].busy && !this.nodes[l.b].busy);
    if (!free.length) return;
    const texts = this.o.texts();
    const l = pick(free);
    let [a, b] = [this.nodes[l.a], this.nodes[l.b]];
    if (Math.random() < 0.5) [a, b] = [b, a];
    const [q, r] = pick(texts.talk);
    a.busy = b.busy = 1;
    this.mood(a, "talk", 2000);
    this.say(a, q, 2000);
    this.later(() => this.send(a, b, a.color, () => {
      this.mood(b, pick(GESTURES), 2200);
      this.say(b, r, 2000);
      if (Math.random() < 0.35) this.later(() => this.mood(a, pick(GESTURES), 1600), 700);
      if (Math.random() < 0.45) this.o.onFeed({ icon: a.icon, who: `${a.name} → ${b.name}`, text: clean(q) });
      this.later(() => { a.busy = b.busy = 0; }, 2300);
    }), 350);
  }

  private think(): void {
    if (!this.lay) return;
    const texts = this.o.texts();
    const ms = this.nodes.filter((n) => n.kind === "model" && !n.busy);
    if (!ms.length) return;
    const m = pick(ms);
    const bs = this.lay.adj[m.i].map((j) => this.nodes[j]).filter((n) => n.kind === "bot" && !n.busy);
    if (!bs.length) return;
    const b = pick(bs);
    m.busy = b.busy = 1;
    const free = () => this.later(() => { m.busy = b.busy = 0; }, 1500);
    if (Math.random() < 0.5) {
      this.mood(b, "talk", 1500);
      this.say(b, texts.ask(m.name), 1500);
      this.later(() => this.send(b, m, b.color, () => {
        this.say(m, pick(texts.modelReply), 1400);
        this.later(() => this.send(m, b, m.color, () => { this.mood(b, pick(["joy", "wink", "peace"]), 1600); this.say(b, texts.thanks(m.name), 1400); free(); }), 700);
      }), 400);
    } else {
      this.say(m, pick([texts.idea(b.name), ...texts.modelSend]), 1400);
      this.send(m, b, m.color, () => {
        this.mood(b, "joy", 1500);
        this.say(b, pick(texts.got), 1400);
        if (Math.random() < 0.4) this.o.onFeed({ icon: b.icon, who: "", text: texts.thinkWith(b.name, m.name) });
        free();
      });
    }
  }

  private gem(): void {
    if (!this.lay) return;
    const texts = this.o.texts();
    const c = this.nodes.filter((n) => n.i && n.kind === "bot" && !n.busy);
    if (!c.length) return;
    const n = pick(c);
    n.busy = 1;
    const score = 86 + Math.floor(Math.random() * 13);
    n.el.classList.add("is-gem");
    this.mood(n, "joy", 3000);
    this.say(n, texts.gem(score), 2800, true);
    this.lay.adj[n.i].forEach((j, k) => this.later(() => this.send(n, this.nodes[j], "#f7c12c", () => { const m = this.nodes[j]; if (!m.busy) this.mood(m, k % 2 ? "love" : "laugh", 1800); }), 200 + k * 120));
    this.o.onFeed({ icon: n.icon, who: "", text: texts.found(n.name, score) });
    this.later(() => { n.el.classList.remove("is-gem"); n.busy = 0; }, 3200);
  }
}

/** A bubble's words without its emoji, for the feed. */
const clean = (s: string) => s.replace(/[^\p{L}\p{N}\s'’%+.,!?:«»-]/gu, "").trim();

const FURS: Record<string, string> = {
  violet: "#b46ddb", lilas: "#cb9be4", rose: "#f1829f", corail: "#f06f72", peche: "#f59d83", orange: "#f17322", jaune: "#f6cd58", soleil: "#f7c12c",
  menthe: "#85d6a5", emeraude: "#0f8b4f", turquoise: "#1cafa8", "bleu-ciel": "#8ab9ea", nuit: "#3b5a9c", cerise: "#e0485e", perle: "#d9d2ca", charbon: "#6e6e76",
};
const furHex = (id: string) => FURS[id.slice(id.indexOf("-") + 1)] ?? "#8ab9ea";
