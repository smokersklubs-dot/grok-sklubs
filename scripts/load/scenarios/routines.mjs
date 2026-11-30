// Routine burst: M routines (one per bot) all due at the same minute. Each routine is made the way a person makes one
// (asking the bot in the chat; the demo model calls routine_create), then its schedule is set to the same minute
// (PUT /routines/:id). Measures: start delay after the due minute, run length, runs per routine (0 = missed,
// 2+ = fired twice), errors, CPU/RSS/event-loop delay during the burst.
import { Recorder, mdTable, pool, sleep, summary } from "../lib/stats.mjs";
import { makeUsers } from "../lib/people.mjs";

export async function run(ctx) {
  const levels = ctx.list("burst", "50,200");
  const botsPerUser = ctx.num("bots-per-user", 4);
  const srv = await ctx.server("routines");
  const setup = new Recorder();
  const rows = [];
  let crashed = null;
  const routines = []; // { u, botId, id }
  try {
    for (const m of levels) {
      if (srv.exited) break;
      // New routines for every level (a routine that just ran is held back 15 minutes by the floor, routinefloor.ts):
      // new accounts, each with `botsPerUser` bots (the main one + created ones).
      routines.length = 0;
      const need = m;
      {
        const users = await makeUsers(srv.base, setup, Math.ceil(need / botsPerUser), { from: 10_000 + m * 10 });
        await pool(users, 10, async (u) => {
          await u.openEvents({ record: false });
          const botIds = [u.botId];
          for (let i = 1; i < botsPerUser; i++) {
            const r = await u.call("bot_create", "POST", "/api/bots", { json: { name: `Aide ${i}`, label: "Test" } });
            if (r.ok) botIds.push(r.data.bot.id);
          }
          for (const botId of botIds) {
            if (routines.length >= m) break;
            await u.chat("Crée une routine tous les jours pour le point du matin.", { action: "routine_create", botId });
            const list = await u.call("routine_list", "GET", `/api/bots/${botId}/routines`);
            const rt = list.data?.routines?.[0];
            if (rt) routines.push({ u, botId, id: rt.id }); else setup.fail("routine_made", "no routine after the request");
          }
          u.closeEvents();
        });
      }
      const batch = routines.slice(0, m);
      // The due minute: at least 70 s from now, so every schedule is saved before it.
      const due = new Date(Math.ceil((Date.now() + 70_000) / 60_000) * 60_000);
      const cron = `${due.getUTCMinutes()} ${due.getUTCHours()} * * *`;
      await pool(batch, 20, async (r) => {
        const res = await r.u.call("routine_schedule", "PUT", `/api/routines/${r.id}`, { json: { schedule: cron, timezone: "UTC" } });
        if (!res.ok) setup.fail("routine_schedule", res.data?.error ?? res.status);
        const en = await r.u.call("routine_enable", "PATCH", `/api/routines/${r.id}`, { json: { enabled: true } });
        if (!en.ok) setup.fail("routine_enable", en.status);
      });
      ctx.log(`${batch.length} routines set for ${due.toISOString()} (${cron} UTC)`);
      while (Date.now() < due.getTime() - 5000) await sleep(1000);
      const from = Date.now();
      // Wait until every run has finished (or 6 minutes).
      let runs = new Map();
      for (;;) {
        await sleep(5000);
        runs = new Map(await pool(batch, 20, async (r) => {
          const res = await r.u.call(null, "GET", `/api/routines/${r.id}/runs`);
          return [r.id, (res.data?.runs ?? []).filter((x) => x.at >= due.getTime() - 60_000)];
        }));
        const pending = [...runs.values()].filter((x) => !x.length || x.some((y) => y.status === "running")).length;
        if (!pending || Date.now() - due.getTime() > 360_000) break;
      }
      const to = Date.now();
      const all = [...runs.values()].flat();
      const starts = all.map((x) => x.at - due.getTime());
      const lengths = all.map((x) => x.durationMs).filter((x) => typeof x === "number");
      const perRoutine = [...runs.values()].map((x) => x.length);
      const res = srv.window(from, to);
      const st = summary(starts), ln = summary(lengths);
      const statuses = all.reduce((o, x) => ({ ...o, [x.status]: (o[x.status] ?? 0) + 1 }), {});
      const row = { routines: batch.length, runs: all.length, missed: perRoutine.filter((n) => n === 0).length, doubled: perRoutine.filter((n) => n > 1).length,
        statuses: JSON.stringify(statuses), startP50: st.p50, startP95: st.p95, startMax: st.max, lengthP50: ln.p50, lengthP95: ln.p95, lastEndSec: Math.round(Math.max(...all.map((x) => x.at + (x.durationMs ?? 0) - due.getTime()), 0) / 1000),
        cpuAvg: res.cpuAvg, cpuMax: res.cpuMax, rssMax: res.rssMax, lagMax: res.lagMax, sqliteBusy: srv.counts.sqliteBusy };
      rows.push(row);
      ctx.log(JSON.stringify(row));
      // Off again before the next level, so they do not fire tomorrow at the same minute during a long run.
      await pool(batch, 20, (r) => r.u.call(null, "PATCH", `/api/routines/${r.id}`, { json: { enabled: false } }));
    }
  } finally {
    crashed = srv.exited;
    await srv.stop();
  }
  const setupT = setup.table().map((x) => ({ action: x.action, n: x.n, p50: x.p50, p95: x.p95, errors: x.errors, kinds: x.errorKinds }));
  const markdown = [
    "All routines of a level due at the same minute. start = run start minus due minute; length = run length (ms). Demo model.",
    mdTable(rows, ["routines", "runs", "missed", "doubled", "statuses", "startP50", "startP95", "startMax", "lengthP50", "lengthP95", "lastEndSec", "cpuAvg", "cpuMax", "rssMax", "lagMax", "sqliteBusy"]),
    "Set-up:", mdTable(setupT, ["action", "n", "p50", "p95", "errors", "kinds"]),
    `Server log: SQLite busy ${srv.counts.sqliteBusy}, uncaught ${srv.counts.uncaught}, "error" lines ${srv.counts.errorLine}. Stopped by itself: ${crashed ? JSON.stringify(crashed) : "no"}.`,
    srv.samples.errorLine.length ? srv.samples.errorLine.map((l) => `    ${l}`).join("\n") : "",
  ].join("\n\n");
  return { rows, setup: setupT, crashed, logCounts: srv.counts, logSamples: srv.samples, markdown };
}
