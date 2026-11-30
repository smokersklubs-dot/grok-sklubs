// Starts the real Sklubot server, built as production runs it (Dockerfile.production: NODE_ENV=production,
// `node server/dist/index.js`), in a fresh temporary data folder, and samples it once a second:
// CPU %, RSS, open file descriptors (/proc/<pid>), database + WAL size, event-loop delay (probe.mjs).
import { spawn, execFileSync } from "node:child_process";
import { createWriteStream, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { request } from "./client.mjs";
import { sleep, summary } from "./stats.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const TICK = (() => { try { return Number(execFileSync("getconf", ["CLK_TCK"]).toString().trim()) || 100; } catch { return 100; } })();
const PATTERNS = {
  sqliteBusy: /SQLITE_BUSY|database is locked|SQLITE_LOCKED/i,
  uncaught: /uncaught|unhandled ?rejection|FATAL|heap out of memory/i,
  errorLine: /\berror\b/i,
};

export async function startServer({ port, env = {}, label = "run", keepData = false, nodeArgs = [] } = {}) {
  const dist = path.join(ROOT, "server/dist/index.js");
  if (!existsSync(dist) || !existsSync(path.join(ROOT, "web/dist/index.html"))) throw new Error("Build first: npm run build (web, then server).");
  const dataDir = mkdtempSync(path.join(tmpdir(), `sklubot-load-${label}-`));
  if (path.resolve(dataDir).startsWith(path.join(ROOT, "data"))) throw new Error("load: refusing to use the repository's data folder");
  const probeFile = path.join(dataDir, "probe.jsonl");
  const logFile = path.join(dataDir, "server.log");
  const childEnv = {
    PATH: process.env.PATH, HOME: process.env.HOME, TZ: "UTC",
    NODE_ENV: "production", DATA_DIR: dataDir, PORT: String(port), PUBLIC_URL: `http://127.0.0.1:${port}`,
    // A throwaway secret for this run only (the server refuses to start without one).
    SESSION_SECRET: randomBytes(32).toString("hex"),
    DEMO_MODE: "1", DEFAULT_MODEL: "demo:demo",
    OPEN_SIGNUP: "1", EMAIL_VERIFICATION: "0",
    // Many people sign up from the load machine: each gets its own address (X-Forwarded-For), read as behind the proxy.
    TRUST_PROXY: "1", SIGNUP_GLOBAL: "100000",
    LOAD_PROBE_FILE: probeFile,
    ...env,
  };
  const log = createWriteStream(logFile);
  const counts = { sqliteBusy: 0, uncaught: 0, errorLine: 0 };
  const samples = { sqliteBusy: [], uncaught: [], errorLine: [] };
  const child = spawn(process.execPath, [...nodeArgs, "--import", path.join(ROOT, "scripts/load/lib/probe.mjs"), dist], { cwd: ROOT, env: childEnv, stdio: ["ignore", "pipe", "pipe"] });
  let exited = null;
  child.on("exit", (code, sig) => { exited = { code, sig, at: Date.now() }; });
  // Never leave the test server running when the load program stops (Ctrl-C, crash, disk full).
  const killChild = () => { if (!exited) try { child.kill("SIGKILL"); } catch { /* gone */ } };
  process.once("exit", killChild);
  for (const sig of ["SIGINT", "SIGTERM"]) process.once(sig, () => { killChild(); process.exit(130); });
  const scan = (chunk) => {
    log.write(chunk);
    for (const line of chunk.toString("utf8").split("\n")) for (const [k, re] of Object.entries(PATTERNS)) if (re.test(line)) { counts[k]++; if (samples[k].length < 8) samples[k].push(line.slice(0, 300)); }
  };
  child.stdout.on("data", scan); child.stderr.on("data", scan);
  const base = `http://127.0.0.1:${port}`;
  const t0 = Date.now();
  for (;;) {
    if (exited) throw new Error(`the server stopped at start-up (code ${exited.code}); see ${logFile}`);
    const r = await request(base, "GET", "/api/health", { timeoutMs: 2000 });
    if (r.status === 200) break;
    if (Date.now() - t0 > 60_000) throw new Error("the server did not answer /api/health within 60 s");
    await sleep(250);
  }
  const startMs = Date.now() - t0;

  // ── Sampler ──
  const series = [];
  let last = null;
  const dbFiles = ["sklubot.db", "sklubot.db-wal"].map((f) => path.join(dataDir, f));
  const sizeOf = (f) => { try { return statSync(f).size; } catch { return 0; } };
  const probeAt = { pos: 0 };
  let lastProbe = null;
  const readProbe = () => {
    try {
      const all = readFileSync(probeFile, "utf8");
      const lines = all.slice(probeAt.pos).split("\n").filter(Boolean);
      probeAt.pos = all.length;
      return lines.map((l) => JSON.parse(l));
    } catch { return []; }
  };
  const tick = () => {
    if (exited) return;
    try {
      const stat = readFileSync(`/proc/${child.pid}/stat`, "utf8").split(") ")[1].split(" ");
      const cpuTicks = Number(stat[11]) + Number(stat[12]);
      const rssKb = Number(/VmRSS:\s+(\d+)/.exec(readFileSync(`/proc/${child.pid}/status`, "utf8"))?.[1] ?? 0);
      const fds = readdirSync(`/proc/${child.pid}/fd`).length;
      const t = Date.now();
      const cpuPct = last ? Math.round((100 * (cpuTicks - last.cpuTicks)) / TICK / ((t - last.t) / 1000)) : 0;
      last = { t, cpuTicks };
      const probe = readProbe();
      if (probe.length) lastProbe = probe.at(-1);
      const lag = probe.length ? Math.max(...probe.map((p) => p.lagMax)) : null;
      const lagP99 = probe.length ? Math.max(...probe.map((p) => p.lagP99)) : null;
      series.push({ t, cpuPct, rssMb: Math.round(rssKb / 1024), fds, dbMb: +(sizeOf(dbFiles[0]) / 1048576).toFixed(2), walMb: +(sizeOf(dbFiles[1]) / 1048576).toFixed(2), lagMax: lag, lagP99, heapMb: lastProbe?.heapMb ?? null, handles: lastProbe?.handles ?? null });
    } catch { /* the process is ending */ }
  };
  const timer = setInterval(tick, 1000);
  tick();

  return {
    base, dataDir, logFile, pid: child.pid, startMs, counts, samples,
    get exited() { return exited; },
    series,
    /** Resource figures between two times (ms epoch). */
    window(from, to = Date.now()) {
      const s = series.filter((x) => x.t >= from && x.t <= to);
      const v = (k) => s.map((x) => x[k]).filter((x) => x !== null && x !== undefined);
      return {
        seconds: s.length, cpuAvg: s.length ? Math.round(v("cpuPct").reduce((a, b) => a + b, 0) / s.length) : null, cpuMax: s.length ? Math.max(...v("cpuPct")) : null,
        rssStart: s[0]?.rssMb ?? null, rssEnd: s.at(-1)?.rssMb ?? null, rssMax: s.length ? Math.max(...v("rssMb")) : null,
        fdsMax: s.length ? Math.max(...v("fds")) : null, fdsEnd: s.at(-1)?.fds ?? null,
        lagP99: summary(v("lagP99")).p95, lagMax: v("lagMax").length ? Math.max(...v("lagMax")) : null,
        dbMb: s.at(-1)?.dbMb ?? null, walMb: s.at(-1)?.walMb ?? null, heapMb: s.at(-1)?.heapMb ?? null,
      };
    },
    async stop({ keep = keepData } = {}) {
      clearInterval(timer);
      if (!exited) {
        child.kill("SIGTERM");
        for (let i = 0; i < 40 && !exited; i++) await sleep(250);
        if (!exited) child.kill("SIGKILL");
      }
      await sleep(200);
      log.end();
      if (!keep) rmSync(dataDir, { recursive: true, force: true });
      return exited;
    },
  };
}
