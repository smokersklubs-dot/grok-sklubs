import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// Load fix 1 (docs/CAPACITE.md, problème 1): `nextRun` jumps to the next matching minute instead of trying the minutes
// one by one, and a routine's projected monthly cost no longer costs ~0.9 s each time a routine is read. The results must
// stay exactly what the old minute-by-minute walk gave: it is kept below as the reference, and both are compared on many
// schedules, timezones and starting points, around daylight-saving changes too.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-cronfast-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.DEFAULT_MODEL = "demo:demo";

const { nextRun, parseCron } = await import("../src/cron.js");
const { routines } = await import("../src/routines.js");
const { syncSlackSockets } = await import("../src/native/triggers.js");
const { bots, users } = await import("../src/store.js");

const refFormats = new Map<string, Intl.DateTimeFormat>();
/** The walk as it was before the fix (server/src/cron.ts at f06658c), step for step: the reference. */
function referenceNextRun(expr: string, tz: string, after: number): number | null {
  let f: ReturnType<typeof parseCron>;
  try { f = parseCron(expr); } catch { return null; }
  let fmt = refFormats.get(tz);
  if (!fmt) {
    try { fmt = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", weekday: "short" }); } catch { return null; }
    refFormats.set(tz, fmt);
  }
  const fm = fmt;
  const W: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  const lp = (at: number) => { const p: Record<string, string> = {}; for (const x of fm.formatToParts(new Date(at))) p[x.type] = x.value; return { month: +p.month, day: +p.day, hour: +p.hour, minute: +p.minute, dow: W[p.weekday] }; };
  const dayOk = (p: ReturnType<typeof lp>) => f.month.has(p.month) && (f.domStar || f.dowStar ? f.dom.has(p.day) && f.dow.has(p.dow) : f.dom.has(p.day) || f.dow.has(p.dow));
  let t = Math.floor(after / 60000) * 60000 + 60000;
  const limit = t + 366 * 24 * 3600 * 1000;
  while (t < limit) {
    const p = lp(t);
    if (!dayOk(p)) { t += (60 - p.minute + (23 - p.hour) * 60) * 60000; continue; }
    if (!f.hour.has(p.hour)) { t += (60 - p.minute) * 60000; continue; }
    const q = lp(t);
    if (f.minute.has(q.minute) && f.hour.has(q.hour) && dayOk(q)) return t;
    t += 60000;
  }
  return null;
}

const EXPRS = ["*/15 * * * *", "7 * * * *", "0 9 * * *", "0 9 * * 1-5", "30 2 * * *", "15,45 1-3 * * *", "*/7 */3 * * *", "0 0 1 * *", "0 12 15 * 3",
  "59 23 31 12 *", "0 0 29 2 *", "5 4 * * 0", "0 */2 * * 6,0", "10-20/5 2 * 3,10,11 *", "0 3 * * 7", "45 1 * * *", "0 0 31 * *", "*/30 0-6 1,15 * 1", "bad", "61 * * * *"];
const ZONES = ["UTC", "Europe/Paris", "America/New_York", "Australia/Lord_Howe", "Asia/Kolkata", "America/Sao_Paulo", "Pacific/Chatham", "Asia/Shanghai", "Nope/Nowhere"];
// Starting points: ordinary days, and the minutes around each daylight-saving change of 2026 in these zones.
const STARTS = [Date.UTC(2026, 0, 1, 0, 0), Date.UTC(2026, 2, 8, 6, 30), Date.UTC(2026, 2, 29, 0, 45), Date.UTC(2026, 2, 29, 0, 59), Date.UTC(2026, 3, 4, 15, 20),
  Date.UTC(2026, 3, 5, 14, 50), Date.UTC(2026, 9, 3, 15, 40), Date.UTC(2026, 9, 25, 0, 50), Date.UTC(2026, 9, 25, 1, 1), Date.UTC(2026, 10, 1, 5, 30), Date.UTC(2026, 10, 1, 6, 10),
  Date.UTC(2026, 8, 26, 13, 50), Date.UTC(2026, 11, 31, 23, 59), Date.UTC(2028, 1, 28, 12, 0) + 17_123];

test("load fix 1: nextRun gives exactly the old minute-by-minute answer, around daylight-saving changes too", () => {
  let compared = 0;
  for (const expr of EXPRS) for (const tz of ZONES) for (const s of STARTS) {
    // A chain of following runs from each start, like runsPerMonth walks it.
    let a: number | null = s, b: number | null = s;
    for (let i = 0; i < 6 && a !== null; i++) {
      a = nextRun(expr, tz, a); b = referenceNextRun(expr, tz, b!);
      assert.equal(a, b, `${expr} @ ${tz} after ${new Date(s).toISOString()} (step ${i})`);
      compared++;
    }
  }
  // Every minute across a whole fall-back and spring-forward day (Paris, Lord Howe's half hour), for a few schedules.
  for (const [tz, from] of [["Europe/Paris", Date.UTC(2026, 9, 24, 22)], ["Europe/Paris", Date.UTC(2026, 2, 28, 23)], ["Australia/Lord_Howe", Date.UTC(2026, 3, 4, 13)], ["Australia/Lord_Howe", Date.UTC(2026, 9, 3, 14)]] as const)
    for (const expr of ["*/15 * * * *", "10 2 * * *", "40 1,2 * * *", "*/7 1-3 * * *"])
      for (let t = from; t < from + 6 * 3600_000; t += 60_000) { assert.equal(nextRun(expr, tz, t), referenceNextRun(expr, tz, t), `${expr} @ ${tz} after ${new Date(t).toISOString()}`); compared++; }
  assert.ok(compared > 8000);
});

test("load fix 1: reading a frequent routine, and the Slack sync every minute, cost milliseconds — not ~0.9 s each", async () => {
  const u = users.create("cron@example.test", "Cron", "x$not-a-password", "fr");
  const ids: string[] = [];
  for (let i = 0; i < 20; i++) {
    const b = bots.create(u.id, { name: `Rapide ${i}` });
    ids.push(routines.create(b.id, { name: "Point", prompt: "Point", trigger: "cron", schedule: i % 2 ? "*/15 * * * *" : "7 * * * *", timezone: i % 3 ? "Europe/Paris" : "America/New_York" }).id);
  }
  routines.byId(ids[0]); // warm up
  let t0 = performance.now();
  for (const id of ids) {
    const r = routines.byId(id)!;
    assert.ok(r.projectedMonthlyUsd !== null && r.projectedMonthlyUsd >= 0);
  }
  const read = performance.now() - t0;
  assert.ok(read < 400, `20 frequent routines read in ${read.toFixed(0)} ms (was ~18 s)`);
  t0 = performance.now();
  for (let i = 0; i < 10; i++) syncSlackSockets();
  const sync = (performance.now() - t0) / 10;
  assert.ok(sync < 20, `Slack sync with 20 frequent routines: ${sync.toFixed(1)} ms (was ~18 s)`);
});
