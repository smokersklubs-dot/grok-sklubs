// Soak (endurance): a moderate load for a long time; looks for leaks. N people chat, send files and reload at a calm
// pace, and each person's main bot has a routine every 15 minutes (the shortest schedule allowed, routinefloor.ts).
// Per 5-minute bucket: answer latency, errors, RSS, JS heap, open descriptors, database + WAL size, event-loop delay.
// Defaults = the launch target: 20 people active at once (think 3–8 s), 4 of them with their bot's Linux computer awake
// and its browser in use (a page opened every 4 minutes), routines every 15 minutes.
// 12 h version: npm run load -- --scenario soak --minutes 720 --people 20 --desktops 4
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { Recorder, mdTable, pool, sleep } from "../lib/stats.mjs";
import { activeLoop, makeUsers } from "../lib/people.mjs";

function slopePerHour(points) {
  if (points.length < 3) return null;
  const n = points.length, mx = points.reduce((s, p) => s + p[0], 0) / n, my = points.reduce((s, p) => s + p[1], 0) / n;
  const num = points.reduce((s, p) => s + (p[0] - mx) * (p[1] - my), 0), den = points.reduce((s, p) => s + (p[0] - mx) ** 2, 0);
  return den ? +((num / den) * 3_600_000).toFixed(1) : null;
}

export async function run(ctx) {
  const minutes = ctx.num("minutes", 45);
  const people = ctx.num("people", 20);
  const bucketMin = ctx.num("bucket-min", 5);
  const desktops = ctx.num("desktops", 4);
  const routineMode = ctx.opt("routines", "every15");
  const think = String(ctx.opt("think", "3,8")).split(",").map(Number);
  const srv = await ctx.server("soak", desktops ? { COMPUTER: "linux", MAX_DESKTOPS: String(ctx.num("max", 4)) } : {});
  const nameOf = (id) => `sklubot-${id.replace(/[^a-zA-Z0-9_-]/g, "_")}`;
  const dockerOut = (args) => { try { return execFileSync("docker", args, { encoding: "utf8", timeout: 60_000, stdio: ["ignore", "pipe", "pipe"] }); } catch { return ""; } };
  // docker stats format placeholders: docs.docker.com/reference/cli/docker/container/stats/
  const deskMem = (ids) => { const o = ids.length ? dockerOut(["stats", "--no-stream", "--format", "{{.MemUsage}}", ...ids.map(nameOf)]) : ""; return o.split("\n").filter(Boolean).map((l) => { const m = /([\d.]+)\s*([KMG])i?B/.exec(l); return m ? Number(m[1]) * (m[2] === "G" ? 1024 : m[2] === "K" ? 1 / 1024 : 1) : 0; }); };
  const memAvail = () => Math.round(Number(/MemAvailable:\s+(\d+)/.exec(readFileSync("/proc/meminfo", "utf8"))[1]) / 1024);
  const setup = new Recorder();
  const buckets = [];
  let crashed = null;
  let users = [];
  let runs = 0;
  try {
    users = await makeUsers(srv.base, setup, people);
    // A routine every 15 minutes on each main bot.
    await pool(users, 5, async (u) => {
      await u.openEvents({ record: false });
      await u.chat("Crée une routine tous les jours pour le point du matin.", { action: "routine_create" });
      const rt = (await u.call(null, "GET", `/api/bots/${u.botId}/routines`)).data?.routines?.[0];
      // --routines every15 (default): "*/15 * * * *" on every bot. --routines daily: a daily time per bot, spread over the
      // soak's first 25 minutes (one routine due every minute or so).
      const i = users.indexOf(u);
      const at = new Date(Date.now() + (3 + (i % 25)) * 60_000);
      const cron = routineMode === "daily" ? `${at.getUTCMinutes()} ${at.getUTCHours()} * * *` : "*/15 * * * *";
      if (rt) { await u.call("routine_schedule", "PUT", `/api/routines/${rt.id}`, { json: { schedule: cron, timezone: "UTC" } }); u.routineId = rt.id; }
      u.closeEvents();
    });
    ctx.log(`${people} people, ${users.filter((u) => u.routineId).length} routines (${routineMode}); soak for ${minutes} min`);
    const start = Date.now();
    const end = start + minutes * 60_000;
    for (const u of users) await u.openEvents({ record: false });
    let bucketStart = start;
    let rec = new Recorder();
    for (const u of users) u.rec = rec;
    const withDesk = users.slice(0, desktops);
    const loops = users.map(async (u, i) => {
      await sleep((i / users.length) * 10_000);
      if (i >= desktops) return activeLoop(u, end, { think, uploadBytes: [20_000, 300_000], pages: false });
      // A person whose bot works on its computer: a page opened in its browser every 4 minutes, normal use between.
      while (Date.now() < end) {
        await u.chat("ouvre https://example.com", { action: "computer_browser", timeoutMs: 240_000 });
        await activeLoop(u, Math.min(end, Date.now() + 240_000), { think, uploadBytes: [20_000, 300_000], pages: false });
      }
    });
    const closeBucket = () => {
      const now = Date.now();
      const t = rec.table(); const g = (a) => t.find((x) => x.action === a) ?? {};
      const w = srv.window(bucketStart, now);
      const dm = deskMem(withDesk.map((u) => u.botId));
      buckets.push({ minute: Math.round((now - start) / 60_000), chats: g("chat_done").n ?? 0, chatDoneP50: g("chat_done").p50, chatDoneP95: g("chat_done").p95, firstTextP95: g("chat_first_text").p95, browserTurnP95: g("computer_browser_done").p95, errors: t.reduce((s, x) => s + x.errors, 0),
        errorKinds: Object.fromEntries(t.filter((x) => x.errors).map((x) => [x.action, x.errorKinds])), desktopsUp: dm.length, desktopsMemMb: Math.round(dm.reduce((a, b) => a + b, 0)), hostFreeMb: memAvail(),
        cpuAvg: w.cpuAvg, rssEnd: w.rssEnd, rssMax: w.rssMax, heapMb: w.heapMb, fdsEnd: w.fdsEnd, dbMb: w.dbMb, walMb: w.walMb, lagMax: w.lagMax, sqliteBusy: srv.counts.sqliteBusy });
      ctx.log(JSON.stringify(buckets.at(-1)));
      bucketStart = now;
      rec = new Recorder();
      for (const u of users) u.rec = rec;
    };
    const ticker = (async () => { while (Date.now() < end - 1000 && !srv.exited) { await sleep(Math.min(bucketMin * 60_000, end - Date.now())); closeBucket(); } })();
    await Promise.all([...loops, ticker]);
    for (const u of users) u.closeEvents();
    await sleep(3000);
  } finally {
    crashed = srv.exited;
    try { runs = (await pool(users.filter((u) => u.routineId), 10, async (u) => (await u.call(null, "GET", `/api/routines/${u.routineId}/runs`)).data?.runs ?? [])).flat().length; } catch { /* server gone */ }
    await srv.stop();
    for (const u of users.slice(0, desktops)) { dockerOut(["rm", "-f", nameOf(u.botId)]); dockerOut(["volume", "rm", "-f", `sklubot-home-${u.botId.replace(/[^a-zA-Z0-9_-]/g, "_")}`]); }
  }
  // Leak check on samples after the first 5 minutes (start-up and caches settle first).
  const s = srv.series.filter((x) => x.t > srv.series[0].t + 5 * 60_000);
  const rssSlope = slopePerHour(s.map((x) => [x.t, x.rssMb]));
  const heapSlope = slopePerHour(s.filter((x) => x.heapMb !== null).map((x) => [x.t, x.heapMb]));
  const fdSlope = slopePerHour(s.map((x) => [x.t, x.fds]));
  const dbSlope = slopePerHour(s.map((x) => [x.t, x.dbMb + x.walMb]));
  const verdict = { rssSlopeMbPerHour: rssSlope, heapSlopeMbPerHour: heapSlope, fdSlopePerHour: fdSlope, dbWalSlopeMbPerHour: dbSlope, routineRuns: runs,
    rssFirst: buckets[1]?.rssEnd ?? buckets[0]?.rssEnd ?? null, rssLast: buckets.at(-1)?.rssEnd ?? null };
  const markdown = [
    `${people} people, think ${think.join("–")} s, ${desktops} with their computer awake and browser in use, routines ${routineMode === "daily" ? "daily, spread one per minute" : "every 15 min"}, ${minutes} min. Buckets of ${bucketMin} min. Times in ms, sizes in MB.`,
    mdTable(buckets, ["minute", "chats", "chatDoneP50", "chatDoneP95", "firstTextP95", "browserTurnP95", "errors", "desktopsUp", "desktopsMemMb", "hostFreeMb", "cpuAvg", "rssEnd", "rssMax", "heapMb", "fdsEnd", "dbMb", "walMb", "lagMax", "sqliteBusy"]),
    "Trend after the first 5 minutes (least squares):", "```json\n" + JSON.stringify(verdict, null, 2) + "\n```",
    `Server stopped by itself: ${crashed ? JSON.stringify(crashed) : "no"}. SQLite busy ${srv.counts.sqliteBusy}, uncaught ${srv.counts.uncaught}, "error" lines ${srv.counts.errorLine}.`,
    srv.samples.errorLine.length ? srv.samples.errorLine.map((l) => `    ${l}`).join("\n") : "",
  ].join("\n\n");
  return { buckets, verdict, crashed, logCounts: srv.counts, logSamples: srv.samples, setup: setup.table(), markdown };
}
