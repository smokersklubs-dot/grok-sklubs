/**
 * Chantiers 1 and 10 (plan apprentissage 2026-12-20): measure version against version, never against an impression.
 *
 *   --save                      keeps this run as results/run-<date>-<commit>.json and adds a line to results/history.json
 *   --history                   prints every kept run, oldest first (offline score, live score when measured)
 *   --compare a.json b.json     what changed between two kept runs: per probe, and the scenarios fixed or broken
 *   --live --repeat 3           (run.ts) each live scenario is played 3 times; « stable » = passed every time
 *   --import-grok sheet.csv --against run.json
 *                               the Grok Bot sheet filled by hand (--export-grok), side by side with a live run of
 *                               SKLUBOT on the same prompts: per area, then each scenario. Replies and verdicts only —
 *                               never a model's internal reasoning.
 *
 * Every report keeps its date and commit. A failed or unmeasured run stays in the history as it is.
 */
import { execSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Summary } from "./run.js";
import { recordedAttempts } from "./live.js";

export interface HistoryLine { at: string; commit: string; file: string; offline: { passed: number; total: number }; live: { measured: boolean; passed?: number; total: number; stable?: number; repeat?: number } }
type RecordedResult = { id: string; area?: string; ok: boolean; reply?: string };
interface RunFile { at: string; commit?: string; offline: Summary; live: { measured: boolean; total: number; passed?: number; stable?: number; repeat?: number; results?: RecordedResult[]; rounds?: RecordedResult[][] } }

export function commitOf(cwd: string): string {
  if (process.env.GIT_COMMIT) return process.env.GIT_COMMIT.slice(0, 12);
  try { return execSync("git rev-parse --short=12 HEAD", { cwd, stdio: ["ignore", "pipe", "ignore"] }).toString().trim() || "unknown"; } catch { return "unknown"; }
}

const indexPath = (dir: string) => path.join(dir, "history.json");
export function readHistory(dir: string): HistoryLine[] {
  try { const v = JSON.parse(readFileSync(indexPath(dir), "utf8")); return Array.isArray(v) ? v : []; } catch { return []; }
}

/** Keeps a run with its commit; returns the file written. Never overwrites an earlier run. */
export function saveRun(dir: string, out: RunFile): string {
  mkdirSync(dir, { recursive: true });
  const stamp = out.at.replace(/[:.]/g, "-");
  let file = `run-${stamp}-${out.commit ?? "unknown"}.json`;
  for (let i = 2; existsSync(path.join(dir, file)); i++) file = `run-${stamp}-${out.commit ?? "unknown"}-${i}.json`;
  writeFileSync(path.join(dir, file), JSON.stringify(out, null, 2) + "\n");
  const line: HistoryLine = {
    at: out.at, commit: out.commit ?? "unknown", file,
    offline: { passed: out.offline.passed, total: out.offline.total },
    live: { measured: out.live.measured, total: out.live.total, ...(out.live.measured ? { passed: out.live.passed, stable: out.live.stable, repeat: out.live.repeat } : {}) },
  };
  writeFileSync(indexPath(dir), JSON.stringify([...readHistory(dir), line], null, 2) + "\n");
  return file;
}

const pct = (p: number, t: number) => `${t ? ((100 * p) / t).toFixed(1) : "0.0"} %`;
export function historyText(lines: HistoryLine[]): string {
  if (!lines.length) return "Aucune mesure gardée (lancer avec --save).";
  return ["date                 commit        hors ligne           réel", ...lines.map((l) =>
    `${l.at.slice(0, 19).replace("T", " ")}  ${l.commit.padEnd(12)}  ${`${l.offline.passed}/${l.offline.total}`.padEnd(9)} ${pct(l.offline.passed, l.offline.total).padEnd(9)}  ${l.live.measured ? `${(l.live.repeat ?? 1) > 1 ? l.live.stable ?? "?" : l.live.passed}/${l.live.total}${l.live.repeat ? ` (stable ${l.live.stable ?? "?"}/${l.live.total} sur ${l.live.repeat} essais)` : ""}` : "non mesuré"}`)].join("\n");
}

export interface Comparison { before: string; after: string; offline: { before: number; after: number; total: [number, number] }; probes: { probe: string; before: string; after: string; delta: number }[]; fixed: string[]; broken: string[] }
export function compareRuns(a: RunFile, b: RunFile, names: [string, string] = ["a", "b"]): Comparison {
  const failA = new Set(a.offline.failures.map((f) => f.id)), failB = new Set(b.offline.failures.map((f) => f.id));
  const probes = [...new Set([...Object.keys(a.offline.byProbe), ...Object.keys(b.offline.byProbe)])].sort().map((p) => {
    const x = a.offline.byProbe[p] ?? { passed: 0, total: 0 }, y = b.offline.byProbe[p] ?? { passed: 0, total: 0 };
    return { probe: p, before: `${x.passed}/${x.total}`, after: `${y.passed}/${y.total}`, delta: y.passed - x.passed };
  });
  return {
    before: names[0], after: names[1], offline: { before: a.offline.passed, after: b.offline.passed, total: [a.offline.total, b.offline.total] }, probes,
    fixed: [...failA].filter((id) => !failB.has(id)).sort(), broken: [...failB].filter((id) => !failA.has(id)).sort(),
  };
}
export function comparisonText(c: Comparison): string {
  return [`${c.before} → ${c.after}`, `Hors ligne : ${c.offline.before}/${c.offline.total[0]} → ${c.offline.after}/${c.offline.total[1]}`,
    ...c.probes.filter((p) => p.delta !== 0).map((p) => `  ${p.probe.padEnd(22)} ${p.before} → ${p.after} (${p.delta > 0 ? "+" : ""}${p.delta})`),
    `Corrigés (${c.fixed.length}) : ${c.fixed.join(", ") || "—"}`, `Cassés (${c.broken.length}) : ${c.broken.join(", ") || "—"}`].join("\n");
}

/** One CSV line → cells (double quotes, doubled quotes inside). */
export function csvRows(text: string): string[][] {
  const rows: string[][] = []; let row: string[] = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) { if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') quoted = false; else cell += ch; continue; }
    if (ch === '"') quoted = true; else if (ch === ",") { row.push(cell); cell = ""; } else if (ch === "\n" || ch === "\r") { if (ch === "\r" && text[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; } else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim()));
}

export interface GrokReport { scored: number; unscored: number; areas: { area: string; sklubot: string; grok: string }[]; rows: { id: string; area: string; sklubot: "ok" | "échec" | "non mesuré"; grok: "ok" | "échec" | "non noté" }[] }
/** The filled Grok Bot sheet against a live SKLUBOT run. A blank verdict stays « non noté », never a pass. */
export function grokReport(sheet: string, run: RunFile): GrokReport {
  const [head, ...body] = csvRows(sheet);
  const col = (name: string) => head.findIndex((h) => h.trim().toLowerCase().startsWith(name));
  const iId = col("id"), iArea = col("area"), iPass = col("grok_pass");
  const repeat = run.live.repeat ?? 1;
  // Old repeated run files stored first-round verdicts in results; reconstruct from raw rounds instead.
  // Never score a missing or ambiguous observation, even if a stale summary says it passed.
  const verdict = (id: string) => {
    if (run.live.measured !== true) return "non mesuré";
    const attempts = recordedAttempts(id, repeat === 1 ? [run.live.results ?? []] : run.live.rounds, repeat);
    return attempts ? attempts.every(r => r.ok) ? "ok" : "échec" : "non mesuré";
  };
  const rows = body.map((r) => {
    const v = (r[iPass] ?? "").trim();
    return { id: r[iId], area: r[iArea] ?? "-", sklubot: verdict(r[iId]) as GrokReport["rows"][number]["sklubot"], grok: (v === "1" ? "ok" : v === "0" ? "échec" : "non noté") as GrokReport["rows"][number]["grok"] };
  });
  const areas = [...new Set(rows.map((r) => r.area))].sort().map((area) => {
    const of = rows.filter((r) => r.area === area);
    const s = of.filter((r) => r.sklubot !== "non mesuré"), g = of.filter((r) => r.grok !== "non noté");
    return { area, sklubot: `${s.filter((r) => r.sklubot === "ok").length}/${s.length}`, grok: `${g.filter((r) => r.grok === "ok").length}/${g.length}` };
  });
  return { scored: rows.filter((r) => r.grok !== "non noté").length, unscored: rows.filter((r) => r.grok === "non noté").length, areas, rows };
}
export function grokMarkdown(r: GrokReport, at: string, commit: string): string {
  return [`# Comparaison SKLUBOT / Grok Bot — ${at.slice(0, 10)} (${commit})`, "",
    "Mêmes questions, réponses notées. Aucun raisonnement interne n'est demandé ni reproduit. Une case vide reste « non noté ».", "",
    `Scénarios notés pour Grok Bot : ${r.scored} · non notés : ${r.unscored}`, "", "| Domaine | SKLUBOT | Grok Bot |", "| --- | --- | --- |",
    ...r.areas.map((a) => `| ${a.area} | ${a.sklubot} | ${a.grok} |`), "", "| Scénario | Domaine | SKLUBOT | Grok Bot |", "| --- | --- | --- | --- |",
    ...r.rows.map((x) => `| ${x.id} | ${x.area} | ${x.sklubot} | ${x.grok} |`), ""].join("\n");
}
