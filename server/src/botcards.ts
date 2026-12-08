/**
 * « Tableau de bord tenu par les bots » (docs/TABLEAU-DE-BORD.md): cards a bot keeps on its owner's dashboard (Today and
 * the Command Center) with the `dashboard_card` tool (agent/tools-dashboard.ts): a title, a main figure or short text, an
 * optional line, trend and small chart, the bot that keeps it and when it last changed. A routine can call the tool on
 * a schedule, so « Ventes du jour » stays fresh without anyone asking.
 *
 * Rules: a bot only writes its own cards, in its own account (the owner of the bot); each card is found again by the
 * bot's key for it, so a second call updates instead of adding. Every field is checked and cut to its limit
 * (botcardtypes.ts BOT_CARD_LIMITS), control characters are dropped, numbers must be finite: anything else is refused
 * with a reason the bot can fix. The app draws the fields as text, never as HTML. The owner can remove any card.
 * Changes are pushed on the live channel ({ type: "dashboardCards" }), so an open page updates at once.
 */
import { emit } from "./bus.js";
import { q } from "./db.js";
import type { ServerEvent } from "./shared.js";
import { BOT_CARD_LIMITS as L, type BotCard, type BotCardTrend } from "./botcardtypes.js";
import { bots, newId, now, type BotRecord } from "./store.js";

q.run(`CREATE TABLE IF NOT EXISTS bot_cards (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE, key TEXT NOT NULL, data TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, UNIQUE (bot_id, key))`);
q.run("CREATE INDEX IF NOT EXISTS bot_cards_user ON bot_cards (user_id, updated_at)");

type Fail = { error: string };
export type CardInput = Pick<BotCard, "key" | "title" | "value" | "note" | "trend" | "chart">;

/** One line of plain text: control characters and runs of spaces become one space, cut to `max` characters. */
const line = (v: unknown, max: number): string => {
  const s = (typeof v === "number" && Number.isFinite(v) ? String(v) : typeof v === "string" ? v : "").replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, " ").replace(/\s+/g, " ").trim();
  return s.length > max ? s.slice(0, max - 1) + "…" : s;
};

/** A key from a title: lower case, no accents, letters and digits joined by "-". */
export function keyFrom(title: string): string {
  return title.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, L.key).replace(/-+$/, "");
}
const KEY = new RegExp(`^[a-z0-9][a-z0-9-]{0,${L.key - 1}}$`);
const TRENDS = new Set<unknown>(["up", "down", "flat"] satisfies BotCardTrend[]);

/** Checks what a bot sent for a card: exactly what the app may draw, or why not. */
export function checkCard(a: Record<string, unknown>): CardInput | Fail {
  const title = line(a.title, L.title);
  if (!title) return { error: "Give the card a short title (« Ventes du jour »)." };
  const value = line(a.value, L.value);
  if (!value) return { error: `Give the card its main value: a figure or a short text (${L.value} characters at most).` };
  const key = a.key === undefined || a.key === null || a.key === "" ? keyFrom(title) : String(a.key).trim().toLowerCase();
  if (!KEY.test(key)) return { error: `The key must be lower-case letters, digits and "-" (${L.key} characters at most), e.g. "ventes-du-jour".` };
  const out: CardInput = { key, title, value };
  const note = line(a.note, L.note);
  if (note) out.note = note;
  if (a.trend !== undefined && a.trend !== null && a.trend !== "") {
    const t = (typeof a.trend === "string" ? { dir: a.trend } : a.trend) as Record<string, unknown>;
    if (!TRENDS.has(t?.dir)) return { error: 'trend.dir must be "up", "down" or "flat".' };
    const label = line(t.label, L.trendLabel);
    out.trend = { dir: t.dir as BotCardTrend, ...(label ? { label } : {}) };
  }
  if (a.chart !== undefined && a.chart !== null) {
    const c = (Array.isArray(a.chart) ? { points: a.chart } : a.chart) as Record<string, unknown>;
    const raw = Array.isArray(c?.points) ? c.points : [];
    if (raw.length < 2 || raw.length > L.points) return { error: `chart.points needs 2 to ${L.points} numbers, oldest first.` };
    const points = raw.map((x) => (typeof x === "number" ? x : typeof x === "string" && x.trim() ? Number(x) : NaN));
    if (points.some((x) => !Number.isFinite(x) || Math.abs(x) > 1e15)) return { error: "chart.points must all be plain finite numbers." };
    out.chart = { kind: c.kind === "bar" ? "bar" : "line", points };
  }
  return out;
}

interface RowData { id: string; user_id: string; bot_id: string; key: string; data: string; created_at: number; updated_at: number }
function toCard(r: RowData, botName: string): BotCard {
  const d = JSON.parse(r.data) as CardInput;
  return { id: r.id, botId: r.bot_id, botName, key: r.key, title: d.title, value: d.value, ...(d.note ? { note: d.note } : {}), ...(d.trend ? { trend: d.trend } : {}), ...(d.chart ? { chart: d.chart } : {}), createdAt: r.created_at, updatedAt: r.updated_at };
}
const changed = (userId: string) => emit(userId, { type: "dashboardCards" } as unknown as ServerEvent);

export const botCards = {
  /** The account's cards, newest change first (its own bots only). */
  list(userId: string): BotCard[] {
    const names = new Map(bots.list(userId, true).map((b) => [b.id, b.name]));
    return q.all<RowData>("SELECT * FROM bot_cards WHERE user_id = ? ORDER BY updated_at DESC, id", userId).filter((r) => names.has(r.bot_id)).map((r) => toCard(r, names.get(r.bot_id)!));
  },
  /** One bot's own cards. */
  ofBot(bot: BotRecord): BotCard[] {
    return q.all<RowData>("SELECT * FROM bot_cards WHERE bot_id = ? AND user_id = ? ORDER BY updated_at DESC, id", bot.id, bot.userId).map((r) => toCard(r, bot.name));
  },
  /** Creates or updates the bot's card with this key. Throws with a message for the bot past the limits. */
  set(bot: BotRecord, input: CardInput): { card: BotCard; created: boolean } {
    const at = now();
    const existing = q.get<RowData>("SELECT * FROM bot_cards WHERE bot_id = ? AND key = ?", bot.id, input.key);
    const data = JSON.stringify({ title: input.title, value: input.value, note: input.note, trend: input.trend, chart: input.chart });
    if (existing) {
      if (existing.user_id !== bot.userId) throw new Error("That card belongs to another account.");
      q.run("UPDATE bot_cards SET data = ?, updated_at = ? WHERE id = ?", data, at, existing.id);
      changed(bot.userId);
      return { card: toCard({ ...existing, data, updated_at: at }, bot.name), created: false };
    }
    const mine = q.get<{ n: number }>("SELECT COUNT(*) AS n FROM bot_cards WHERE bot_id = ?", bot.id)!.n;
    if (mine >= L.perBot) throw new Error(`You already keep ${L.perBot} cards: update or remove one first (action "list" shows them).`);
    const all = q.get<{ n: number }>("SELECT COUNT(*) AS n FROM bot_cards WHERE user_id = ?", bot.userId)!.n;
    if (all >= L.perAccount) throw new Error(`The dashboard is full (${L.perAccount} cards): update one of yours, or ask the user to remove one.`);
    const row: RowData = { id: newId("card"), user_id: bot.userId, bot_id: bot.id, key: input.key, data, created_at: at, updated_at: at };
    q.run("INSERT INTO bot_cards (id, user_id, bot_id, key, data, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)", row.id, row.user_id, row.bot_id, row.key, row.data, row.created_at, row.updated_at);
    changed(bot.userId);
    return { card: toCard(row, bot.name), created: true };
  },
  /** The bot removes one of its own cards. */
  remove(bot: BotRecord, key: string): boolean {
    const ok = q.run("DELETE FROM bot_cards WHERE bot_id = ? AND user_id = ? AND key = ?", bot.id, bot.userId, key).changes > 0;
    if (ok) changed(bot.userId);
    return ok;
  },
  /** The owner removes any card of their dashboard. */
  removeById(userId: string, id: string): boolean {
    const ok = q.run("DELETE FROM bot_cards WHERE id = ? AND user_id = ?", id, userId).changes > 0;
    if (ok) changed(userId);
    return ok;
  },
};
