/**
 * Daily history of the indicator values shown on the destination pages (Pixel Close mockups: the small curves and the
 * « +1 » trend beside each indicator). One value per account, page, indicator and day: the page reports what it shows,
 * the server keeps the latest value of the day, and the page reads the last days back to draw its curves.
 *
 *   POST /api/kpi-history  { page, day: "YYYY-MM-DD" (the viewer's local day), values: { key: number } }  → { ok }
 *   GET  /api/kpi-history?page=missions&days=7&day=YYYY-MM-DD&tz=<getTimezoneOffset>
 *        → { days: string[], series: { key: (number|null)[] }, rebuilt: { key: boolean[] } }
 *
 * Only the account's own numbers (counts it already sees), never content. Kept 120 days. A day the account did not open
 * the page has no value (null): the curve shows a gap rather than an invented number — except the two indicators that
 * the stored dates allow to estimate: the number of créations (each one's creation date) and the finished missions
 * (status « done » with its end date). Those past days are computed when read from all the missions and créations the
 * account can see today (missionroutes.ts workDates, no page cap), marked `rebuilt`, never stored, and never replace a
 * value that was seen. A GET only reads. The table is created on first use (no
 * migration step), like the creations trajectory table in agent/creations.ts.
 */
import type { Context, Hono } from "hono";
import { q } from "./db.js";
import type { UserRecord } from "./store.js";
import { workDates } from "./missionroutes.js";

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
    day TEXT NOT NULL, value REAL NOT NULL, updated_at INTEGER NOT NULL, source TEXT NOT NULL DEFAULT 'seen',
    PRIMARY KEY (user_id, page, key, day))`);
  const cols = new Set(q.all<{ name: string }>("PRAGMA table_info(kpi_history)").map((c) => c.name));
  if (!cols.has("source")) q.run("ALTER TABLE kpi_history ADD COLUMN source TEXT NOT NULL DEFAULT 'seen'");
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
    q.run(`INSERT INTO kpi_history (user_id, page, key, day, value, updated_at, source) VALUES (?, ?, ?, ?, ?, ?, 'seen')
      ON CONFLICT (user_id, page, key, day) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, source = 'seen'`, userId, page, key, day, value, now);
    n++;
  }
  q.run("DELETE FROM kpi_history WHERE user_id = ? AND day < ?", userId, utcDay(now - KEEP_DAYS * DAY_MS));
  return n;
}

/** The keys the pages give these indicators (web OwnerKpis: k + position). Créations: « Créations » first; Missions:
 *  « Terminées » third (groups open, decision, done, ended). */
const REBUILT: Record<string, Record<string, (w: ReturnType<typeof workDates>, end: number) => number>> = {
  creations: { k0: (w, end) => w.creations.filter((c) => c.createdAt <= end).length },
  missions: { k2: (w, end) => w.missions.filter((m) => m.status === "done" && m.endedAt !== null && m.endedAt <= end).length },
};

/** The days before `lastDay` that have no seen value for the rebuildable indicators, computed when read and never
 *  stored: a rebuilt day follows the account's current missions and créations (an item deleted since then is no longer
 *  counted), so it is an estimate, shown as such (`rebuilt`), and a seen value always wins. Never today.
 *  `tzOffset`: the viewer's getTimezoneOffset() in minutes, so a day ends at the viewer's midnight. */
function fillRebuilt(userId: string, page: string, out: ReturnType<typeof readSeen>, tzOffset: number): void {
  const rules = REBUILT[page];
  if (!rules) return;
  const created = q.get<{ created_at: number }>("SELECT created_at FROM users WHERE id = ?", userId)?.created_at ?? 0;
  let work: ReturnType<typeof workDates> | null = null;
  for (let i = 0; i < out.days.length - 1; i++) {
    const end = Date.parse(out.days[i] + "T23:59:59.999Z") + tzOffset * 60_000;
    if (end < created) continue; // no day before the account existed
    for (const [key, count] of Object.entries(rules)) {
      const series = (out.series[key] ??= out.days.map(() => null));
      if (series[i] !== null) continue;
      work ??= workDates(userId);
      series[i] = count(work, end);
      (out.rebuilt[key] ??= out.days.map(() => false))[i] = true;
    }
  }
}

function readSeen(userId: string, page: string, lastDay: string, days: number): { days: string[]; series: Record<string, (number | null)[]>; rebuilt: Record<string, boolean[]> } {
  ensure();
  const end = Date.parse(lastDay + "T12:00:00Z");
  const list = Array.from({ length: days }, (_, i) => utcDay(end - (days - 1 - i) * DAY_MS));
  const rows = q.all<{ key: string; day: string; value: number }>(
    "SELECT key, day, value FROM kpi_history WHERE user_id = ? AND page = ? AND day >= ? AND day <= ? AND source = 'seen'", userId, page, list[0], list[list.length - 1]);
  const series: Record<string, (number | null)[]> = {};
  const rebuilt: Record<string, boolean[]> = {};
  for (const r of rows) {
    const at = list.indexOf(r.day);
    if (at < 0) continue;
    (series[r.key] ??= list.map(() => null))[at] = r.value;
    (rebuilt[r.key] ??= list.map(() => false))[at] = false;
  }
  return { days: list, series, rebuilt };
}

/** The seen values of the last `days` days, plus the rebuilt estimates for the empty past days (fillRebuilt). Read only. */
export function readKpis(userId: string, page: string, lastDay: string, days: number, tzOffset = 0): { days: string[]; series: Record<string, (number | null)[]>; rebuilt: Record<string, boolean[]> } {
  const out = readSeen(userId, page, lastDay, days);
  fillRebuilt(userId, page, out, tzOffset);
  return out;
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
    const day = acceptDay(c.req.query("day"));
    const tz = Math.max(-840, Math.min(840, Math.trunc(Number(c.req.query("tz")) || 0)));
    return c.json(readKpis(user(c).id, page, day, days, tz));
  });
}
