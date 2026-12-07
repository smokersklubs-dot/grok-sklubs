/**
 * « Constellation de l'équipe »: the pure part — the deterministic layout (the same team always lands in the same
 * place: no jump on reload), the links between bots that really work together, the filters shared with the sidebar
 * (Tous / T'attendent / Au travail / Au repos), the badge of each bot, keyboard moves between bots, and the rows of the
 * list alternative. No DOM, no randomness: web/scripts/constellation.test.mjs runs it in plain Node.
 */
import { fold } from "./command.ts";
import type { CommandLink } from "../types";

/** The live word of a bot on the constellation: the sidebar's three (lib/botactivity.ts activityOf). */
export type NodeState = "waiting" | "working" | "idle";
export type ConstellationFilter = "all" | NodeState;
export const CONSTELLATION_FILTERS: ConstellationFilter[] = ["all", "waiting", "working", "idle"];

export interface LayoutInput { id: string; group: string; primary: boolean }
export interface Placed { x: number; y: number; r: number }
export interface GroupPlace { id: string; x: number; y: number; r: number }
export interface Layout { nodes: Map<string, Placed>; groups: GroupPlace[] }

/** Radius of a bot and of the master bot (chief of staff), in world units. */
export const NODE_R = 17;
export const MASTER_R = 30;
const GAP = 13;

/** FNV-1a, 32 bits: a stable number per text. */
export function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}

/** A small seeded generator (mulberry32): the same seed gives the same numbers everywhere. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const GOLDEN = Math.PI * (3 - Math.sqrt(5));

/**
 * Where each bot sits. The master bot (the first `primary`) in the centre; each group (sidebar section, then « no
 * section », then « shared with you ») is a loose cluster on a ring around it; then a gentle force pass (repulsion,
 * pull to the cluster's centre, no overlap) settles them. Depends only on the bots' ids, groups and the group order —
 * never on live state or links — so nothing moves when someone starts working, and a reload lands in the same place.
 */
export function layoutConstellation(input: LayoutInput[], groupOrder: string[]): Layout {
  const items = [...input].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const master = items.find((n) => n.primary) ?? null;
  const rest = items.filter((n) => n !== master);
  const order = [...groupOrder.filter((g) => rest.some((n) => n.group === g)), ...[...new Set(rest.map((n) => n.group))].filter((g) => !groupOrder.includes(g)).sort()];
  const step = NODE_R * 2 + GAP;
  const members = new Map(order.map((g) => [g, rest.filter((n) => n.group === g).sort((a, b) => hash(a.id) - hash(b.id) || (a.id < b.id ? -1 : 1))]));
  const radiusOf = (n: number) => Math.max(step * 0.9, Math.sqrt(n) * step * 0.62);
  const masterR = master ? MASTER_R : 0;
  const groups: GroupPlace[] = [];
  if (order.length === 1) {
    const n = members.get(order[0])!.length;
    groups.push({ id: order[0], x: 0, y: 0, r: radiusOf(n) + masterR });
  } else if (order.length > 1) {
    const radii = order.map((g) => radiusOf(members.get(g)!.length));
    const ring = Math.max(masterR + Math.max(...radii) + step * 1.6, (radii.reduce((a, r) => a + 2 * r + step, 0) / (2 * Math.PI)) * 1.08);
    // Start where the team's hash says, so two teams do not look alike, but always the same for one team.
    const turn = (hash(order.join("|")) % 360) * (Math.PI / 180);
    const total = radii.reduce((a, r) => a + 2 * r + step, 0);
    let acc = 0;
    order.forEach((g, i) => {
      const share = (2 * radii[i] + step) / total;
      const a = turn + (acc + share / 2) * 2 * Math.PI;
      acc += share;
      groups.push({ id: g, x: ring * Math.cos(a), y: ring * Math.sin(a) * 0.82, r: radii[i] });
    });
  }
  // Seed positions: a sunflower around each cluster's centre (in a ring around the master when there is one cluster).
  interface P { id: string; x: number; y: number; vx: number; vy: number; r: number; g: GroupPlace | null; fixed: boolean }
  const pts: P[] = [];
  if (master) pts.push({ id: master.id, x: 0, y: 0, vx: 0, vy: 0, r: MASTER_R, g: null, fixed: true });
  for (const g of groups) {
    const list = members.get(g.id)!;
    const offset = order.length === 1 && master ? 1.6 : 0;
    list.forEach((n, i) => {
      const k = i + offset + 0.5;
      const rr = Math.sqrt(k) * step * 0.58;
      const a = k * GOLDEN + (hash(g.id) % 628) / 100;
      pts.push({ id: n.id, x: g.x + rr * Math.cos(a), y: g.y + rr * Math.sin(a), vx: 0, vy: 0, r: NODE_R, g, fixed: false });
    });
  }
  // The force pass: a fixed number of steps with a cooling factor (deterministic, no wall clock).
  const n = pts.length;
  const steps = n > 220 ? 90 : n > 120 ? 140 : 200;
  for (let s = 0; s < steps; s++) {
    const cool = 1 - s / steps;
    for (let i = 0; i < n; i++) {
      const a = pts[i];
      for (let j = i + 1; j < n; j++) {
        const b = pts[j];
        const dx = b.x - a.x, dy = b.y - a.y;
        const d2 = dx * dx + dy * dy;
        const same = a.g && a.g === b.g;
        const reach = (a.r + b.r + GAP) * (same ? 1.25 : 2.1);
        if (d2 > reach * reach) continue;
        const d = Math.sqrt(d2) || 0.01;
        const min = a.r + b.r + GAP;
        const push = (d < min ? (min - d) * 0.5 : (reach - d) * 0.025) / d;
        const fx = dx * push, fy = dy * push;
        if (!a.fixed) { a.vx -= fx; a.vy -= fy; }
        if (!b.fixed) { b.vx += fx; b.vy += fy; }
      }
    }
    for (const p of pts) {
      if (p.fixed) { p.vx = p.vy = 0; continue; }
      if (p.g) { p.vx += (p.g.x - p.x) * 0.012; p.vy += (p.g.y - p.y) * 0.012; }
      p.x += p.vx * cool; p.y += p.vy * cool;
      p.vx *= 0.55; p.vy *= 0.55;
    }
  }
  const round = (v: number) => Math.round(v * 10) / 10;
  const nodes = new Map<string, Placed>(pts.map((p) => [p.id, { x: round(p.x), y: round(p.y), r: p.r }]));
  // Each cluster's halo: around where its bots ended up.
  const settled = groups.map((g) => {
    const mine = pts.filter((p) => p.g === g);
    if (!mine.length) return g;
    const cx = mine.reduce((a, p) => a + p.x, 0) / mine.length;
    const cy = mine.reduce((a, p) => a + p.y, 0) / mine.length;
    const r = Math.max(...mine.map((p) => Math.hypot(p.x - cx, p.y - cy) + p.r)) + GAP;
    return { id: g.id, x: round(cx), y: round(cy), r: round(r) };
  });
  return { nodes, groups: settled };
}

/** One line between two bots, whatever passed over it (messages, a hand-off, a shared group chat). */
export interface Edge { id: string; a: string; b: string; kinds: CommandLink["kind"][]; count: number; lastAt: number; roomIds: string[] }

/** Merges the command view's links into one edge per pair of bots shown (both ends must be on the map). */
export function edgesOf(links: Pick<CommandLink, "kind" | "from" | "to" | "count" | "lastAt" | "roomId">[], shown: Set<string>): Edge[] {
  const by = new Map<string, Edge>();
  for (const l of links) {
    if (l.from === l.to || !shown.has(l.from) || !shown.has(l.to)) continue;
    const [a, b] = l.from < l.to ? [l.from, l.to] : [l.to, l.from];
    const id = `${a}|${b}`;
    const e = by.get(id) ?? { id, a, b, kinds: [], count: 0, lastAt: 0, roomIds: [] };
    if (!e.kinds.includes(l.kind)) e.kinds.push(l.kind);
    if (l.roomId && !e.roomIds.includes(l.roomId)) e.roomIds.push(l.roomId);
    e.count += l.count;
    e.lastAt = Math.max(e.lastAt, l.lastAt);
    by.set(id, e);
  }
  return [...by.values()].sort((x, y) => (x.id < y.id ? -1 : 1));
}

/**
 * Links whose last exchange is newer than at the previous load (a hand-off or a message seen on reload): a dot travels
 * on them. Nothing on the first load (`before` empty), and a link new since then counts as fresh.
 */
export function freshOf<T extends { id: string; lastAt: number }>(before: Map<string, number>, items: T[]): T[] {
  if (!before.size) return [];
  return items.filter((e) => e.lastAt > (before.get(e.id) ?? 0));
}

/** The edges a live message runs on: from → to directly, else, in a group chat, from the poster to its teammates there. */
export function routeOf(edges: Edge[], from: string, to: string, roomId: string | null): { edge: Edge; forward: boolean }[] {
  const direct = edges.find((e) => (e.a === from && e.b === to) || (e.a === to && e.b === from));
  if (direct) return [{ edge: direct, forward: direct.a === from }];
  if (!roomId) return [];
  return edges.filter((e) => e.roomIds.includes(roomId) && (e.a === from || e.b === from)).map((edge) => ({ edge, forward: edge.a === from }));
}

export interface Filterable { name: string; label: string; state: NodeState }
export function matchesFilter(n: Filterable, filter: ConstellationFilter, query: string): boolean {
  const q = fold(query.trim());
  return (filter === "all" || n.state === filter) && (!q || fold(n.name).includes(q) || fold(n.label).includes(q));
}

export function filterCounts(nodes: Pick<Filterable, "state">[]): Record<ConstellationFilter, number> {
  const out: Record<ConstellationFilter, number> = { all: nodes.length, waiting: 0, working: 0, idle: 0 };
  for (const n of nodes) out[n.state]++;
  return out;
}

/**
 * The badge of a bot: its role read from its label (words in the 7 languages), the master bot's star, else a sparkle.
 * Icon names of components/Icon.tsx (our own line icons).
 */
export type BadgeIcon = "star" | "search" | "chart" | "edit" | "chat" | "image" | "film" | "mail" | "calendar" | "terminal" | "shield" | "globe" | "target" | "book" | "wrench" | "users" | "bulb" | "phone" | "music" | "sparkle";
const BADGE_WORDS: [BadgeIcon, string[]][] = [
  ["terminal", ["dev", "code", "codeur", "program", "engineer", "ingenieur", "tech", "logiciel", "software", "entwickl", "sviluppat", "desarroll", "desenvolv", "开发", "程序"]],
  ["shield", ["jurid", "legal", "droit", "avocat", "lawyer", "secur", "securite", "complian", "conform", "recht", "giurid", "法", "安全"]],
  ["search", ["seo", "recherche", "research", "veille", "analyste", "investig", "forsch", "ricerca", "busqueda", "pesquis", "调研", "搜索"]],
  ["chart", ["financ", "compta", "account", "bookkeep", "data", "donnee", "analytics", "vente", "sales", "ventas", "vendite", "vendas", "budget", "chiffre", "buchhalt", "contab", "财务", "数据", "销售"]],
  ["edit", ["redact", "writer", "ecri", "write", "copy", "contenu", "content", "blog", "article", "texte", "autor", "scritt", "escrit", "redator", "写作", "文案"]],
  ["chat", ["support", "client", "customer", "service", "sav", "kunde", "cliente", "atendim", "客服"]],
  ["image", ["design", "graph", "visuel", "visual", "illustr", "photo", "brand", "marque", "设计"]],
  ["film", ["video", "film", "montage", "motion", "视频"]],
  ["music", ["music", "musique", "son", "audio", "podcast", "音乐"]],
  ["mail", ["mail", "newsletter", "courrier", "inbox", "邮件"]],
  ["calendar", ["agenda", "planning", "calend", "assistant", "assistante", "perso", "secret", "termin", "日程", "助理"]],
  ["globe", ["social", "reseau", "communaut", "community", "traduc", "transl", "international", "langu", "社交", "翻译"]],
  ["target", ["market", "growth", "croissance", "acquisi", "ads", "pub", "campagn", "campaign", "lead", "wachstum", "crescita", "crecim", "crescim", "营销", "增长"]],
  ["book", ["formation", "teach", "prof", "cours", "tutor", "doc", "wiki", "coach", "lern", "insegn", "ensen", "ensin", "教"]],
  ["wrench", ["ops", "operation", "maint", "logist", "admin", "infra", "betrieb", "operaz", "operac", "运维", "运营"]],
  ["users", ["rh", "hr", "recrut", "recruit", "talent", "people", "personal", "equipe", "team", "招聘", "人事"]],
  ["bulb", ["strateg", "idee", "idea", "innov", "conseil", "advis", "consult", "product", "produit", "策略", "产品"]],
  ["phone", ["appel", "call", "telephon", "phone", "standard", "电话"]],
];
export function badgeOf(label: string, primary: boolean): BadgeIcon {
  if (primary) return "star";
  const words = fold(label).split(/[^a-z0-9一-鿿]+/).filter(Boolean);
  const text = fold(label);
  for (const [icon, keys] of BADGE_WORDS) {
    for (const k of keys) {
      if (/[一-鿿]/.test(k) ? text.includes(k) : words.some((w) => w.startsWith(k))) return icon;
    }
  }
  return "sparkle";
}

export type Direction = "left" | "right" | "up" | "down";
/**
 * Keyboard moves: the nearest bot in the arrow's direction (a cone of ±60°, the angle weighs as much as the distance);
 * none there: stays. `from` null: the master bot, else the bot nearest the centre.
 */
export function neighbour(points: { id: string; x: number; y: number }[], from: string | null, dir: Direction): string | null {
  if (!points.length) return null;
  const start = from ? points.find((p) => p.id === from) : null;
  if (!start) return [...points].sort((a, b) => Math.hypot(a.x, a.y) - Math.hypot(b.x, b.y) || (a.id < b.id ? -1 : 1))[0].id;
  const [ux, uy] = dir === "left" ? [-1, 0] : dir === "right" ? [1, 0] : dir === "up" ? [0, -1] : [0, 1];
  let best: string | null = null;
  let score = Number.POSITIVE_INFINITY;
  for (const p of points) {
    if (p.id === start.id) continue;
    const dx = p.x - start.x, dy = p.y - start.y;
    const d = Math.hypot(dx, dy);
    if (!d) continue;
    const cos = (dx * ux + dy * uy) / d;
    if (cos < 0.5) continue;
    const s = d * (1 + 2 * (1 - cos));
    if (s < score || (s === score && best !== null && p.id < best)) { score = s; best = p.id; }
  }
  return best ?? start.id;
}

/** The list alternative (« Voir en liste »): the same bots and facts, grouped like the map, who needs you first. */
export interface ListRow { id: string; name: string; label: string; state: NodeState; speaking: boolean; task: string; group: string; primary: boolean }
const RANK: Record<NodeState, number> = { waiting: 0, working: 1, idle: 2 };
export function listRows<R extends ListRow>(rows: R[], groupOrder: string[], filter: ConstellationFilter, query: string): { group: string; rows: R[] }[] {
  const shown = rows.filter((r) => matchesFilter(r, filter, query));
  const order = [...groupOrder, ...[...new Set(shown.map((r) => r.group))].filter((g) => !groupOrder.includes(g)).sort()];
  return order
    .map((g) => ({ group: g, rows: shown.filter((r) => r.group === g).sort((a, b) => Number(b.primary) - Number(a.primary) || RANK[a.state] - RANK[b.state] || a.name.localeCompare(b.name)) }))
    .filter((g) => g.rows.length > 0);
}
