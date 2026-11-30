// Ladder: N people active at once (chat with streamed answers, files, page views, reloads), N growing step by step on
// ONE server; per step: latency per action, errors, CPU, RSS, event-loop delay, SQLite busy lines. Finds the knee.
import { Recorder, mdTable, pool, sleep } from "../lib/stats.mjs";
import { activeLoop, makeUsers, publishPage } from "../lib/people.mjs";

export async function run(ctx, preset = {}) {
  const steps = preset.steps ?? ctx.list("steps", "10,25,50,100,200");
  const stepSec = preset.stepSec ?? ctx.num("step-sec", 60);
  const think = [ctx.num("think-min", 3), ctx.num("think-max", 8)];
  const fake = ctx.opt("model", "demo") === "fake";
  const srv = await ctx.server(preset.smoke ? "smoke" : "ladder");
  const users = [];
  const rows = [];
  const setupRec = new Recorder();
  let busyBefore = 0;
  let crashed = null;
  let fakeStats = null;
  try {
    for (const n of steps) {
      if (srv.exited) { ctx.log("the server stopped: ladder ends here"); break; }
      // New people for this step (sign-up and sign-in are measured on their own, outside the step's window).
      if (users.length < n) {
        const t = Date.now();
        users.push(...(await makeUsers(srv.base, setupRec, n - users.length, { from: users.length })));
        ctx.log(`${users.length} accounts ready (+${Math.round((Date.now() - t) / 1000)} s)`);
      }
      const rec = new Recorder();
      const active = users.slice(0, n);
      for (const u of active) u.rec = rec;
      await pool(active, 50, (u) => u.openEvents());
      if (fake && ctx.opt("pages", "1") !== "0") await pool(active.filter((u) => !u.pageToken), 20, async (u) => { u.pageToken = await publishPage(u); });
      ctx.log(`step ${n}: ${active.length} people active for ${stepSec} s`);
      const from = Date.now();
      const cpu0 = process.cpuUsage();
      const until = from + stepSec * 1000;
      // Start spread over the first 5 s, as people do not all click at the same instant.
      await Promise.all(active.map(async (u, i) => { await sleep((i / active.length) * 5000); await activeLoop(u, until, { think, pages: fake }); }));
      const to = Date.now();
      const cpu1 = process.cpuUsage(cpu0);
      const res = srv.window(from, to);
      for (const u of active) u.closeEvents();
      const table = rec.table();
      const get = (a) => table.find((x) => x.action === a) ?? {};
      const total = table.reduce((s, x) => s + x.n + x.errors, 0);
      const errs = table.reduce((s, x) => s + x.errors, 0);
      const row = {
        people: n, seconds: Math.round((to - from) / 1000), actions: total, perSec: +(total / ((to - from) / 1000)).toFixed(1),
        chats: get("chat_done").n ?? 0,
        firstTextP50: get("chat_first_text").p50, firstTextP95: get("chat_first_text").p95, firstTextP99: get("chat_first_text").p99,
        chatDoneP50: get("chat_done").p50, chatDoneP95: get("chat_done").p95, chatDoneP99: get("chat_done").p99,
        sendP95: get("chat_send").p95, sseLagP95: get("sse_lag").p95, uploadP95: get("upload").p95, downloadP95: get("download").p95,
        openChatP95: get("open_chat").p95, pageViewP95: get("page_view").p95,
        errorPct: total ? +((100 * errs) / total).toFixed(2) : 0,
        cpuAvg: res.cpuAvg, cpuMax: res.cpuMax, rssMax: res.rssMax, lagP99: res.lagP99, lagMax: res.lagMax, fdsMax: res.fdsMax,
        sqliteBusy: srv.counts.sqliteBusy - busyBefore,
        loadGenCpu: Math.round((cpu1.user + cpu1.system) / 10 / (to - from)),
      };
      busyBefore = srv.counts.sqliteBusy;
      rows.push({ ...row, detail: table });
      ctx.log(JSON.stringify(row));
      await sleep(5000); // let the last turns finish before the next step
    }
  } finally {
    crashed = srv.exited;
    fakeStats = ctx.fake ? { ...ctx.fake.stats } : null;
    await srv.stop();
  }
  // The knee: the first step where the answer's p95 more than doubles over the first step, errors pass 1 %, or CPU
  // stays above 85 % on average.
  const base = rows[0]?.chatDoneP95 ?? null;
  const knee = rows.find((r) => (base && r.chatDoneP95 > 2 * base) || r.errorPct > 1 || r.cpuAvg > 85) ?? null;
  const cols = ["people", "chats", "perSec", "firstTextP50", "firstTextP95", "chatDoneP50", "chatDoneP95", "chatDoneP99", "sseLagP95", "uploadP95", "downloadP95", "openChatP95", "pageViewP95", "errorPct", "cpuAvg", "cpuMax", "rssMax", "lagP99", "lagMax", "fdsMax", "sqliteBusy", "loadGenCpu"];
  const setup = setupRec.table().map((x) => ({ action: x.action, n: x.n, p50: x.p50, p95: x.p95, p99: x.p99, errors: x.errors }));
  const markdown = [
    `Model: ${ctx.opt("model", "demo")}. Step length: ${stepSec} s. Think time: ${think.join("–")} s. Times in ms.`,
    mdTable(rows, cols),
    `Knee: ${knee ? `${knee.people} people` : "not reached"} (baseline chat_done p95 ${base} ms).`,
    "Account set-up:", mdTable(setup, ["action", "n", "p50", "p95", "p99", "errors"]),
    `Server log: SQLite busy lines ${srv.counts.sqliteBusy}, uncaught ${srv.counts.uncaught}, lines with "error" ${srv.counts.errorLine}. Server stopped by itself during the run: ${crashed ? JSON.stringify(crashed) : "no"}.`,
    srv.samples.errorLine.length ? `Error line samples:\n\n${srv.samples.errorLine.map((l) => `    ${l}`).join("\n")}` : "",
  ].join("\n\n");
  return { steps: rows, knee: knee?.people ?? null, setup, logCounts: srv.counts, logSamples: srv.samples, crashed, fake: fakeStats, markdown };
}
