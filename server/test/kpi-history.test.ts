import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// The indicator history behind the Pixel Close curves (src/kpihistory.ts): one value per account, page, key and day.
const root = mkdtempSync(path.join(tmpdir(), "sklubot-kpi-history-"));
process.env.DATA_DIR = path.join(root, "data");
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";

const { users } = await import("../src/store.js");
const { acceptDay, readKpis, recordKpis } = await import("../src/kpihistory.js");
const { Hono } = await import("hono");
const { registerKpiHistoryRoutes } = await import("../src/kpihistory.js");

const DAY = 86_400_000;
const now = Date.parse("2026-12-15T10:00:00Z");
const a = users.create("a@kpi.test", "A", "x$not-a-password", "fr");
const b = users.create("b@kpi.test", "B", "x$not-a-password", "fr");

test("a day keeps its latest value, missing days stay empty, accounts are isolated", () => {
  recordKpis(a.id, "missions", "2026-12-13", { open: 2 }, now - 2 * DAY);
  recordKpis(a.id, "missions", "2026-12-15", { open: 3, done: 1 }, now);
  recordKpis(a.id, "missions", "2026-12-15", { open: 4 }, now + 1000);
  recordKpis(b.id, "missions", "2026-12-15", { open: 99 }, now);
  const r = readKpis(a.id, "missions", "2026-12-15", 3);
  assert.deepEqual(r.days, ["2026-12-13", "2026-12-14", "2026-12-15"]);
  assert.deepEqual(r.series.open, [2, null, 4]);
  assert.deepEqual(r.series.done, [null, null, 1]);
  assert.deepEqual(readKpis(b.id, "missions", "2026-12-15", 3).series.open, [null, null, 99]);
  assert.deepEqual(readKpis(a.id, "apps", "2026-12-15", 3).series, {});
});

test("invalid keys and values are ignored, and a far day falls back to the server's day", () => {
  assert.equal(recordKpis(a.id, "home", "2026-12-15", { ok: 1, "bad key": 2, neg: -1, big: 1e12, nan: Number.NaN, text: "3" as unknown as number }, now), 1);
  assert.equal(acceptDay("2026-12-16", now), "2026-12-16");
  assert.equal(acceptDay("2027-01-20", now), "2026-12-15");
  assert.equal(acceptDay("nope", now), "2026-12-15");
});

test("values older than 120 days are removed", () => {
  recordKpis(a.id, "agents", "2026-07-01", { active: 5 }, Date.parse("2026-07-01T10:00:00Z"));
  recordKpis(a.id, "agents", "2026-12-15", { active: 6 }, now);
  assert.deepEqual(readKpis(a.id, "agents", "2026-07-02", 2).series, {});
});

test("routes: the signed-in account only, unknown pages refused", async () => {
  const app = new Hono<{ Variables: { user: typeof a } }>();
  app.use("*", async (c, next) => { c.set("user", a); await next(); });
  registerKpiHistoryRoutes(app);
  const today = new Date().toISOString().slice(0, 10);
  const post = await app.request("/kpi-history", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ page: "creations", day: today, values: { total: 7 } }) });
  assert.equal(post.status, 200);
  const got = await (await app.request(`/kpi-history?page=creations&days=2&day=${today}`)).json() as { series: Record<string, number[]> };
  assert.deepEqual(got.series.total, [null, 7]);
  assert.equal((await app.request("/kpi-history?page=secret")).status, 400);
  assert.equal((await app.request("/kpi-history", { method: "POST", body: "{}" })).status, 400);
});

test("past days of « Créations » and « Terminées » are estimated when read, never stored, never over a seen value", async () => {
  const { q } = await import("../src/db.js");
  const { bots } = await import("../src/store.js");
  const c = users.create("c@kpi.test", "C", "x$not-a-password", "fr");
  const other = users.create("d@kpi.test", "D", "x$not-a-password", "fr");
  const t = (day: string, h = 12) => Date.parse(`${day}T${String(h).padStart(2, "0")}:00:00Z`);
  q.run("UPDATE users SET created_at = ? WHERE id = ?", t("2026-12-10"), c.id);
  const bot = bots.create(c.id, { name: "Atlas" });
  const otherBot = bots.create(other.id, { name: "Nova" });
  const creation = (id: string, botId: string, day: string) => q.run("INSERT INTO creations (id, bot_id, slug, title, stage, created_at, updated_at, kind, status, created_by) VALUES (?, ?, ?, ?, 'final', ?, ?, 'document', 'draft', ?)", id, botId, id, id, t(day), t(day), botId === bot.id ? c.id : other.id);
  creation("cr1", bot.id, "2026-12-11"); creation("cr2", bot.id, "2026-12-13"); creation("cr3", bot.id, "2026-12-13"); creation("crx", otherBot.id, "2026-12-11");
  const mission = (id: string, status: string, created: string, ended: string | null) => q.run("INSERT INTO missions (id, user_id, created_by, title, status, bot_id, created_at, updated_at, ended_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)", id, c.id, c.id, id, status, bot.id, t(created), t(ended ?? created), ended ? t(ended) : null);
  mission("m1", "done", "2026-12-11", "2026-12-12"); mission("m2", "done", "2026-12-11", "2026-12-14"); mission("m3", "running", "2026-12-12", null); mission("m4", "cancelled", "2026-12-11", "2026-12-12");
  recordKpis(c.id, "creations", "2026-12-14", { k0: 9 }, t("2026-12-14"));            // seen that day: kept as seen
  const cr = readKpis(c.id, "creations", "2026-12-15", 7);
  assert.deepEqual(cr.days[0], "2026-12-09");
  assert.deepEqual(cr.series.k0, [null, 0, 1, 1, 3, 9, null]);                        // before the account: none; today: the page's
  assert.deepEqual(cr.rebuilt.k0, [false, true, true, true, true, false, false]);
  const ms = readKpis(c.id, "missions", "2026-12-15", 7);
  assert.deepEqual(ms.series.k2, [null, 0, 0, 1, 1, 2, null]);                         // done missions by end date only
  assert.equal(ms.series.k0, undefined);                                               // « En cours » is never rebuilt
  assert.equal(readKpis(other.id, "creations", "2026-12-15", 7).series.k0, undefined);  // another account: untouched
  assert.equal(q.get<{ n: number }>("SELECT COUNT(*) AS n FROM kpi_history WHERE user_id = ? AND source <> 'seen'", c.id)?.n, 0); // reading stores nothing
  recordKpis(c.id, "creations", "2026-12-12", { k0: 5 }, t("2026-12-15"));            // a later seen value replaces an estimate
  assert.equal(readKpis(c.id, "creations", "2026-12-15", 7).rebuilt.k0[3], false);
  q.run("DELETE FROM creations WHERE id = 'cr2'");                                     // estimates follow the current items
  assert.deepEqual(readKpis(c.id, "creations", "2026-12-15", 7).series.k0, [null, 0, 1, 5, 2, 9, null]);
});

test("estimates count every item the account can read, beyond the pages' 100-item cap", async () => {
  const { q } = await import("../src/db.js");
  const { bots } = await import("../src/store.js");
  const e = users.create("e@kpi.test", "E", "x$not-a-password", "fr");
  const day = Date.parse("2026-12-11T12:00:00Z");
  q.run("UPDATE users SET created_at = ? WHERE id = ?", day - 86_400_000, e.id);
  const bot = bots.create(e.id, { name: "Atlas" });
  for (let i = 0; i < 130; i++) q.run("INSERT INTO creations (id, bot_id, slug, title, stage, created_at, updated_at, kind, status, created_by) VALUES (?, ?, ?, ?, 'final', ?, ?, 'document', 'draft', ?)", `big${i}`, bot.id, `big${i}`, `big${i}`, day, day + i, e.id);
  assert.deepEqual(readKpis(e.id, "creations", "2026-12-13", 3).series.k0, [130, 130, null]);
});
