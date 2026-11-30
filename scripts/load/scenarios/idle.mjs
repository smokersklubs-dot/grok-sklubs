// Idle tabs: many open event streams (GET /api/events, as the web app keeps one per tab) that do nothing, spread over
// accounts; measures connection time, memory and descriptors per connection, and how a few active people fare meanwhile.
import { Recorder, mdTable, pool, sleep } from "../lib/stats.mjs";
import { activeLoop, makeUsers } from "../lib/people.mjs";

export async function run(ctx) {
  const levels = ctx.list("idle", "500,1000");
  const accounts = ctx.num("accounts", 200);
  const holdSec = ctx.num("hold-sec", 60);
  const activeN = ctx.num("active", 10);
  const srv = await ctx.server("idle");
  const setup = new Recorder();
  const rows = [];
  let crashed = null;
  try {
    const users = await makeUsers(srv.base, setup, accounts);
    const actives = await makeUsers(srv.base, setup, activeN, { from: accounts });
    ctx.log(`${accounts} idle accounts + ${activeN} active ready`);
    // Baseline: the active people alone.
    const measure = async (label, idleCount) => {
      const rec = new Recorder();
      for (const u of actives) { u.rec = rec; await u.openEvents(); }
      const from = Date.now();
      await Promise.all(actives.map((u) => activeLoop(u, from + holdSec * 1000, { think: [3, 8], pages: false })));
      for (const u of actives) u.closeEvents();
      const t = rec.table(); const g = (a) => t.find((x) => x.action === a) ?? {};
      const res = srv.window(from);
      return { label, idle: idleCount, chatDoneP50: g("chat_done").p50, chatDoneP95: g("chat_done").p95, firstTextP95: g("chat_first_text").p95, sseLagP95: g("sse_lag").p95, errors: t.reduce((s, x) => s + x.errors, 0), cpuAvg: res.cpuAvg, rssMax: res.rssMax, lagMax: res.lagMax, fdsMax: res.fdsMax };
    };
    rows.push(await measure(`${activeN} actives, no idle tab`, 0));
    let open = 0;
    for (const level of levels) {
      await sleep(3000);
      const before = srv.window(Date.now() - 3000);
      const rec = new Recorder();
      const want = level - open;
      const t0 = Date.now();
      const targets = Array.from({ length: want }, (_, i) => users[(open + i) % users.length]);
      for (const u of targets) u.rec = rec;
      const got = await pool(targets, 100, (u) => u.openEvents());
      const connectSec = (Date.now() - t0) / 1000;
      open += got.filter(Boolean).length;
      await sleep(5000);
      const after = srv.window(Date.now() - 3000);
      const conn = rec.table().find((x) => x.action === "sse_connect") ?? {};
      ctx.log(`${open} idle tabs open (${connectSec.toFixed(1)} s to open ${want})`);
      const m = await measure(`${activeN} actives + ${open} idle tabs`, open);
      const alive = users.flatMap((u) => u.streams).filter((s) => !s.closed).length;
      rows.push({ ...m, connectP50: conn.p50, connectP95: conn.p95, connectErrors: conn.errors, openSeconds: +connectSec.toFixed(1), stillOpen: alive,
        rssPerConnKb: want ? Math.round(((after.rssEnd - before.rssEnd) * 1024) / want) : null, fdsAfter: after.fdsEnd });
    }
  } finally {
    crashed = srv.exited;
    await srv.stop();
  }
  const markdown = [
    `Idle tabs spread over ${accounts} accounts; hold ${holdSec} s per level; ${activeN} active people chat meanwhile. Times in ms.`,
    mdTable(rows, ["label", "idle", "connectP50", "connectP95", "connectErrors", "openSeconds", "stillOpen", "rssPerConnKb", "fdsAfter", "chatDoneP50", "chatDoneP95", "firstTextP95", "errors", "cpuAvg", "rssMax", "lagMax", "fdsMax"]),
    `Server log: SQLite busy ${srv.counts.sqliteBusy}, uncaught ${srv.counts.uncaught}. Stopped by itself: ${crashed ? JSON.stringify(crashed) : "no"}.`,
  ].join("\n\n");
  return { rows, crashed, logCounts: srv.counts, logSamples: srv.samples, markdown };
}
