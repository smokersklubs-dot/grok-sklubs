// Garde : « dans la conversation, une décision se prend sur place » (AGENTS.md, Actions dans la conversation).
//
// Un bouton affiché dans le fil (carte, notice) qui demande une décision — valider, accepter, refuser, ignorer, choisir —
// agit sur place. Seule une configuration impossible à faire dans la conversation (clé API, paiement, mot de passe,
// compte à relier) peut ouvrir Réglages ou les réglages d'un bot, et son libellé le dit.
//
// Ce test compte chaque saut vers Réglages :
//  - côté web, les appels openAppSettings( et openBotSettings( dans tout fichier atteignable depuis
//    src/components/Transcript.tsx (le fil de la conversation) ;
//  - côté serveur, les notices ajoutées au fil (rows.append) avec une action { kind: "settings" }.
// Chaque saut doit figurer ci-dessous avec sa raison. Un saut nouveau fait échouer le test : faire l'action sur place,
// ou, si c'est vraiment une configuration, l'ajouter avec sa raison. Un saut retiré doit aussi être retiré d'ici.
// Les décisions qui ouvrent encore Réglages sont une dette connue (DECISIONS_A_CORRIGER) : la liste ne peut que diminuer.
//
//   npm test -w web
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

const web = join(dirname(fileURLToPath(import.meta.url)), "..");
const server = join(web, "..", "server", "src");

/** Configurations : le bouton mène là où la chose se règle, et ne peut pas se faire dans le fil. */
const WEB_CONFIG = {
  "src/components/Transcript.tsx": { app: 1, bot: 1, why: "app : rend les notices du serveur (liste SERVER ci-dessous) ; bot : « Vérifier le moteur » ouvre la connexion du moteur du bot" },
  "src/components/Hosted.tsx": { app: 10, bot: 0, why: "abonnement, crédits, clé personnelle, cerveau, administration du service : paiement ou clé à saisir" },
  "src/components/AiAccounts.tsx": { app: 1, bot: 0, why: "« Autre clé » : saisir une clé API" },
  "src/components/Incidents.tsx": { app: 1, bot: 1, why: "app : « Relier un compte » (abonnement ou clé à saisir) ; bot : « Changer de modèle » ouvre le menu au-dessus de la zone de saisie, et ne mène aux réglages du bot que si la conversation n'a pas ce menu (bot partagé)" },
  "src/components/UsageCaps.tsx": { app: 0, bot: 1, why: "« Changer de modèle » ouvre le menu au-dessus de la zone de saisie ; réglages du bot seulement si la conversation n'a pas ce menu (bot partagé)" },
  "src/components/Passkeys.tsx": { app: 1, bot: 0, why: "changer le mot de passe après une connexion inconnue" },
  "src/components/RecruitCard.tsx": { app: 1, bot: 0, why: "limite du forfait atteinte : changer d'abonnement" },
  "src/components/StepGuide.tsx": { app: 1, bot: 0, why: "étape d'un guide de configuration qui nomme sa section" },
  "src/components/SkillScan.tsx": { app: 0, bot: 1, why: "ouvrir la compétence signalée dans les réglages de son bot pour la modifier" },
};

/** Décisions qui ouvrent encore des réglages : à faire sur place. Retirer l'entrée quand c'est corrigé. */
const DECISIONS_A_CORRIGER = {
  web: {},
  // 22/12/2026 : le fait proposé et le thème proposé se valident (ou s'ignorent) dans le fil (action « proposal »).
  server: {},
};

/** Notices du serveur dans le fil qui ouvrent Réglages, par fichier:section. */
const SERVER_CONFIG = {
  "health.ts:keys": { n: 1, why: "une clé ne marche plus : la corriger" },
  "routinemodelguard.ts:models": { n: 1, why: "les routines n'ont plus de modèle utilisable : en configurer un" },
  "teamfile.ts:connectors": { n: 1, why: "connecteurs d'une équipe importée à relier" },
  "teammdimport.ts:connectors": { n: 1, why: "connecteurs d'une équipe importée à relier" },
  "grokimport.ts:connectors": { n: 1, why: "connecteurs d'un import à relier" },
  "autobackup.ts:account": { n: 1, why: "la sauvegarde automatique échoue : réglage du stockage" },
  "computerhours.ts:usage": { n: 1, why: "plafond d'heures d'ordinateur atteint : le relever" },
  "usagecaps.ts:usage": { n: 2, why: "plafond de dépense atteint : le relever" },
  "providercredit.ts:models": { n: 1, why: "crédit OpenRouter bas : recharger ou changer de clé" },
  "openrouter.ts:models": { n: 1, why: "crédit OpenRouter épuisé : recharger ou changer de clé" },
  "botcarework.ts:team": { n: 1, why: "capacité manquante notée : rien n'est installé, l'équipe décide dans Réglages → Équipe" },
};

function reachable(start) {
  const seen = new Set();
  const stack = [start];
  while (stack.length) {
    const file = stack.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    const src = readFileSync(file, "utf8");
    for (const m of src.matchAll(/(?:import|export)[^"';]*?from\s+["'](\.{1,2}\/[^"']+)["']|import\(\s*["'](\.{1,2}\/[^"']+)["']\s*\)/g)) {
      const base = resolve(dirname(file), m[1] ?? m[2]);
      const found = [base, `${base}.tsx`, `${base}.ts`, `${base}/index.tsx`, `${base}/index.ts`].find((c) => /\.tsx?$/.test(c) && existsSync(c));
      if (found) stack.push(found);
    }
  }
  return seen;
}

function webJumps() {
  const out = {};
  for (const file of reachable(join(web, "src/components/Transcript.tsx"))) {
    const rel = relative(web, file).split("\\").join("/");
    if (rel === "src/store.ts") continue; // where the actions are defined
    const src = readFileSync(file, "utf8");
    const app = (src.match(/openAppSettings\(/g) ?? []).length, bot = (src.match(/openBotSettings\(/g) ?? []).length;
    if (app || bot) out[rel] = { app, bot };
  }
  return out;
}

/** The text of each `rows.append(…)` call, read to its matching parenthesis; strings, templates and comments are skipped. */
function appendCalls(src) {
  const calls = [];
  for (let at = src.indexOf("rows.append("); at !== -1; at = src.indexOf("rows.append(", at + 1)) {
    let depth = 0, i = at + "rows.append".length, quote = null;
    for (; i < src.length; i++) {
      const ch = src[i];
      if (quote) { if (ch === "\\") i++; else if (ch === quote) quote = null; continue; }
      if (ch === '"' || ch === "'" || ch === "`") { quote = ch; continue; }
      if (ch === "/" && src[i + 1] === "/") { i = src.indexOf("\n", i); if (i === -1) break; continue; }
      if (ch === "/" && src[i + 1] === "*") { i = src.indexOf("*/", i + 2) + 1; if (i === 0) break; continue; }
      if (ch === "(") depth++;
      else if (ch === ")" && --depth === 0) break;
    }
    calls.push(src.slice(at, i + 1));
  }
  return calls;
}

function serverJumps() {
  const out = {};
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) { walk(path); continue; }
      if (!/\.ts$/.test(name) || /\.d\.ts$/.test(name)) continue;
      const src = readFileSync(path, "utf8");
      // A row appended to the conversation whose action opens Réglages: the whole call, up to its closing parenthesis.
      for (const call of appendCalls(src)) {
        for (const m of call.matchAll(/\{\s*kind:\s*"settings"(?:\s+as\s+const)?,\s*section:\s*"([a-z-]+)"/g)) {
          const key = `${relative(server, path).split("\\").join("/")}:${m[1]}`;
          out[key] = (out[key] ?? 0) + 1;
        }
      }
    }
  };
  walk(server);
  return out;
}

test("the conversation's buttons open Réglages only for a listed configuration, never for a new decision", () => {
  const found = webJumps();
  const expected = {};
  for (const [file, { app, bot }] of Object.entries(WEB_CONFIG)) expected[file] = { app, bot };
  for (const [file, { bot }] of Object.entries(DECISIONS_A_CORRIGER.web)) {
    expected[file] = { app: expected[file]?.app ?? 0, bot: (expected[file]?.bot ?? 0) + bot };
  }
  for (const [file, n] of Object.entries(found)) {
    assert.ok(expected[file], `${file} ouvre Réglages depuis la conversation (${JSON.stringify(n)}). Une décision se prend sur place ; une configuration s'ajoute à WEB_CONFIG avec sa raison.`);
    assert.ok(n.app <= expected[file].app && n.bot <= expected[file].bot, `${file} : nouveau saut vers Réglages (${JSON.stringify(n)} pour ${JSON.stringify(expected[file])} attendus). Faire l'action sur place, ou justifier la configuration dans WEB_CONFIG.`);
    assert.deepEqual(n, expected[file], `${file} : un saut a été retiré (${JSON.stringify(n)}) ; mettre la liste à jour (et retirer la dette si c'en était une).`);
  }
  for (const file of Object.keys(expected)) assert.ok(found[file], `${file} n'ouvre plus Réglages depuis la conversation : le retirer de la liste.`);
});

test("the server's conversation notices open Réglages only for a listed configuration", () => {
  const found = serverJumps();
  const expected = Object.fromEntries([...Object.entries(SERVER_CONFIG), ...Object.entries(DECISIONS_A_CORRIGER.server)].map(([k, { n }]) => [k, n]));
  for (const [key, n] of Object.entries(found)) {
    assert.ok(expected[key], `${key} : une notice du fil ouvre Réglages. Une décision se prend sur place ; une configuration s'ajoute à SERVER_CONFIG avec sa raison.`);
    assert.ok(n <= expected[key], `${key} : ${n} notices pour ${expected[key]} attendues. Faire l'action sur place, ou justifier la configuration.`);
    assert.equal(n, expected[key], `${key} : une notice a été retirée ; mettre la liste à jour.`);
  }
  for (const key of Object.keys(expected)) assert.ok(found[key], `${key} n'existe plus : le retirer de la liste.`);
});

test("the guard's own scanners see the known cases (so a broken pattern cannot pass silently)", () => {
  assert.ok(webJumps()["src/components/Hosted.tsx"], "the web scan must find Hosted.tsx");
  assert.ok(serverJumps()["usagecaps.ts:usage"], "the server scan must find usagecaps.ts");
  // The claims card under a reply validates in place (scripts/claims-card-inline.test.mjs): it must stay out of the list.
  assert.equal(webJumps()["src/components/ValidatedFacts.tsx"], undefined);
});
