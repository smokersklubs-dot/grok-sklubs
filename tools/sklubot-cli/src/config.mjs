// Configuration locale de sklubot-cli.
// Le jeton vit hors du code : variable d'environnement SKLUBOT_KEY en priorité,
// sinon ~/.sklubot-cli/config.json en mode 0600 (lisible par toi seul).
// Plusieurs profils = plusieurs bots (une clé par bot, comme dans Sklubot).
import { readFileSync, writeFileSync, mkdirSync, chmodSync, existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export const configDir = () => process.env.SKLUBOT_CLI_HOME || join(homedir(), ".sklubot-cli");
export const configPath = () => join(configDir(), "config.json");
export const sessionsDir = () => join(configDir(), "sessions");

export function loadConfig() {
  let cfg = { profiles: {}, current: null, reflexion: "moyen" };
  try { cfg = { ...cfg, ...JSON.parse(readFileSync(configPath(), "utf8")) }; } catch { /* pas encore de config */ }
  return cfg;
}

export function saveConfig(cfg) {
  mkdirSync(configDir(), { recursive: true, mode: 0o700 });
  writeFileSync(configPath(), JSON.stringify(cfg, null, 2) + "\n", { mode: 0o600 });
  try { chmodSync(configPath(), 0o600); } catch { /* système sans chmod */ }
}

/** Le profil actif : l'environnement gagne toujours sur le fichier. */
export function activeProfile(cfg, name) {
  const envUrl = (process.env.SKLUBOT_URL || "").replace(/\/+$/, "");
  const envKey = process.env.SKLUBOT_KEY || "";
  if (envUrl && envKey) return { name: name || "environnement", url: envUrl, key: envKey, source: "variables d'environnement" };
  const n = name || cfg.current;
  const p = n ? cfg.profiles[n] : null;
  if (p) return { name: n, url: p.url.replace(/\/+$/, ""), key: p.key, source: configPath() };
  return null;
}

export const maskKey = (k) => (k && k.length > 10 ? `${k.slice(0, 10)}…` : "…");
export const configExists = () => existsSync(configPath());
