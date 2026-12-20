/**
 * I01 — Intelligence Evaluation Center: runner.
 *
 *   npm run eval -w server                 offline suite (deterministic, no model, no network)
 *   npm run eval -w server -- --json out.json
 *   SKLUBOT_EVAL_URL=https://…/api/v1 SKLUBOT_EVAL_KEY=sk_bot_… npm run eval -w server -- --live
 *   npm run eval -w server -- --export-grok grok-sheet.csv   (prompts for a manual Grok Bot comparison)
 *   … --save · --history · --compare a.json b.json · --live --repeat 3 · --import-grok sheet.csv --against run.json
 *     (history.ts: every kept run with its commit, version against version, the Grok Bot sheet side by side)
 *
 * Offline: every scenario of eval/scenarios/offline/*.json goes through a real function of the engine (probes.ts).
 * Live: every scenario of eval/scenarios/live/*.json goes to a running bot through the Bot API (live.ts); skipped, and
 * reported as « non mesuré », when the URL or the key is missing.
 */
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

process.env.DATA_DIR ??= mkdtempSync(path.join(tmpdir(), "sklubot-eval-"));
process.env.SESSION_SECRET ??= "eval-secret-eval-secret-eval-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER ??= "browser";

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const flag = (name: string) => { const i = args.indexOf(name); return i < 0 ? null : (args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : ""); };

export function loadScenarios<T>(dir: string): T[] {
  const full = path.join(here, "scenarios", dir);
  return readdirSync(full).filter((f) => f.endsWith(".json")).sort().flatMap((f) => JSON.parse(readFileSync(path.join(full, f), "utf8")) as T[]);
}

export interface Summary { total: number; passed: number; rate: number; byArea: Record<string, { total: number; passed: number }>; byProbe: Record<string, { total: number; passed: number }>; byLang: Record<string, { total: number; passed: number }>; failures: { id: string; probe: string; lang?: string; expect: unknown; got: unknown }[]; ms: number }

export async function runOffline(): Promise<Summary> {
  const { runProbe } = await import("./probes.js");
  type S = import("./probes.js").Scenario;
  const list = loadScenarios<S>("offline");
  const ids = new Set<string>();
  for (const s of list) { if (ids.has(s.id)) throw new Error(`duplicate scenario id ${s.id}`); ids.add(s.id); }
  const sum: Summary = { total: 0, passed: 0, rate: 0, byArea: {}, byProbe: {}, byLang: {}, failures: [], ms: 0 };
  const bump = (m: Record<string, { total: number; passed: number }>, k: string, ok: boolean) => { const v = (m[k] ??= { total: 0, passed: 0 }); v.total++; if (ok) v.passed++; };
  for (const s of list) {
    const r = runProbe(s);
    sum.total++; if (r.ok) sum.passed++;
    sum.ms += r.ms;
    bump(sum.byArea, s.area, r.ok); bump(sum.byProbe, s.probe, r.ok); bump(sum.byLang, s.lang ?? "-", r.ok);
    if (!r.ok) sum.failures.push({ id: s.id, probe: s.probe, lang: s.lang, expect: s.expect, got: r.got });
  }
  sum.rate = sum.total ? sum.passed / sum.total : 0;
  return sum;
}

const pct = (p: number, t: number) => `${t ? ((100 * p) / t).toFixed(1) : "0.0"} %`;
function table(title: string, m: Record<string, { total: number; passed: number }>) {
  const lines = [`\n${title}`, ...Object.entries(m).sort().map(([k, v]) => `  ${k.padEnd(16)} ${String(v.passed).padStart(4)}/${String(v.total).padEnd(4)} ${pct(v.passed, v.total)}`)];
  return lines.join("\n");
}

async function main() {
  const h = await import("./history.js");
  const resultsDir = path.join(here, "results");
  const out: Record<string, unknown> = { at: new Date().toISOString(), commit: h.commitOf(here), node: process.version };
  const live = args.includes("--live");
  const grok = flag("--export-grok");
  if (args.includes("--history")) { console.log(h.historyText(h.readHistory(resultsDir))); return; }
  const cmp = args.indexOf("--compare");
  if (cmp >= 0) {
    const [a, b] = [args[cmp + 1], args[cmp + 2]];
    if (!a || !b) throw new Error("--compare a.json b.json");
    const load = (f: string) => JSON.parse(readFileSync(path.isAbsolute(f) || f.includes("/") ? f : path.join(resultsDir, f), "utf8"));
    console.log(h.comparisonText(h.compareRuns(load(a), load(b), [a, b])));
    return;
  }
  const imp = flag("--import-grok");
  if (imp !== null) {
    const against = flag("--against");
    if (!imp || !against) throw new Error("--import-grok sheet.csv --against run.json");
    const run = JSON.parse(readFileSync(path.isAbsolute(against) || against.includes("/") ? against : path.join(resultsDir, against), "utf8"));
    const md = h.grokMarkdown(h.grokReport(readFileSync(imp, "utf8"), run), String(out.at), String(out.commit));
    const file = flag("--out") || "grok-comparison.md";
    writeFileSync(file, md);
    console.log(md + `\nRapport écrit : ${file}`);
    return;
  }

  const all = loadScenarios<import("./live.js").LiveScenario>("live");
  const selection = flag("--cases")?.split(",").map(id => id.trim());
  if (selection?.some(id => !all.some(s => s.id === id))) throw new Error("Unknown live scenario in --cases");
  const liveList = selection ? all.filter(s => selection.includes(s.id)) : all;
  if (grok !== null) {
    const esc = (s: string) => `"${s.replace(/"/g, '""')}"`;
    const { liveSteps } = await import("./live.js");
    const rows = ["id,area,lang,prompt,suite (then),grok_reply,grok_pass (1/0),grok_latency_s,notes", ...liveList.map((s) => {
      const [first, ...rest] = liveSteps(s, "[nom]");
      const prompts = rest.map(t => `[${t.child ? "sous-fil" : "fil principal"}] ${t.prompt}`).join("\n");
      return [s.id, s.area, s.lang, esc(first.prompt), esc(prompts), "", "", "", esc(s.note ?? "")].join(",");
    })];
    writeFileSync(grok || "grok-sheet.csv", rows.join("\n") + "\n");
    console.log(`Feuille Grok Bot écrite : ${grok || "grok-sheet.csv"} (${liveList.length} scénarios, à remplir à la main).`);
    return;
  }

  const off = await runOffline();
  out.offline = off;
  console.log(`Suite hors ligne : ${off.passed}/${off.total} (${pct(off.passed, off.total)}) en ${off.ms.toFixed(0)} ms`);
  console.log(table("Par domaine", off.byArea));
  console.log(table("Par sonde", off.byProbe));
  console.log(table("Par langue", off.byLang));
  if (args.includes("--failures")) for (const f of off.failures) console.log(`  ✗ ${f.id} [${f.probe}/${f.lang ?? "-"}] attendu ${JSON.stringify(f.expect)} obtenu ${JSON.stringify(f.got)}`);

  const base = process.env.SKLUBOT_EVAL_URL?.replace(/\/+$/, ""), key = process.env.SKLUBOT_EVAL_KEY;
  if (live && base && key) {
    const { runLive } = await import("./live.js");
    const repeat = Math.max(1, Math.min(10, Math.floor(Number(flag("--repeat")) || 1)));
    const rounds = [];
    for (let i = 0; i < repeat; i++) rounds.push(await runLive(liveList, base, key, (s) => console.log(repeat > 1 ? `[${i + 1}/${repeat}] ${s}` : s), args.includes("--wait-owner")));
    const res = rounds[0];
    const stable = liveList.filter((s) => rounds.every((r) => r.find((x) => x.id === s.id)?.ok)).length;
    const lat = res.map((r) => r.latencyMs).filter((x): x is number => x !== null).sort((a, b) => a - b);
    const q = (p: number) => (lat.length ? lat[Math.min(lat.length - 1, Math.floor(p * lat.length))] : null);
    out.live = { measured: true, total: res.length, passed: res.filter((r) => r.ok).length, repeat, stable, rounds: repeat > 1 ? rounds : undefined, latencyP50Ms: q(0.5), latencyP95Ms: q(0.95), cost: "non mesuré (absent de l'API du bot)", results: res };
    if (repeat > 1) console.log(`\nStable sur ${repeat} essais : ${stable}/${res.length}`);
    console.log(`\nSuite réelle : ${res.filter((r) => r.ok).length}/${res.length}, latence p50 ${q(0.5)} ms, p95 ${q(0.95)} ms`);
  } else {
    out.live = { measured: false, total: liveList.length, reason: live ? "SKLUBOT_EVAL_URL ou SKLUBOT_EVAL_KEY manquant" : "non demandé (--live)" };
    console.log(`\nSuite réelle : ${liveList.length} scénarios définis, non mesurés ici (${(out.live as { reason: string }).reason}).`);
  }
  if (args.includes("--save")) console.log(`Mesure gardée : results/${h.saveRun(resultsDir, out as never)}`);
  const json = flag("--json");
  if (json !== null) { writeFileSync(json || "eval-result.json", JSON.stringify(out, null, 2) + "\n"); console.log(`Résultat écrit : ${json || "eval-result.json"}`); }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
