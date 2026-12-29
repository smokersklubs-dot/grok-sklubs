// Travail dans un dossier de projet, façon Claude Code / Codex.
// Le bot peut demander des actions locales via des blocs ```sklubot-action {json}```.
// Rien ne s'écrit et aucune commande ne tourne sans le oui de Bernard (orange/rouge).
import { readFileSync, writeFileSync, mkdirSync, readdirSync, statSync, existsSync } from "node:fs";
import { join, resolve, relative, dirname } from "node:path";
import { exec } from "node:child_process";
import { classifyCommand, ICON } from "./approvals.mjs";

const SKIP = new Set(["node_modules", ".git", "dist", "build", ".next", "coverage"]);
export const MAX_FILE = 200_000;

export function projectMemory(cwd) {
  for (const name of ["SKLUBOT.md", "CLAUDE.md", "AGENTS.md"]) {
    const p = join(cwd, name);
    if (existsSync(p)) return { name, text: readFileSync(p, "utf8").slice(0, 8000) };
  }
  return null;
}

export function listProject(cwd, depth = 2, prefix = "") {
  const out = [];
  let entries = [];
  try { entries = readdirSync(join(cwd, prefix), { withFileTypes: true }); } catch { return out; }
  for (const e of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (SKIP.has(e.name) || e.name.startsWith(".sklubot")) continue;
    const rel = prefix ? `${prefix}/${e.name}` : e.name;
    out.push(e.isDirectory() ? `${rel}/` : rel);
    if (e.isDirectory() && depth > 1 && out.length < 200) out.push(...listProject(cwd, depth - 1, rel));
    if (out.length >= 200) break;
  }
  return out;
}

/** Un chemin demandé doit rester dans le projet. Jamais d'évasion. */
export function safePath(cwd, p) {
  const abs = resolve(cwd, String(p || ""));
  const rel = relative(cwd, abs);
  if (rel.startsWith("..") || rel === "") return null;
  return abs;
}

export function parseActions(reply) {
  const actions = [];
  const re = /```sklubot-action\s*\n([\s\S]*?)```/g;
  let m;
  while ((m = re.exec(reply || ""))) {
    try { const a = JSON.parse(m[1]); if (a && a.type) actions.push(a); } catch { /* bloc cassé : jamais exécuté */ }
  }
  return actions;
}

export const stripActions = (reply) => (reply || "").replace(/```sklubot-action\s*\n[\s\S]*?```/g, "").trim();

function diffPreview(oldText, newText) {
  const a = (oldText || "").split("\n"), b = (newText || "").split("\n");
  const lines = [];
  for (let i = 0; i < Math.max(a.length, b.length) && lines.length < 40; i++) {
    if (a[i] === b[i]) continue;
    if (a[i] !== undefined) lines.push(`- ${a[i]}`);
    if (b[i] !== undefined) lines.push(`+ ${b[i]}`);
  }
  return lines.join("\n") || "(aucun changement visible)";
}

/** Exécute une action locale après approbation. `ask(question, niveau)` renvoie true/false. */
export async function runAction(action, { cwd, ask, log = console.log }) {
  if (action.type === "read_file") {
    const abs = safePath(cwd, action.path);
    if (!abs) return { ok: false, result: `Chemin refusé (hors du projet) : ${action.path}` };
    log(`${ICON.vert} Lecture de ${action.path}`);
    try { return { ok: true, result: readFileSync(abs, "utf8").slice(0, MAX_FILE) }; }
    catch (e) { return { ok: false, result: `Lecture impossible : ${e.message}` }; }
  }
  if (action.type === "list_files") {
    log(`${ICON.vert} Liste des fichiers du projet`);
    return { ok: true, result: listProject(cwd).join("\n") };
  }
  if (action.type === "write_file") {
    const abs = safePath(cwd, action.path);
    if (!abs) return { ok: false, result: `Chemin refusé (hors du projet) : ${action.path}` };
    const old = existsSync(abs) ? readFileSync(abs, "utf8") : "";
    log(`\n${ICON.orange} Le bot veut écrire ${action.path} :\n${diffPreview(old, action.content)}`);
    if (!(await ask(`Écrire ${action.path} ?`, "orange"))) return { ok: false, result: "Bernard a refusé l'écriture." };
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, String(action.content ?? ""));
    return { ok: true, result: `Fichier ${action.path} écrit (${String(action.content ?? "").length} caractères).` };
  }
  if (action.type === "run_command") {
    const level = classifyCommand(action.command);
    log(`\n${ICON[level]} Commande demandée (${level}) : ${action.command}`);
    if (level !== "vert" && !(await ask(`Lancer cette commande ${level} ?`, level)))
      return { ok: false, result: "Bernard a refusé la commande." };
    return new Promise((res) => {
      exec(String(action.command), { cwd, timeout: 120_000, maxBuffer: 1024 * 1024 }, (err, stdout, stderr) => {
        res({ ok: !err, result: `Code de sortie : ${err?.code ?? 0}\n${(stdout || "").slice(0, 8000)}${stderr ? `\nErreurs :\n${stderr.slice(0, 4000)}` : ""}` });
      });
    });
  }
  return { ok: false, result: `Action inconnue, ignorée : ${action.type}` };
}
