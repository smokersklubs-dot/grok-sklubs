#!/usr/bin/env node
// Sklubot load suite — runs ONLY against a server it starts itself on this machine (127.0.0.1), in a temporary data
// folder, with the free demo model (or the local fake model). Never against a real server.
//
//   npm run load -- --scenario smoke                 # 1 min: everything works under a little load
//   npm run load -- --scenario ladder                # 10, 25, 50, 100, 200 people chatting at once
//   npm run load -- --scenario ladder --model fake   # same, with a slow streaming model (+ page publish/view)
//   npm run load -- --scenario idle                  # 500 and 1000 open tabs that do nothing
//   npm run load -- --scenario routines              # 50 then 200 routines due at the same minute
//   npm run load -- --scenario desktops              # 2, 4 computers woken at once, then one more than the limit
//   npm run load -- --scenario soak --minutes 30 --routines daily  # launch target: 20 people, 4 computers, routines
//   npm run load -- --scenario soak --minutes 720 --routines daily # the 12 h endurance (leak check)
//
// Common options: --port 39xx, --out <folder> (results.json + summary.md), --keep (keep the server's data folder),
// --server-env "K=V,K2=V2" (extra settings for the test server),
// --node-args "--cpu-prof --cpu-prof-dir=/tmp/prof" (extra Node options for the server, e.g. a CPU profile).
// Model: --model demo (default) | fake [--ttft 800 --tps 40 --tokens 120].
// See docs/CAPACITE.md for what each scenario measures and the numbers measured.
import { mkdirSync, writeFileSync, copyFileSync, statSync, statfsSync } from "node:fs";
import { tmpdir, cpus, totalmem } from "node:os";
import path from "node:path";
import { startServer } from "./lib/server.mjs";
import { startFakeModel } from "./fake-model.mjs";
import { execFileSync } from "node:child_process";
import { runBots } from "./lib/client.mjs";

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(`--${k}`); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : d; };
const has = (k) => argv.includes(`--${k}`);
const num = (k, d) => Number(opt(k, d));
const list = (k, d) => String(opt(k, d)).split(",").map(Number).filter((x) => x > 0);

const scenario = opt("scenario", "smoke");
const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
const out = path.resolve(opt("out", path.join(tmpdir(), "sklubot-load-results", `${scenario}-${stamp}`)));
mkdirSync(out, { recursive: true });
let port = num("port", 39800 + Math.floor(Math.random() * 90));

const ctx = {
  argv, opt, has, num, list, out,
  log: (...a) => console.log(new Date().toISOString().slice(11, 19), ...a),
  machine: { cpus: cpus().length, cpuModel: cpus()[0]?.model, ramGb: +(totalmem() / 1073741824).toFixed(1), node: process.version },
  /** Starts the server (and the fake model when asked) with extra environment; returns the server handle. */
  async server(label, env = {}) {
    // Bot computers made during a run take disk (about 150–250 MB of home volume each): refuse to start when it is short.
    const st = statfsSync(tmpdir());
    const freeGb = (Number(st.bavail) * Number(st.bsize)) / 1073741824;
    if (freeGb < num("min-free-gb", 2)) throw new Error(`Only ${freeGb.toFixed(1)} GB free on the disk: free some space first (or --min-free-gb).`);
    const model = opt("model", "demo");
    const extra = { ...env };
    // --server-env "K=V,K2=V2": extra settings for the test server (e.g. COMPUTER_DISK_MIN_MB=1500 on a small disk).
    for (const kv of String(opt("server-env", "")).split(",").filter(Boolean)) { const i = kv.indexOf("="); if (i > 0) extra[kv.slice(0, i).trim()] = kv.slice(i + 1).trim(); }
    if (model === "fake") {
      const fm = await startFakeModel({ port: port + 100, ttftMs: num("ttft", 800), tps: num("tps", 40), tokens: num("tokens", 120) });
      ctx.fake = fm;
      // The server's own OpenAI-compatible provider pointed at the local fake (llm/index.ts): the key is a placeholder
      // that the fake ignores, not a secret.
      Object.assign(extra, { OPENAI_BASE_URL: `http://127.0.0.1:${fm.port}/v1`, OPENAI_API_KEY: "local-fake-model-no-key", OPENAI_MODELS: "fake", DEFAULT_MODEL: "openai:fake" });
    }
    const srv = await startServer({ port: port++, env: extra, label, keepData: has("keep"), nodeArgs: String(opt("node-args", "")).split(" ").filter(Boolean) });
    ctx.log(`server up in ${srv.startMs} ms at ${srv.base} (data: ${srv.dataDir}, model: ${model})`);
    const stop = srv.stop.bind(srv);
    srv.stop = async () => {
      try { if (statSync(srv.logFile).size < 50e6) copyFileSync(srv.logFile, path.join(out, `server-${label}.log`)); } catch { /* none */ }
      writeFileSync(path.join(out, `series-${label}.json`), JSON.stringify(srv.series));
      const r = await stop();
      // A bot's Linux computer (and its home volume) is made on demand, e.g. by a page check after page_publish: remove
      // those of this run's bots, never any other container.
      let removed = 0;
      for (const id of runBots) {
        const safe = id.replace(/[^a-zA-Z0-9_-]/g, "_");
        try { if (execFileSync("docker", ["ps", "-aq", "--filter", `name=^sklubot-${safe}$`], { encoding: "utf8", timeout: 60_000 }).trim()) { execFileSync("docker", ["rm", "-f", `sklubot-${safe}`], { stdio: "ignore", timeout: 60_000 }); removed++; } } catch { /* no Docker */ }
        try { execFileSync("docker", ["volume", "rm", "-f", `sklubot-home-${safe}`], { stdio: "ignore", timeout: 60_000 }); } catch { /* none */ }
      }
      if (removed) ctx.log(`removed ${removed} bot computers made during the run`);
      runBots.clear();
      if (ctx.fake) { await ctx.fake.close(); ctx.fake = null; }
      return r;
    };
    return srv;
  },
};

const scenarios = {
  smoke: () => import("./scenarios/ladder.mjs").then((m) => m.run(ctx, { steps: [3], stepSec: 40, smoke: true })),
  ladder: () => import("./scenarios/ladder.mjs").then((m) => m.run(ctx)),
  idle: () => import("./scenarios/idle.mjs").then((m) => m.run(ctx)),
  routines: () => import("./scenarios/routines.mjs").then((m) => m.run(ctx)),
  desktops: () => import("./scenarios/desktops.mjs").then((m) => m.run(ctx)),
  soak: () => import("./scenarios/soak.mjs").then((m) => m.run(ctx)),
};
if (!scenarios[scenario]) { console.error(`Unknown scenario "${scenario}". One of: ${Object.keys(scenarios).join(", ")}`); process.exit(2); }

const t0 = Date.now();
ctx.log(`scenario ${scenario} → results in ${out}`);
const result = await scenarios[scenario]();
const wall = Math.round((Date.now() - t0) / 1000);
const doc = { scenario, startedAt: new Date(t0).toISOString(), wallSeconds: wall, machine: ctx.machine, args: argv, ...result };
writeFileSync(path.join(out, "results.json"), JSON.stringify(doc, null, 2));
if (result.markdown) writeFileSync(path.join(out, "summary.md"), `# ${scenario} — ${doc.startedAt} (${wall} s)\n\n${result.markdown}\n`);
ctx.log(`done in ${wall} s → ${path.join(out, "summary.md")}`);
if (result.markdown) console.log(`\n${result.markdown}`);
process.exit(0);
