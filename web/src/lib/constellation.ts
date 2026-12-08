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
/**
 * `tree`: the team's structure, one `[parent, child]` line per bot but the master (see treeOf). `ties`: the short side
 * lines between neighbours that make the whole team one web (see tiesOf), `[a, b]` with a < b.
 */
export interface Layout { nodes: Map<string, Placed>; groups: GroupPlace[]; tree: [string, string][]; ties: [string, string][] }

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
 * `tree` ties every bot to exactly one bot nearer the centre (treeOf), so the whole team reads as one built structure
 * around the master, with no line crossing another. Depends only on the bots' ids and sections — never on live state or links — so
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
  for (const p of pts) { p.x = round(p.x); p.y = round(p.y); }
  const nodes = new Map<string, Placed>(pts.map((p) => [p.id, { x: p.x, y: p.y, r: p.r }]));
  const tree = treeOf(pts, master?.id ?? null);
  return { nodes, groups: [], tree, ties: tiesOf(pts, tree) };
}

/** A side line is never longer than this many times the space between neighbours there, nor than TIE_CAP × the usual one. */
export const TIE_MAX = 1.6;
export const TIE_CAP = 3;
/** The usual space between neighbours: the median distance from each bot to its nearest one. */
export function spacingOf(pts: XY[]): number {
  if (pts.length < 2) return 0;
  const near = pts.map((p) => Math.min(...pts.filter((q) => q !== p).map((q) => Math.hypot(q.x - p.x, q.y - p.y)))).sort((a, b) => a - b);
  return near[Math.floor(near.length / 2)];
}

/**
 * How long a side line between two bots may be: TIE_MAX × the space between neighbours where they stand (the usual
 * spacing, or a bot's own — the mean distance to its two nearest — where the spiral thins out at its edge), and never
 * more than TIE_CAP × the usual spacing.
 */
export function tieLimit(pts: { id: string; x: number; y: number }[]): (p: { id: string }, q: { id: string }) => number {
  const spacing = spacingOf(pts);
  const own = new Map(pts.map((p) => {
    const d = pts.filter((q) => q !== p).map((q) => Math.hypot(q.x - p.x, q.y - p.y)).sort((a, b) => a - b);
    return [p.id, ((d[0] ?? 0) + (d[1] ?? d[0] ?? 0)) / 2];
  }));
  return (p, q) => Math.min(TIE_CAP * spacing, TIE_MAX * Math.max(spacing, own.get(p.id) ?? 0, own.get(q.id) ?? 0));
}

/**
 * The web around the tree: short side lines between neighbours (left and right on the same ring or branch), so every
 * bot is tied to the ones beside it, not only to the one it hangs from. Built, not random: only pairs that are true
 * neighbours (no third bot closer to both — a relative neighbourhood graph), no longer than tieLimit, never across
 * another line nor through a bot; the shortest first. Then a bot left with a single line gets its shortest clean side
 * line within the same limit. Planar: no two lines of the whole web cross.
 */
function tiesOf(pts: { id: string; x: number; y: number; r: number }[], tree: [string, string][]): [string, string][] {
  if (pts.length < 3) return [];
  const by = new Map(pts.map((p) => [p.id, p]));
  const limit = tieLimit(pts);
  const key = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  const have = new Set(tree.map(([a, b]) => key(a, b)));
  const lines: [typeof pts[number], typeof pts[number]][] = tree.map(([a, b]) => [by.get(a)!, by.get(b)!]);
  const degree = new Map<string, number>();
  for (const [a, b] of tree) { degree.set(a, (degree.get(a) ?? 0) + 1); degree.set(b, (degree.get(b) ?? 0) + 1); }
  const pairs: { p: typeof pts[number]; q: typeof pts[number]; d: number }[] = [];
  for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) {
    const d = Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y);
    if (d <= limit(pts[i], pts[j]) && !have.has(key(pts[i].id, pts[j].id))) pairs.push({ p: pts[i], q: pts[j], d });
  }
  pairs.sort((u, v) => u.d - v.d || (key(u.p.id, u.q.id) < key(v.p.id, v.q.id) ? -1 : 1));
  const clean = (p: typeof pts[number], q: typeof pts[number]) =>
    !lines.some(([u, v]) => u !== p && u !== q && v !== p && v !== q && crosses(p, q, u, v)) &&
    !pts.some((o) => o !== p && o !== q && segmentDistance(o, p, q) < o.r + 10);
  const out: [string, string][] = [];
  const take = (p: typeof pts[number], q: typeof pts[number]) => {
    lines.push([p, q]);
    out.push(p.id < q.id ? [p.id, q.id] : [q.id, p.id]);
    have.add(key(p.id, q.id));
    degree.set(p.id, (degree.get(p.id) ?? 0) + 1); degree.set(q.id, (degree.get(q.id) ?? 0) + 1);
  };
  for (const { p, q, d } of pairs) {
    const lune = pts.some((o) => o !== p && o !== q && Math.max(Math.hypot(o.x - p.x, o.y - p.y), Math.hypot(o.x - q.x, o.y - q.y)) < d);
    if (!lune && clean(p, q)) take(p, q);
  }
  for (const { p, q } of pairs) {
    if (have.has(key(p.id, q.id))) continue;
    if (((degree.get(p.id) ?? 0) < 2 || (degree.get(q.id) ?? 0) < 2) && clean(p, q)) take(p, q);
  }
  return out.sort((x, y) => (x[0] + x[1] < y[0] + y[1] ? -1 : 1));
}

/** Within this distance of the master, a bot holds on to the master itself (the first ring). */
const FIRST_RING = SPREAD * 2.2;
/** How many of the nearest bots already placed are weighed as a parent. */
const CANDIDATES = 14;

/**
 * The team's structure, drawn as one clean line per bot: a tree rooted at the master. From the centre outwards, each bot
 * holds on to exactly one bot already placed nearer the centre — the master for the first ring, else the nearest one in
 * its own direction (a bot behind it on the way to the centre), never across a line already drawn nor through another
 * bot when there is a choice. `[parent, child]` pairs, sorted by child.
 */
function treeOf(pts: { id: string; x: number; y: number; r: number }[], masterId: string | null): [string, string][] {
  if (pts.length < 2) return [];
  const byDist = [...pts].sort((a, b) => Math.hypot(a.x, a.y) - Math.hypot(b.x, b.y) || (a.id < b.id ? -1 : 1));
  const root = masterId ? byDist.find((p) => p.id === masterId)! : byDist[0];
  const placed = [root];
  const segs: [typeof root, typeof root][] = [];
  for (const p of byDist) {
    if (p === root) continue;
    const dp = Math.hypot(p.x, p.y) || 1;
    let best = root, score = Number.POSITIVE_INFINITY;
    const near = masterId && dp < FIRST_RING ? [root] : [...placed].sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y) || (a.id < b.id ? -1 : 1)).slice(0, CANDIDATES);
    for (const q of near) {
      const dx = p.x - q.x, dy = p.y - q.y;
      const d = Math.hypot(dx, dy) || 1;
      // 1 when q lies straight towards the centre from p, 0 sideways, −1 behind.
      const inward = (dx * p.x + dy * p.y) / (d * dp);
      let s = d * (1 + 1.6 * (1 - inward));
      const crossing = segs.filter(([u, v]) => u !== q && v !== q && crosses(q, p, u, v)).length;
      if (crossing) s *= 1 + 4 * crossing;
      if (pts.some((o) => o !== p && o !== q && segmentDistance(o, q, p) < o.r + 10)) s *= 2.2;
      if (s < score - 1e-9 || (Math.abs(s - score) <= 1e-9 && q.id < best.id)) { score = s; best = q; }
    }
    segs.push([best, p]);
    placed.push(p);
  }
  return segs.map(([a, b]) => [a.id, b.id] as [string, string]).sort((x, y) => (x[1] < y[1] ? -1 : 1));
}

type XY = { x: number; y: number };
/** Two segments cross (touching at a shared end does not count). */
export function crosses(a: XY, b: XY, c: XY, d: XY): boolean {
  const o = (p: XY, q: XY, r: XY) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  const d1 = o(c, d, a), d2 = o(c, d, b), d3 = o(a, b, c), d4 = o(a, b, d);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}
function segmentDistance(p: XY, a: XY, b: XY): number {
  const dx = b.x - a.x, dy = b.y - a.y;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** How many pairs of tree lines cross (the tests keep it at zero or close). */
export function treeCrossings(tree: [string, string][], nodes: Map<string, XY>): number {
  let n = 0;
  for (let i = 0; i < tree.length; i++) for (let j = i + 1; j < tree.length; j++) {
    const [a, b] = tree[i], [c, d] = tree[j];
    if (a === c || a === d || b === c || b === d) continue;
    if (crosses(nodes.get(a)!, nodes.get(b)!, nodes.get(c)!, nodes.get(d)!)) n++;
  }
  return n;
}

/**
 * The way from bot `a` to bot `b` along the tree (both ends included): up from `a` to the bot they both hang from, then
 * down to `b`. Empty when one of them is not on the tree.
 */
export function treePath(tree: [string, string][], a: string, b: string): string[] {
  const up = new Map<string, string>(tree.map(([p, c]) => [c, p]));
  const known = (id: string) => up.has(id) || tree.some(([p]) => p === id);
  if (!known(a) || !known(b)) return a === b && known(a) ? [a] : [];
  const chain = (id: string) => { const out = [id]; let cur = id; const seen = new Set([id]); while (up.has(cur)) { cur = up.get(cur)!; if (seen.has(cur)) break; seen.add(cur); out.push(cur); } return out; };
  const ua = chain(a), ub = chain(b);
  const inB = new Map(ub.map((id, i) => [id, i]));
  const i = ua.findIndex((id) => inB.has(id));
  if (i < 0) return [];
  return [...ua.slice(0, i + 1), ...ub.slice(0, inB.get(ua[i])!).reverse()];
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
