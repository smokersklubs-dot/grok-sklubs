#!/usr/bin/env node
// muse-cli — parler aux modèles Muse de Meta depuis le terminal, via la Meta Model API.
//
// Vérité importante : ce CLI ne se connecte PAS à l'assistant personnel Muse ni à un
// abonnement Muse. Il appelle la Meta Model API publique (dev.meta.ai), payée au token
// avec ta propre clé. Sans clé, il ne peut rien appeler : voir `muse-cli etat`.
//
// La clé est lue dans l'environnement (MODEL_API_KEY), jamais dans le code, jamais affichée.
// Documentation lue le 2026-12-28 : https://dev.meta.ai/docs/coding-agents
//   base https://api.meta.ai/v1 · POST /chat/completions (OpenAI-compatible, streaming)
//   Authorization: Bearer $MODEL_API_KEY · modèles muse-wonder-1.0 / muse-spark-1.3
import { createInterface } from "node:readline";

export const BASE_DEFAUT = "https://api.meta.ai/v1";
export const MODELE_DEFAUT = "muse-spark-1.3";

/** Prix officiels lus le 2026-12-28, en $ par million de tokens : [entrée, sortie, entrée cachée]. */
export const PRIX = {
  "muse-wonder-1.0": [4, 20, 0.2],
  "muse-spark-1.3": [1.25, 4.25, 0.15],
};
export const MODELES = [
  { id: "muse-wonder-1.0", nom: "Muse Wonder", note: "le plus capable, pour les missions longues et difficiles" },
  { id: "muse-spark-1.3", nom: "Muse Spark 1.3", note: "rapide et moins cher, pour le quotidien (défaut)" },
];
/** Niveau de réflexion en mots simples → reasoning_effort de l'API (Chat Completions : minimal → xhigh). */
export const REFLEXION = { leger: "low", moyen: "medium", pousse: "high", max: "xhigh" };

export const coutEstime = (modele, usage) => {
  const p = PRIX[modele];
  if (!p || !usage) return null;
  const entree = usage.prompt_tokens ?? 0;
  const cache = usage.prompt_tokens_details?.cached_tokens ?? 0;
  const sortie = usage.completion_tokens ?? 0;
  return (Math.max(0, entree - cache) * p[0] + sortie * p[1] + cache * p[2]) / 1_000_000;
};

const base = () => (process.env.MUSE_BASE_URL || BASE_DEFAUT).replace(/\/+$/, "");
const cle = () => process.env.MODEL_API_KEY?.trim() || null;

export function messageSansCle() {
  return [
    "Pas de clé Meta Model API : je ne peux appeler aucun modèle Muse.",
    "",
    "Ce CLI ne passe pas par ton abonnement Muse (l'assistant personnel n'a pas d'API publique).",
    "Il utilise la Meta Model API, payée au token avec ta propre clé :",
    "  1. Va sur https://dev.meta.ai, connecte-toi, ouvre le tableau de bord Model API.",
    "  2. Onglet « API keys » → « Create API key », copie la clé (affichée une seule fois).",
    "  3. Mets-la dans l'environnement, jamais dans le code ni dans un chat :",
    "       export MODEL_API_KEY=\"ta-cle\"",
    "  4. Relance : muse-cli chat \"Bonjour\"",
    "",
    "Sans clé et sans payer, ton repli gratuit reste ton Qwen local",
    "(dans Sklubot : « Qwen (serveur privé) » ; en direct : ollama run qwen3:8b).",
  ].join("\n");
}

function erreurFr(status, detail) {
  const d = (detail || "").slice(0, 300);
  if (status === 401 || status === 403) return `Clé refusée par Meta (HTTP ${status}). Vérifie MODEL_API_KEY sur dev.meta.ai (clé révoquée, copiée incomplète, ou facturation pas activée). Détail : ${d}`;
  if (status === 404) return `Modèle ou adresse introuvable (HTTP 404). Vérifie le nom du modèle avec « muse-cli modeles ». Détail : ${d}`;
  if (status === 429) return `Trop de demandes d'un coup (HTTP 429) ou quota atteint. Attends un peu, puis réessaie. Détail : ${d}`;
  if (status >= 500) return `Meta a un problème de son côté (HTTP ${status}). Réessaie dans quelques minutes. Détail : ${d}`;
  return `La Meta Model API a refusé la demande (HTTP ${status}). Détail : ${d}`;
}

/** Un tour de conversation en streaming. Renvoie { texte, usage }. fetchFn injectable pour les tests. */
export async function discuter({ messages, modele = MODELE_DEFAUT, reflexion = "moyen", surTexte = () => {}, fetchFn = fetch }) {
  const k = cle();
  if (!k) throw new Error(messageSansCle());
  const effort = REFLEXION[reflexion] ?? "medium";
  let res;
  try {
    res = await fetchFn(`${base()}/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${k}` },
      body: JSON.stringify({ model: modele, messages, stream: true, stream_options: { include_usage: true }, reasoning_effort: effort }),
    });
  } catch (err) {
    throw new Error(`Impossible de joindre la Meta Model API (${base()}) : ${err?.message ?? err}. Vérifie ta connexion internet, puis réessaie.`);
  }
  if (!res.ok) throw new Error(erreurFr(res.status, await res.text().catch(() => "")));
  let texte = "", usage = null, reste = "";
  const decoder = new TextDecoder();
  for await (const morceau of res.body) {
    reste += decoder.decode(morceau, { stream: true });
    const lignes = reste.split("\n");
    reste = lignes.pop() ?? "";
    for (const ligne of lignes) {
      const l = ligne.trim();
      if (!l.startsWith("data:")) continue;
      const data = l.slice(5).trim();
      if (data === "[DONE]") continue;
      let json;
      try { json = JSON.parse(data); } catch { continue; }
      const delta = json.choices?.[0]?.delta?.content;
      if (delta) { texte += delta; surTexte(delta); }
      if (json.usage) usage = json.usage;
    }
  }
  return { texte, usage };
}

export function ligneCout(modele, usage) {
  if (!usage) return "Tokens : non renvoyés par l'API pour cet appel.";
  const c = coutEstime(modele, usage);
  const t = `Tokens : ${usage.prompt_tokens ?? "?"} en entrée, ${usage.completion_tokens ?? "?"} en sortie`;
  return c === null ? `${t} · coût inconnu (prix de ${modele} non tarifé ici)` : `${t} · coût estimé : ${c.toFixed(4)} $`;
}

async function etat() {
  const modele = process.env.MUSE_MODELE || MODELE_DEFAUT;
  console.log(`Adresse API : ${base()}`);
  console.log(`Modèle par défaut : ${modele}`);
  if (!cle()) { console.log("Clé MODEL_API_KEY : absente\n"); console.log(messageSansCle()); return 1; }
  console.log("Clé MODEL_API_KEY : présente (valeur jamais affichée)");
  try {
    const res = await fetch(`${base()}/models`, { headers: { authorization: `Bearer ${cle()}` } });
    console.log(res.ok ? "Connexion : OK, Meta répond et accepte la clé." : `Connexion : Meta répond mais refuse (HTTP ${res.status}).`);
    return res.ok ? 0 : 1;
  } catch (err) {
    console.log(`Connexion : impossible de joindre Meta (${err?.message ?? err}).`);
    return 1;
  }
}

function modeles() {
  console.log("Modèles Muse sur la Meta Model API (prix par million de tokens, lus le 2026-12-28) :\n");
  for (const m of MODELES) {
    const p = PRIX[m.id];
    console.log(`  ${m.id} — ${m.nom} : ${m.note}`);
    console.log(`      entrée ${p[0]} $ · sortie ${p[1]} $ · entrée cachée ${p[2]} $`);
  }
  console.log("\nChoix : muse-cli chat --modele muse-wonder-1.0 \"ta question\"");
  console.log("Réflexion : --reflexion leger|moyen|pousse|max (plus il réfléchit, plus c'est lent et cher).");
  return 0;
}

const AIDE = `muse-cli — parler aux modèles Muse de Meta (Meta Model API, payée au token)

  muse-cli chat "ta question"        une question, réponse en streaming
  muse-cli                            conversation interactive (Ctrl+C pour sortir)
  muse-cli etat                       connexion, modèle, clé présente ou non
  muse-cli modeles                    modèles et prix

Options : --modele <id> · --reflexion leger|moyen|pousse|max
Clé : variable d'environnement MODEL_API_KEY (créée sur https://dev.meta.ai).
Sans clé : aucun appel, message clair, repli Qwen local gratuit.`;

function options(args) {
  const o = { modele: process.env.MUSE_MODELE || MODELE_DEFAUT, reflexion: "moyen", reste: [] };
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--modele") o.modele = args[++i];
    else if (args[i] === "--reflexion") o.reflexion = args[++i];
    else o.reste.push(args[i]);
  }
  return o;
}

async function unTour(messages, o) {
  const { texte, usage } = await discuter({ messages, modele: o.modele, reflexion: o.reflexion, surTexte: (d) => process.stdout.write(d) });
  process.stdout.write("\n");
  console.error(ligneCout(o.modele, usage));
  return texte;
}

export async function main(argv = process.argv.slice(2)) {
  const [cmd, ...args] = argv;
  try {
    if (cmd === "aide" || cmd === "--help" || cmd === "-h") { console.log(AIDE); return 0; }
    if (cmd === "etat") return await etat();
    if (cmd === "modeles") return modeles();
    if (cmd === "chat") {
      const o = options(args);
      const question = o.reste.join(" ").trim();
      if (!question) { console.error("Il manque la question. Exemple : muse-cli chat \"Bonjour\""); return 1; }
      await unTour([{ role: "user", content: question }], o);
      return 0;
    }
    // Interactif : aucun argument, ou « interactif ».
    const o = options(cmd === "interactif" ? args : argv);
    if (!cle()) { console.log(messageSansCle()); return 1; }
    console.log(`Conversation avec ${o.modele} (réflexion : ${o.reflexion}). Ctrl+C pour sortir.\n`);
    const rl = createInterface({ input: process.stdin, output: process.stdout, prompt: "Toi : " });
    const messages = [];
    rl.prompt();
    for await (const ligne of rl) {
      const q = ligne.trim();
      if (!q) { rl.prompt(); continue; }
      messages.push({ role: "user", content: q });
      process.stdout.write("Muse : ");
      const texte = await unTour(messages, o);
      messages.push({ role: "assistant", content: texte });
      rl.prompt();
    }
    return 0;
  } catch (err) {
    console.error(err?.message ?? String(err));
    return 1;
  }
}

if (import.meta.url === `file://${process.argv[1]}`) process.exit(await main());
