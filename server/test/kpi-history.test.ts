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
