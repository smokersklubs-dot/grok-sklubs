/**
 * Tripo generation from the command line (same rules as the server: tripo/service.ts).
 *
 *   npm run tripo -w server -- --character boule-01                      # simulation: estimate only
 *   npm run tripo -w server -- --character boule-01 --confirm            # simulation: full flow, placeholder GLB
 *   TRIPO_API_KEY=… npm run tripo -w server -- --real --character boule-01 --max-credits 75 --confirm
 *
 * Simulation is the default (no network, no credits). --real needs TRIPO_API_KEY in the environment (never on the
 * command line), --max-credits and --confirm. Without --confirm only the estimate (and, in real mode, the free balance
 * query) is done. --retry asks for a "nouvelle tentative" of a request that already ran (it is paid again).
 * Views: tools/character-lab/tripo/<character>/views/{front,left,back,right}.png. Outputs and the ledger:
 * tools/character-lab/tripo/out/ (git-ignored). Preset: costs.ts BOULE_PRESET (H3.5, detailed, extreme, PBR).
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
import { realTripoApi, simulatedTripoApi, type TripoApi } from "./client.js";
import { BOULE_PRESET, TRIPO_DOCS } from "./costs.js";
import { createTripoService, jsonFileStore, POLLED, TripoRefusal } from "./service.js";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const LAB = path.join(REPO, "tools", "character-lab", "tripo");

function args(argv: string[]) {
  const out: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) continue;
    const k = a.slice(2), next = argv[i + 1];
    if (next !== undefined && !next.startsWith("--")) { out[k] = next; i++; } else out[k] = true;
  }
  return out;
}

async function main() {
  const a = args(process.argv.slice(2));
  if (a.help) { console.log(readFileSync(fileURLToPath(import.meta.url), "utf8").split("*/")[0]); return; }
  const real = a.real === true || process.env.TRIPO_MODE === "real";
  const character = String(a.character ?? "boule-01");
  const key = (process.env.TRIPO_API_KEY ?? "").trim();
  if (typeof a.key === "string" || typeof a["api-key"] === "string") throw new TripoRefusal("La clé ne se passe jamais en argument (elle resterait dans l'historique du terminal).", "Utilise la variable d'environnement TRIPO_API_KEY.");
  const maxCredits = a["max-credits"] === undefined ? undefined : Number(a["max-credits"]);
  if (real) {
    if (!key) throw new TripoRefusal("Tripo non configuré : TRIPO_API_KEY manque.", "Exporte TRIPO_API_KEY dans ce terminal (sans la coller dans un fichier versionné), ou reste en simulation.");
    if (maxCredits === undefined || !Number.isFinite(maxCredits) || maxCredits <= 0) throw new TripoRefusal("--max-credits est obligatoire en mode réel.", "Ajoute par exemple --max-credits 75 (Boule 01 cible = 75 crédits, 0,75 $).");
  }
  const params = typeof a.params === "string" ? JSON.parse(readFileSync(a.params, "utf8")) : BOULE_PRESET;
  const sim = simulatedTripoApi();
  const api: TripoApi = real ? realTripoApi(key) : sim;
  const outDir = path.join(LAB, "out");
  const svc = createTripoService(jsonFileStore(path.join(outDir, real ? "ledger-real.json" : "ledger-simulation.json")), () => api, {
    mode: real ? "real" : "simulation",
    maxCreditsPerRun: maxCredits ?? Number(process.env.TRIPO_MAX_CREDITS_PER_RUN ?? 75),
    maxCreditsTotal: Number(process.env.TRIPO_MAX_CREDITS_TOTAL ?? 300),
    outDir, viewsDir: LAB,
  });
  if (typeof a.resume === "string") return follow(svc, await svc.poll(a.resume, true), real, a);
  console.log(real ? "MODE RÉEL — des crédits Tripo seront dépensés après confirmation." : "SIMULATION — aucun appel réseau, aucun crédit (GLB de remplacement).");
  const p = await svc.prepare({ character, params, maxCredits, retry: a.retry === true });
  console.log(`Personnage : ${character} (tentative ${p.task.attempt})`);
  console.log(`Vues : ${p.task.inputs.map((v) => v.view).join(", ")}`);
  console.log(`Paramètres : ${JSON.stringify(p.task.params)}`);
  console.log(`Estimation : ${p.estimate.detail} (${p.estimate.usd ?? "?"} $)`);
  if (p.balance) console.log(`Solde${p.balance.simulated ? " (simulé)" : ""} : ${p.balance.balance} crédits (gelés : ${p.balance.frozen})`);
  console.log(`Crédits déjà engagés : ${p.spentCredits} / plafond total ${svc.cfg.maxCreditsTotal} ; plafond par génération ${svc.cfg.maxCreditsPerRun}`);
  if (a.confirm !== true) { console.log("\nRien n'est lancé. Relance la même commande avec --confirm pour lancer la génération."); return; }
  const t = await svc.confirm(p.task.id, p.confirmToken);
  console.log(`Lancée : tâche Tripo ${t.tripoTaskId}`);
  await follow(svc, t, real, a);
}

async function follow(svc: ReturnType<typeof createTripoService>, t: Awaited<ReturnType<ReturnType<typeof createTripoService>["poll"]>>, real: boolean, a: Record<string, string | boolean>) {
  const deadline = Date.now() + Number(a["timeout-min"] ?? 45) * 60_000;
  while ((POLLED.has(t.state) || (t.state === "success" && !t.files.model && !t.downloadError)) && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, real ? Math.max(3000, t.nextPollAt - Date.now()) : 200));
    t = await svc.poll(t.id, true);
    console.log(`… ${t.state} ${t.progress} %${t.errorMessage ? ` (${t.errorMessage})` : ""}`);
  }
  console.log(`\nÉtat final : ${t.state}`);
  if (t.creditsConsumed !== null) console.log(`Crédits consommés : ${t.creditsConsumed}${t.costAmount !== null ? ` (${t.costAmount} $)` : ""}`);
  for (const [k, f] of Object.entries(t.files)) console.log(`${k} : ${f}`);
  if (t.remedy) console.log(`À faire : ${t.remedy}`);
  if (POLLED.has(t.state)) console.log(`Toujours en cours : reprends le suivi avec --resume ${t.id}${real ? " --real" : ""} (aucune nouvelle dépense).`);
  console.log(`Documentation : ${TRIPO_DOCS.multiview}`);
}

main().catch((err) => {
  if (err instanceof TripoRefusal) { console.error(`Refusé : ${err.message}\nÀ faire : ${err.remedy}`); if (err.extra.existing) console.error(`Tâche existante : ${(err.extra.existing as { id: string }).id}`); }
  else console.error(`Erreur : ${(err as Error).message}${(err as { remedy?: string }).remedy ? `\nÀ faire : ${(err as { remedy?: string }).remedy}` : ""}`);
  process.exit(1);
});
