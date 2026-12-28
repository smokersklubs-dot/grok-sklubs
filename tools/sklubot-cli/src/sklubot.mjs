#!/usr/bin/env node
// sklubot-cli — le CLI de Bernard pour Sklubot, dans l'esprit de Claude Code et Codex.
// Terminal → sklubot-cli → son Sklubot → cerveau choisi (Qwen local gratuit ou API).
// Aucun crédit d'abonnement extérieur : ce sont SES cerveaux, SES clés, SON serveur.
import { createInterface } from "node:readline";
import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { loadConfig, saveConfig, activeProfile, maskKey, sessionsDir } from "./config.mjs";
import { makeClient, askAndWait, frenchError } from "./api.mjs";
import { projectMemory, listProject, parseActions, stripActions, runAction } from "./project.mjs";

const [, , command, ...rest] = process.argv;
const cwd = process.cwd();
const estimateTokens = (t) => Math.ceil((t || "").length / 4);

function usage() {
  console.log(`sklubot — ton bot Sklubot dans le terminal, comme Claude Code / Codex

  sklubot connexion            relier un bot (adresse + clé, invite masquée)
  sklubot chat "question"      poser une question, réponse affichée
  sklubot                      mode interactif (dans ton dossier de projet)
  sklubot reprendre            reprendre la dernière session de ce dossier
  sklubot etat                 connexion, bot, permissions, session
  sklubot bots                 tes profils (un par bot)
  sklubot tache "objectif"     donner un objectif au bot
  sklubot messages             relire la discussion
  sklubot pause | reprendre-bot  mettre le bot en pause / le relancer
  sklubot aide                 cette aide

Dans le mode interactif : /aide /etat /modele /reflexion /cout /bot /projet /quitter
Variables : SKLUBOT_URL, SKLUBOT_KEY (gagnent sur le fichier de config).`);
}

function promptHidden(question) {
  return new Promise((res) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    const onData = (c) => { if (!["\n", "\r", "\u0004"].includes(c.toString())) process.stdout.write("*"); };
    process.stdin.on("data", onData);
    rl.question(question, (answer) => { process.stdin.off("data", onData); rl.close(); process.stdout.write("\n"); res(answer.trim()); });
  });
}
const promptLine = (q) => new Promise((res) => {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  rl.question(q, (a) => { rl.close(); res(a.trim()); });
});

async function connexion() {
  const cfg = loadConfig();
  console.log("Relier un bot Sklubot à ce terminal.");
  console.log("La clé se crée dans l'application : Réglages du bot → Accès API → Nouvelle clé (Lire + Écrire, + Tâches si tu veux).");
  const name = (await promptLine("Nom du profil (ex. le nom du bot) : ")) || "principal";
  const url = (await promptLine("Adresse de ton Sklubot (ex. https://sklubot.sklubs.fr) : ")).replace(/\/+$/, "");
  const key = await promptHidden("Clé du bot (sk_bot_…, masquée) : ");
  if (!url.startsWith("http") || !key.startsWith("sk_bot_")) { console.error("Adresse ou clé invalide. Rien n'a été enregistré."); process.exit(1); }
  const client = makeClient({ url, key });
  try {
    const me = await client.whoami();
    cfg.profiles[name] = { url, key };
    cfg.current = name;
    saveConfig(cfg);
    console.log(`✅ Connecté au bot « ${me.bot.name} » (permissions : ${me.key.scopes.join(", ") || "lecture de l'état"}).`);
    console.log("Lance simplement : sklubot");
  } catch (e) { console.error(`❌ ${frenchError(e)} Rien n'a été enregistré.`); process.exit(1); }
}

function requireProfile(cfg, name) {
  const p = activeProfile(cfg, name);
  if (!p) { console.error("Aucun bot relié. Lance d'abord : sklubot connexion"); process.exit(1); }
  return p;
}

// --- Sessions : reprise par dossier de projet ---
const sessionFile = () => join(sessionsDir(), `${Buffer.from(cwd).toString("base64url")}.json`);
function loadSession() { try { return JSON.parse(readFileSync(sessionFile(), "utf8")); } catch { return { turns: [], tokensIn: 0, tokensOut: 0 }; } }
function saveSession(s) { mkdirSync(sessionsDir(), { recursive: true, mode: 0o700 }); writeFileSync(sessionFile(), JSON.stringify(s, null, 2), { mode: 0o600 }); }

function contextPrefix(cfg, session) {
  const mem = projectMemory(cwd);
  const parts = [
    `[Terminal sklubot-cli, dossier ${cwd}, niveau de réflexion souhaité : ${cfg.reflexion || "moyen"}]`,
    "Tu peux demander des actions locales avec des blocs ```sklubot-action {\"type\":\"read_file\",\"path\":\"…\"}```, " +
    "{\"type\":\"list_files\"}, {\"type\":\"write_file\",\"path\":\"…\",\"content\":\"…\"}, {\"type\":\"run_command\",\"command\":\"…\"}. " +
    "Bernard approuve chaque écriture et chaque commande sensible dans son terminal.",
  ];
  if (mem) parts.push(`Mémoire du projet (${mem.name}) :\n${mem.text}`);
  if (session.turns.length) parts.push(`Session reprise : ${session.turns.length} échanges précédents dans ce dossier.`);
  return parts.join("\n\n");
}

async function oneTurn(client, cfg, session, text, ask) {
  const full = session.turns.length === 0 ? `${contextPrefix(cfg, session)}\n\n${text}` : text;
  session.tokensIn += estimateTokens(full);
  let reply = "";
  let current = full;
  for (let round = 0; round < 6; round++) {
    const t0 = Date.now();
    const state = await askAndWait(client, current, { onTick: (s) => process.stdout.write(`\r⏳ Le bot travaille… ${s} s`) });
    process.stdout.write("\r" + " ".repeat(40) + "\r");
    reply = state.reply || "";
    session.tokensOut += estimateTokens(reply);
    const actions = parseActions(reply);
    const shown = stripActions(reply);
    if (shown) console.log(`\n${shown}\n`);
    console.log(`— ${Math.round((Date.now() - t0) / 1000)} s · ≈ ${estimateTokens(current) + estimateTokens(reply)} tokens (estimation locale)`);
    if (!actions.length) break;
    const results = [];
    for (const a of actions) {
      const r = await runAction(a, { cwd, ask });
      results.push(`Résultat de ${a.type} (${r.ok ? "ok" : "refusé/échec"}) :\n${r.result}`);
    }
    current = `[Résultats des actions locales]\n\n${results.join("\n\n")}`;
  }
  session.turns.push({ at: new Date().toISOString(), text, reply: stripActions(reply).slice(0, 2000) });
  saveSession(session);
  return reply;
}

async function interactive(cfg, profile, { resume = false } = {}) {
  const client = makeClient(profile);
  let me;
  try { me = await client.whoami(); } catch (e) { console.error(`❌ ${frenchError(e)}`); process.exit(1); }
  const session = loadSession();
  if (!resume && session.turns.length) console.log(`Session précédente retrouvée (${session.turns.length} échanges). /nouvelle pour repartir de zéro.`);
  console.log(`\n🤖 ${me.bot.name} — ${profile.url} · réflexion : ${cfg.reflexion || "moyen"} · dossier : ${cwd}`);
  console.log("Écris ta demande, /aide pour les commandes, /quitter pour sortir.\n");
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  // File de lignes : rien ne se perd, même si l'entrée arrive d'un bloc (script, collage).
  const queue = []; const waiters = []; let closed = false;
  rl.on("line", (l) => { const w = waiters.shift(); if (w) w(l); else queue.push(l); });
  rl.on("close", () => { closed = true; while (waiters.length) waiters.shift()("/quitter"); });
  const nextLine = (prompt) => new Promise((res) => {
    process.stdout.write(prompt);
    if (queue.length) return res(queue.shift());
    if (closed) return res("/quitter");
    waiters.push(res);
  });
  const ask = async (q, level) => {
    const a = await nextLine(`${q} [${level === "rouge" ? "oui en toutes lettres / Non" : "o/N"}] `);
    const v = a.trim().toLowerCase();
    return level === "rouge" ? v === "oui" : ["o", "oui", "y", "yes"].includes(v);
  };
  const askLine = () => nextLine("› ");
  for (;;) {
    const line = (await askLine()).trim();
    if (!line) continue;
    if (line === "/quitter" || line === "/exit") break;
    if (line === "/aide") { console.log("/etat connexion et bot · /modele cerveau du bot · /reflexion leger|moyen|pousse|maximum · /cout tokens de la session · /bot <profil> changer de bot · /projet fichiers du dossier · /nouvelle session neuve · /quitter"); continue; }
    if (line === "/etat") { console.log(`Bot : ${me.bot.name} · adresse : ${profile.url} · clé : ${maskKey(profile.key)} (${profile.source}) · permissions : ${me.key.scopes.join(", ")} · en pause : ${me.bot.paused ? "oui" : "non"} · occupé : ${me.bot.busy ? "oui" : "non"}`); continue; }
    if (line === "/modele") { console.log("Le cerveau est celui réglé dans l'application pour ce bot (Qwen local gratuit ou modèle API). L'API d'un bot ne permet pas de le changer depuis le terminal : c'est volontaire, un programme extérieur ne change aucun réglage. Change-le dans Réglages du bot → Modèle."); continue; }
    if (line.startsWith("/reflexion")) {
      const v = line.split(/\s+/)[1];
      if (["leger", "moyen", "pousse", "maximum"].includes(v)) { cfg.reflexion = v; saveConfig(cfg); console.log(`Niveau de réflexion souhaité : ${v} (transmis au bot à chaque nouvelle session).`); }
      else console.log("Usage : /reflexion leger|moyen|pousse|maximum");
      continue;
    }
    if (line === "/cout") { console.log(`Session : ≈ ${session.tokensIn} tokens envoyés, ≈ ${session.tokensOut} reçus (estimation locale, 4 caractères ≈ 1 token). Le coût réel, par modèle, est compté dans Sklubot (Réglages → Usage) ; Qwen local = 0 €.`); continue; }
    if (line === "/projet") { console.log(listProject(cwd).join("\n") || "(dossier vide)"); continue; }
    if (line === "/nouvelle") { session.turns = []; session.tokensIn = 0; session.tokensOut = 0; saveSession(session); console.log("Session neuve."); continue; }
    if (line.startsWith("/bot")) {
      const name = line.split(/\s+/)[1];
      const p = activeProfile(cfg, name);
      if (p && cfg.profiles[name]) { cfg.current = name; saveConfig(cfg); console.log(`Profil « ${name} » actif. Relance sklubot pour discuter avec ce bot.`); }
      else console.log(`Profils : ${Object.keys(cfg.profiles).join(", ") || "aucun"} — usage : /bot <nom>`);
      continue;
    }
    try { await oneTurn(client, cfg, session, line, ask); }
    catch (e) { console.error(`❌ ${frenchError(e)}`); }
  }
  rl.close();
  console.log("À bientôt, Bernard.");
}

async function main() {
  const cfg = loadConfig();
  switch (command) {
    case undefined: return interactive(cfg, requireProfile(cfg));
    case "reprendre": return interactive(cfg, requireProfile(cfg), { resume: true });
    case "connexion": case "login": return connexion();
    case "aide": case "--help": case "-h": case "help": return usage();
    case "bots": {
      const names = Object.keys(cfg.profiles);
      if (!names.length) return console.log("Aucun profil. Lance : sklubot connexion");
      for (const n of names) console.log(`${n === cfg.current ? "●" : "○"} ${n} — ${cfg.profiles[n].url} — clé ${maskKey(cfg.profiles[n].key)}`);
      return;
    }
    case "chat": case "ask": {
      const text = rest.join(" ").trim();
      if (!text) { console.error('Usage : sklubot chat "ta question"'); process.exit(2); }
      const profile = requireProfile(cfg);
      const session = loadSession();
      const ask = async (q, level) => { const a = await promptLine(`${q} [o/N] `); return level === "rouge" ? a.toLowerCase() === "oui" : ["o", "oui"].includes(a.toLowerCase()); };
      try { await oneTurn(makeClient(profile), cfg, session, text, ask); }
      catch (e) { console.error(`❌ ${frenchError(e)}`); process.exit(1); }
      return;
    }
    case "etat": case "whoami": {
      const profile = requireProfile(cfg);
      try {
        const me = await makeClient(profile).whoami();
        const s = loadSession();
        console.log(`Bot : ${me.bot.name}${me.bot.label ? ` (${me.bot.label})` : ""}\nAdresse : ${profile.url}\nClé : ${maskKey(profile.key)} — source : ${profile.source}\nPermissions : ${me.key.scopes.join(", ") || "état seulement"}\nEn pause : ${me.bot.paused ? "oui" : "non"} · Occupé : ${me.bot.busy ? "oui" : "non"} · Attend ton accord : ${me.bot.waitingForOwner ? "oui" : "non"}\nSession de ce dossier : ${s.turns.length} échanges, ≈ ${s.tokensIn + s.tokensOut} tokens`);
      } catch (e) { console.error(`❌ ${frenchError(e)}`); process.exit(1); }
      return;
    }
    case "tache": case "task": {
      const text = rest.join(" ").trim();
      if (!text) { console.error('Usage : sklubot tache "objectif"'); process.exit(2); }
      try { const r = await makeClient(requireProfile(cfg)).task(text); console.log(`Objectif donné : ${r.task.objective} (état : ${r.task.status})`); }
      catch (e) { console.error(`❌ ${frenchError(e)}`); process.exit(1); }
      return;
    }
    case "messages": {
      try { const r = await makeClient(requireProfile(cfg)).messages(0, 30); for (const m of r.messages) console.log(`[${m.seq}] ${m.from} : ${m.text}`); }
      catch (e) { console.error(`❌ ${frenchError(e)}`); process.exit(1); }
      return;
    }
    case "pause": case "reprendre-bot": {
      try { const c = makeClient(requireProfile(cfg)); console.log(command === "pause" ? await c.pause() : await c.resume()); }
      catch (e) { console.error(`❌ ${frenchError(e)}`); process.exit(1); }
      return;
    }
    default: console.error(`Commande inconnue : ${command}`); usage(); process.exit(2);
  }
}

main().catch((e) => { console.error(`❌ ${frenchError(e)}`); process.exit(1); });
