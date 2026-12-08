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
export interface Layout { nodes: Map<string, Placed>; groups: GroupPlace[]; mesh: [string, string][] }

/** Radius of a bot and of the master bot (chief of staff), in world units. */
export const NODE_R = 17;
export const MASTER_R = 30;
/** Space kept between two bots, the spiral step, and how much wider than tall the web is (world units). */
const APART = 52;
const SPREAD = 58;
const WIDE = 1.35;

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
 * Where each bot sits: the master bot (the first `primary`) in the centre, every other bot on its own, well apart
 * from the others, spread over a wide oval around it (a sunflower spiral, nudged a little per bot so it does not look
 * like a grid, then a short pass that keeps everyone at a distance). No clusters: a team is a web, not a heap; a
 * section's bots just face the same direction, so the lines between teammates stay short.
 * `mesh` links every bot to the master or to a nearer teammate (a tree, plus a second link for some bots), so the whole
 * team reads as one connected network. Depends only on the bots' ids and sections — never on live state or links — so
 * nothing moves when someone starts working, and a reload lands in the same place. `groups` stays empty (kept for the
 * list view's API).
 */
export function layoutConstellation(input: LayoutInput[], groupOrder: string[] = []): Layout {
  const items = [...input].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const master = items.find((n) => n.primary) ?? null;
  const rest = items.filter((n) => n !== master);
  // Teammates who work together face the same direction from the master (a wedge of the oval, evenly filled — never a
  // heap), so the lines between them stay short.
  const order = [...groupOrder.filter((g) => rest.some((n) => n.group === g)), ...[...new Set(rest.map((n) => n.group))].filter((g) => !groupOrder.includes(g)).sort()];
  const rank = new Map(order.map((g, i) => [g, i]));
  rest.sort((a, b) => (rank.get(a.group) ?? 0) - (rank.get(b.group) ?? 0) || hash(a.id) - hash(b.id) || (a.id < b.id ? -1 : 1));
  interface P { id: string; x: number; y: number; r: number; fixed: boolean }
  const pts: P[] = [];
  if (master) pts.push({ id: master.id, x: 0, y: 0, r: MASTER_R, fixed: true });
  // Slots on a sunflower spiral (neighbours about 1.8 × SPREAD apart, ≈ 5 bot widths), each nudged a little so it
  // does not look like a grid; the oval is wider than tall. Bots take the slots in angle order.
  const offset = master ? 1.4 : 0.5;
  const turn = (hash(rest.map((n) => n.id).join("|")) % 628) / 100;
  const slots = rest.map((_, i) => {
    const rnd = seeded(hash(`slot${i}`) ^ rest.length);
    const k = i + offset;
    const rr = Math.sqrt(k) * SPREAD * (1 + (rnd() - 0.5) * 0.3);
    const a = k * GOLDEN + (rnd() - 0.5) * 0.5;
    return { x: rr * Math.cos(a) * WIDE, y: rr * Math.sin(a), at: (((Math.atan2(Math.sin(a), Math.cos(a)) - turn) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI), i };
  }).sort((u, v) => u.at - v.at || u.i - v.i);
  rest.forEach((n, i) => pts.push({ id: n.id, x: slots[i].x, y: slots[i].y, r: NODE_R, fixed: false }));
  // Keep everyone at a distance (deterministic: fixed steps, no wall clock).
  const min = (a: P, b: P) => a.r + b.r + APART;
  for (let s = 0; s < 40; s++) {
    let moved = false;
    for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) {
      const a = pts[i], b = pts[j];
      const dx = b.x - a.x, dy = b.y - a.y;
      const m = min(a, b);
      const d2 = dx * dx + dy * dy;
      if (d2 >= m * m) continue;
      const d = Math.sqrt(d2) || 0.01;
      const push = ((m - d) / d) * (a.fixed || b.fixed ? 1 : 0.5);
      if (!a.fixed) { a.x -= dx * push; a.y -= dy * push; }
      if (!b.fixed) { b.x += dx * push; b.y += dy * push; }
      moved = true;
    }
    if (!moved) break;
  }
  const round = (v: number) => Math.round(v * 10) / 10;
  const nodes = new Map<string, Placed>(pts.map((p) => [p.id, { x: round(p.x), y: round(p.y), r: p.r }]));
  // The web: from the centre outwards, each bot holds on to the nearest bot already placed nearer the centre (the
  // master for the first ring); one in three also holds on to the second nearest, so it reads as a network.
  const byDist = [...pts].sort((a, b) => Math.hypot(a.x, a.y) - Math.hypot(b.x, b.y) || (a.id < b.id ? -1 : 1));
  const mesh: [string, string][] = [];
  const seen = new Set<string>();
  const add = (a: string, b: string) => { const key = a < b ? `${a}|${b}` : `${b}|${a}`; if (!seen.has(key)) { seen.add(key); mesh.push(a < b ? [a, b] : [b, a]); } };
  byDist.forEach((p, i) => {
    if (i === 0) return;
    const near = byDist.slice(0, i).map((q) => ({ q, d: Math.hypot(q.x - p.x, q.y - p.y) })).sort((u, v) => u.d - v.d || (u.q.id < v.q.id ? -1 : 1));
    const firstRing = master && Math.hypot(p.x, p.y) < SPREAD * 2.2;
    add(firstRing ? master!.id : near[0].q.id, p.id);
    if (near.length > 1 && hash(p.id + "|web") % 3 === 0) add((firstRing ? near[0] : near[1]).q.id, p.id);
  });
  mesh.sort((x, y) => (x[0] + x[1] < y[0] + y[1] ? -1 : 1));
  return { nodes, groups: [], mesh };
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
