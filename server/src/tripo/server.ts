/**
 * The server's Tripo connector: configuration from the environment, one service, and its polling loop.
 *
 * - TRIPO_API_KEY: the key, read here only (server side). Never sent to the browser, logged, stored or committed.
 * - TRIPO_MODE: "real" to spend real credits; anything else (default) is the offline simulation.
 * - TRIPO_MAX_CREDITS_PER_RUN (default 75 = Boule 01's target) and TRIPO_MAX_CREDITS_TOTAL (default 300).
 * - TRIPO_VIEWS_DIR (default <repo>/tools/character-lab/tripo); downloads go to <DATA_DIR>/tripo.
 */
import path from "node:path";
import { config, ROOT } from "../config.js";
import { realTripoApi, simulatedTripoApi, type TripoApi } from "./client.js";
import { TRIPO_DOCS } from "./costs.js";
import { createTripoService, type TripoService } from "./service.js";
import { sqliteTaskStore } from "./store.js";

const positive = (v: string | undefined, fallback: number) => { const n = Number(v); return v && Number.isFinite(n) && n >= 0 ? n : fallback; };

export function tripoSettings(env: NodeJS.ProcessEnv = process.env) {
  const key = (env.TRIPO_API_KEY ?? "").trim();
  const mode: "simulation" | "real" = env.TRIPO_MODE === "real" ? "real" : "simulation";
  return {
    mode, keyPresent: key.length > 0,
    /** "non configuré" only matters for the real mode: the simulation needs no key. */
    configured: mode === "simulation" || key.length > 0,
    maxCreditsPerRun: positive(env.TRIPO_MAX_CREDITS_PER_RUN, 75),
    maxCreditsTotal: positive(env.TRIPO_MAX_CREDITS_TOTAL, 300),
    viewsDir: path.resolve(env.TRIPO_VIEWS_DIR ?? path.join(ROOT, "tools", "character-lab", "tripo")),
    outDir: path.join(config.dataDir, "tripo"),
  };
}

let service: TripoService | null = null;
let simApi: TripoApi | null = null;
let apiOverride: (() => TripoApi) | null = null;

/** Tests only: replace the API factory (a mocked fetch behind realTripoApi, or a simulation with failures). */
export function setTripoApiForTests(factory: (() => TripoApi) | null) { apiOverride = factory; service = null; }

function currentApi(): TripoApi {
  if (apiOverride) return apiOverride();
  const s = tripoSettings();
  if (s.mode !== "real") return (simApi ??= simulatedTripoApi());
  const key = (process.env.TRIPO_API_KEY ?? "").trim();
  if (!key) throw new Error("Tripo non configuré : TRIPO_API_KEY manque côté serveur.");
  return realTripoApi(key);
}

export function tripoService(): TripoService {
  const s = tripoSettings();
  if (service && service.cfg.mode === s.mode && service.cfg.maxCreditsPerRun === s.maxCreditsPerRun && service.cfg.maxCreditsTotal === s.maxCreditsTotal) return service;
  service = createTripoService(sqliteTaskStore, currentApi, { mode: s.mode, maxCreditsPerRun: s.maxCreditsPerRun, maxCreditsTotal: s.maxCreditsTotal, outDir: s.outDir, viewsDir: s.viewsDir });
  return service;
}

export function tripoStatus() {
  const s = tripoSettings();
  return {
    mode: s.mode, configured: s.configured, keyPresent: s.keyPresent,
    label: s.mode === "simulation" ? "Simulation : aucun appel réseau, aucun crédit." : s.keyPresent ? "Mode réel : chaque génération confirmée dépense des crédits Tripo." : "Non configuré : ajoute TRIPO_API_KEY dans l'environnement du serveur (ou reste en simulation).",
    caps: { perRun: s.maxCreditsPerRun, total: s.maxCreditsTotal }, spentCredits: tripoService().spentCredits(), docs: TRIPO_DOCS,
  };
}

let timer: ReturnType<typeof setInterval> | null = null;
let busy = false;
/** Resumes pending tasks after a restart and polls them every 5 s while any is active. */
export function startTripoWorker() {
  if (timer) return;
  try { const r = tripoService().resume(); if (r.polled || r.interrupted) console.log(`[tripo] reprise : ${r.polled} tâche(s) suivie(s), ${r.interrupted} interrompue(s)`); }
  catch (err) { console.error("[tripo]", (err as Error).message); }
  timer = setInterval(async () => {
    if (busy) return; busy = true;
    try { const svc = tripoService(); if (svc.hasActive()) await svc.tick(); }
    catch (err) { console.error("[tripo]", (err as Error).message); }
    finally { busy = false; }
  }, 5000);
  timer.unref?.();
}
