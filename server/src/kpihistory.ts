/**
 * Daily history of the indicator values shown on the destination pages (Pixel Close mockups: the small curves and the
 * « +1 » trend beside each indicator). One value per account, page, indicator and day: the page reports what it shows,
 * the server keeps the latest value of the day, and the page reads the last days back to draw its curves.
 *
 *   POST /api/kpi-history  { page, day: "YYYY-MM-DD" (the viewer's local day), values: { key: number } }  → { ok }
 *   GET  /api/kpi-history?page=missions&days=7&day=YYYY-MM-DD  → { days: string[], series: { key: (number|null)[] } }
 *
 * Only the account's own numbers (counts it already sees), never content. Kept 120 days. A day the account did not open
 * the page has no value (null): the curve shows a gap rather than an invented number. The table is created on first
 * use (no migration step), like the creations trajectory table in agent/creations.ts.
 */
import type { Context, Hono } from "hono";
import { q } from "./db.js";
import type { UserRecord } from "./store.js";

type Env = { Variables: { user: UserRecord } };
export const KPI_PAGES = ["home", "apps", "missions", "agents", "creations", "decisions", "social", "workflows", "agenda"] as const;
const KEY = /^[a-z][a-zA-Z0-9]{0,31}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MAX_KEYS = 8, MAX_DAYS = 31, KEEP_DAYS = 120, DAY_MS = 86_400_000;

let ready = false;
function ensure(): void {
  if (ready) return;
  q.run(`CREATE TABLE IF NOT EXISTS kpi_history (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, page TEXT NOT NULL, key TEXT NOT NULL,
    day TEXT NOT NULL, value REAL NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY (user_id, page, key, day))`);
  ready = true;
}

const utcDay = (t: number) => new Date(t).toISOString().slice(0, 10);
/** The viewer's day, accepted only within one day of the server's (time zones), else the server's own. */
export function acceptDay(day: unknown, now = Date.now()): string {
  if (typeof day !== "string" || !DAY.test(day)) return utcDay(now);
  const t = Date.parse(day + "T12:00:00Z");
  return Number.isFinite(t) && Math.abs(t - now) <= 1.6 * DAY_MS ? day : utcDay(now);
}
const isPage = (p: unknown): p is (typeof KPI_PAGES)[number] => typeof p === "string" && (KPI_PAGES as readonly string[]).includes(p);

export function recordKpis(userId: string, page: string, day: string, values: Record<string, number>, now = Date.now()): number {
  ensure();
  let n = 0;
  for (const [key, value] of Object.entries(values).slice(0, MAX_KEYS)) {
    if (!KEY.test(key) || typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 1e9) continue;
    q.run(`INSERT INTO kpi_history (user_id, page, key, day, value, updated_at) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT (user_id, page, key, day) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`, userId, page, key, day, value, now);
    n++;
  }
  q.run("DELETE FROM kpi_history WHERE user_id = ? AND day < ?", userId, utcDay(now - KEEP_DAYS * DAY_MS));
  return n;
}

export function readKpis(userId: string, page: string, lastDay: string, days: number): { days: string[]; series: Record<string, (number | null)[]> } {
  ensure();
  const end = Date.parse(lastDay + "T12:00:00Z");
  const list = Array.from({ length: days }, (_, i) => utcDay(end - (days - 1 - i) * DAY_MS));
  const rows = q.all<{ key: string; day: string; value: number }>(
    "SELECT key, day, value FROM kpi_history WHERE user_id = ? AND page = ? AND day >= ? AND day <= ?", userId, page, list[0], list[list.length - 1]);
  const series: Record<string, (number | null)[]> = {};
  for (const r of rows) {
    const at = list.indexOf(r.day);
    if (at < 0) continue;
    (series[r.key] ??= list.map(() => null))[at] = r.value;
  }
  return { days: list, series };
}

export function registerKpiHistoryRoutes(api: Hono<Env>): void {
  const user = (c: Context<Env>) => c.get("user");
  api.post("/kpi-history", async (c) => {
    const body = await c.req.json().catch(() => null) as { page?: unknown; day?: unknown; values?: unknown } | null;
    if (!body || !isPage(body.page) || !body.values || typeof body.values !== "object" || Array.isArray(body.values)) return c.json({ error: "invalid" }, 400);
    const n = recordKpis(user(c).id, body.page, acceptDay(body.day), body.values as Record<string, number>);
    return c.json({ ok: true, recorded: n });
  });
  api.get("/kpi-history", (c) => {
    c.header("Cache-Control", "no-store");
    const page = c.req.query("page");
    if (!isPage(page)) return c.json({ error: "invalid" }, 400);
    const days = Math.min(MAX_DAYS, Math.max(2, Number(c.req.query("days")) || 7));
    return c.json(readKpis(user(c).id, page, acceptDay(c.req.query("day")), days));
  });
}
