// Bot computers: wake K Linux computers at once (POST /bots/:id/desktop/wake, as the "switch on" button), measure
// time-to-ready (cold: container created; warm: container started again), host RAM and CPU per computer
// (docker stats, /proc/meminfo), then fill every place (MAX_DESKTOPS) with busy computers and ask for one more:
// what the person sees (the notice in the chat, the API answer), and that the server keeps running.
// Needs Docker and the sklubot-desktop image. Removes the containers and home volumes it made, nothing else.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { Recorder, mdTable, pool, sleep, summary } from "../lib/stats.mjs";
import { makeUsers } from "../lib/people.mjs";

const docker = (args) => { try { return execFileSync("docker", args, { encoding: "utf8", timeout: 60_000, stdio: ["ignore", "pipe", "pipe"] }); } catch (e) { return `ERR ${e.stderr ?? e.message}`; } };
const memAvailMb = () => Math.round(Number(/MemAvailable:\s+(\d+)/.exec(readFileSync("/proc/meminfo", "utf8"))[1]) / 1024);
const hostCpu = () => { const f = readFileSync("/proc/stat", "utf8").split("\n")[0].split(/\s+/).slice(1).map(Number); const idle = f[3] + f[4]; return { idle, total: f.reduce((a, b) => a + b, 0) }; };
const toMb = (s) => { const m = /([\d.]+)\s*([KMG]i?B)/.exec(s); if (!m) return null; const v = Number(m[1]); return Math.round(m[2].startsWith("G") ? v * 1024 : m[2].startsWith("K") ? v / 1024 : v); };
/** docker stats for the given containers (format placeholders: docs.docker.com/reference/cli/docker/container/stats/). */
function stats(names) {
  if (!names.length) return [];
  const outp = docker(["stats", "--no-stream", "--format", "{{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}", ...names]);
  return outp.split("\n").filter((l) => l.includes("\t")).map((l) => { const [name, cpu, mem] = l.split("\t"); return { name, cpu: parseFloat(cpu), memMb: toMb(mem.split("/")[0]) }; });
}

export async function run(ctx) {
  const max = ctx.num("max", 4);
  const levels = ctx.list("wake", `2,${max}`);
  const waitSec = ctx.num("wait-sec", 30);
  if (docker(["image", "inspect", "sklubot-desktop", "--format", "ok"]).trim() !== "ok") throw new Error("The sklubot-desktop image is missing (npm run computer:build) or Docker is not running.");
  const srv = await ctx.server("desktops", { MAX_DESKTOPS: String(max), COMPUTER_WAIT_SEC: String(waitSec), COMPUTER: "linux" });
  const rec = new Recorder();
  const rows = [];
  const overflow = {};
  let crashed = null;
  const total = levels.reduce((a, b) => a + b, 0) + 2;
  const users = await makeUsers(srv.base, rec, total, { from: 20_000 });
  const ours = users.map((u) => u.botId);
  const nameOf = (id) => `sklubot-${id.replace(/[^a-zA-Z0-9_-]/g, "_")}`;
  try {
    let at = 0;
    for (const k of levels) {
      const group = users.slice(at, at + k); at += k;
      for (const kind of ["cold", "warm"]) {
        await sleep(3000);
        const mem0 = memAvailMb();
        const times = [];
        const t0 = Date.now();
        const results = await Promise.all(group.map(async (u) => {
          const r = await u.call(`wake_${kind}`, "POST", `/api/bots/${u.botId}/desktop/wake`, { timeoutMs: 300_000 });
          if (r.ok) times.push(r.ms);
          return r.ok ? "ok" : `${r.status} ${r.data?.error ?? ""}`.slice(0, 200);
        }));
        const allSec = (Date.now() - t0) / 1000;
        await sleep(15_000); // let the desktops settle (browser, dressing)
        const c0 = hostCpu();
        await sleep(5000);
        const c1 = hostCpu();
        const st = stats(group.map((u) => nameOf(u.botId)));
        const mem1 = memAvailMb();
        const t = summary(times);
        const row = { computers: k, kind, ok: results.filter((x) => x === "ok").length, readyP50: t.p50, readyMax: t.max, allReadySec: +allSec.toFixed(1),
          memPerComputerMb: st.length ? Math.round(st.reduce((s, x) => s + (x.memMb ?? 0), 0) / st.length) : null,
          hostRamUsedPerComputerMb: Math.round((mem0 - mem1) / k), idleCpuPerComputerPct: st.length ? +(st.reduce((s, x) => s + (x.cpu || 0), 0) / st.length).toFixed(1) : null,
          hostCpuBusyPct: Math.round(100 * (1 - (c1.idle - c0.idle) / (c1.total - c0.total))), serverRss: srv.window(Date.now() - 3000).rssEnd, failures: results.filter((x) => x !== "ok").join("; ") || "" };
        rows.push(row);
        ctx.log(JSON.stringify(row));
        if (kind === "warm") {
          // The same computers with their browser open on a page (what a bot at work looks like).
          const memB = memAvailMb();
          await Promise.all(group.map(async (u) => { await u.openEvents({ record: false }); await u.chat("ouvre https://example.com", { action: "browser_open", timeoutMs: 180_000 }); u.closeEvents(); }));
          await sleep(15_000);
          const b0 = hostCpu(); await sleep(5000); const b1 = hostCpu();
          const sb = stats(group.map((u) => nameOf(u.botId)));
          const bt = rec.table().find((x) => x.action === "browser_open_done") ?? {};
          const rowB = { computers: k, kind: "browser open", ok: sb.length, readyP50: bt.p50, readyMax: bt.max, allReadySec: null,
            memPerComputerMb: sb.length ? Math.round(sb.reduce((a, x) => a + (x.memMb ?? 0), 0) / sb.length) : null, hostRamUsedPerComputerMb: Math.round((memB - memAvailMb()) / k),
            idleCpuPerComputerPct: sb.length ? +(sb.reduce((a, x) => a + (x.cpu || 0), 0) / sb.length).toFixed(1) : null, hostCpuBusyPct: Math.round(100 * (1 - (b1.idle - b0.idle) / (b1.total - b0.total))), serverRss: srv.window(Date.now() - 3000).rssEnd, failures: "" };
          rows.push(rowB);
          ctx.log(JSON.stringify(rowB));
        }
        if (kind === "cold") await pool(group, 10, (u) => u.call("sleep", "POST", `/api/bots/${u.botId}/desktop/sleep`, { timeoutMs: 120_000 }));
      }
      // Leave the warm ones on for the next level only if they fit; put them to sleep to start the next level from 0.
      await pool(group, 10, (u) => u.call("sleep", "POST", `/api/bots/${u.botId}/desktop/sleep`, { timeoutMs: 120_000 }));
    }

    // ── Over the limit: `max` computers busy with a long command, then one more person needs one. ──
    const busy = users.slice(0, max);
    const extra = users[max];
    const extra2 = users[max + 1];
    for (const u of [...busy, extra]) await u.openEvents({ record: false });
    const busyRuns = busy.map((u) => u.chat('lance "sleep 240"', { action: "busy_cmd", timeoutMs: 400_000 }));
    // Wait until all `max` computers run the command.
    const tb = Date.now();
    for (;;) {
      const running = docker(["ps", "--format", "{{.Names}}"]).split("\n").filter((n) => busy.some((u) => n === nameOf(u.botId))).length;
      if (running >= max || Date.now() - tb > 240_000) break;
      await sleep(2000);
    }
    await sleep(15_000);
    const mem = memAvailMb();
    ctx.log(`${max} computers busy; asking for one more (wait limit ${waitSec} s)`);
    const t0 = Date.now();
    const [chatRes, wakeRes] = await Promise.all([
      extra.chat('lance "echo bonjour"', { action: "over_limit_chat", timeoutMs: 300_000 }),
      extra2.call("over_limit_wake", "POST", `/api/bots/${extra2.botId}/desktop/wake`, { timeoutMs: 300_000 }),
    ]);
    const rowsOf = await extra.call(null, "GET", `/api/bots/${extra.botId}/rows?limit=30`);
    const seen = (rowsOf.data?.rows ?? []).filter((r) => r.body.kind === "notice" || (r.body.kind === "message" && r.body.role === "assistant") || r.body.kind === "step").map((r) => r.body.kind === "step" ? `[step ${r.body.tool}: ${r.body.status}] ${r.body.summary ?? ""}` : `[${r.body.kind}${r.body.action?.reason ? ` ${r.body.action.kind}/${r.body.action.reason}` : ""}] ${r.body.text}`);
    Object.assign(overflow, { max, waitSec, chatSeconds: +((chatRes.total ?? Date.now() - t0) / 1000).toFixed(1), chatOk: chatRes.ok, busyNoticeSeen: extra.sawBusy ?? 0,
      chatRowsSeen: seen.slice(-6), wakeApi: { status: wakeRes.status, seconds: +(wakeRes.ms / 1000).toFixed(1), error: wakeRes.data?.error ?? null },
      hostRamFreeMbWithMaxBusy: mem, serverAlive: !srv.exited, perBusyStats: stats(busy.map((u) => nameOf(u.botId))) });
    ctx.log(JSON.stringify(overflow));
    for (const u of busy) await u.call(null, "POST", `/api/bots/${u.botId}/stop`);
    await Promise.race([Promise.all(busyRuns), sleep(30_000)]);
    for (const u of users) u.closeEvents();
  } finally {
    crashed = srv.exited;
    await srv.stop();
    // Our containers and their home volumes only.
    for (const id of ours) { docker(["rm", "-f", nameOf(id)]); docker(["volume", "rm", "-f", `sklubot-home-${id.replace(/[^a-zA-Z0-9_-]/g, "_")}`]); }
  }
  const markdown = [
    `MAX_DESKTOPS=${max}, COMPUTER_WAIT_SEC=${waitSec} (production default 90). Times in ms unless "Sec". "browser open": readyP50/readyMax = time of the chat turn that opens the page. hostRamUsed is noisy when other programs run on the machine; memPerComputer (docker stats) is the reliable figure.`,
    mdTable(rows, ["computers", "kind", "ok", "readyP50", "readyMax", "allReadySec", "memPerComputerMb", "hostRamUsedPerComputerMb", "idleCpuPerComputerPct", "hostCpuBusyPct", "serverRss", "failures"]),
    "Over the limit:", "```json\n" + JSON.stringify(overflow, null, 2) + "\n```",
    `Server stopped by itself: ${crashed ? JSON.stringify(crashed) : "no"}. SQLite busy ${srv.counts.sqliteBusy}, uncaught ${srv.counts.uncaught}.`,
    srv.samples.errorLine.length ? srv.samples.errorLine.map((l) => `    ${l}`).join("\n") : "",
  ].join("\n\n");
  return { rows, overflow, crashed, logCounts: srv.counts, logSamples: srv.samples, calls: rec.table(), markdown };
}
