// Approbations vert / orange / rouge, comme le bot de Bernard.
// Vert : lecture seule, on y va. Orange : écriture ou commande ordinaire, on demande.
// Rouge : destructeur ou irréversible, on demande en toutes lettres et le défaut est Non.
const ROUGE = [
  /\brm\s+(-[a-z]*r[a-z]*f|-[a-z]*f[a-z]*r)\b/i, /\brm\s+-rf?\s+(\/|~|\.\.|\*)/,
  /\bmkfs\b/, /\bdd\s+.*of=\/dev\//, />\s*\/dev\/(sd|nvme|hd)/,
  /\bgit\s+push\s+.*--force/, /\bgit\s+reset\s+--hard/, /\bgit\s+clean\s+-[a-z]*f/,
  /\b(shutdown|reboot|halt|poweroff)\b/, /\bkill(all)?\s+-9\b/,
  /\bchmod\s+-R\s+777\b/, /\bchown\s+-R\b/, /\bcurl\b.*\|\s*(sudo\s+)?(ba)?sh\b/,
  /\bwget\b.*\|\s*(sudo\s+)?(ba)?sh\b/, /\bnpm\s+publish\b/, /\bdocker\s+(rm|rmi|system\s+prune)/,
  /:\(\)\s*\{/, /\bsudo\b/,
];
const VERT = [
  /^(ls|pwd|cat|head|tail|wc|grep|rg|find|tree|file|stat|du|df|echo|date|whoami|which|env|printenv)\b/,
  /^git\s+(status|log|diff|show|branch|remote\s+-v)\b/,
  /^(node|npm|npx)\s+(--version|-v|list|ls|outdated)\b/,
  /^npm\s+(test|run\s+(test|typecheck|lint|check))\b/,
];

export function classifyCommand(cmd) {
  const c = String(cmd || "").trim();
  if (!c) return "rouge";
  if (ROUGE.some((r) => r.test(c))) return "rouge";
  // Une commande composée (&&, ;, |) n'est verte que si chaque morceau l'est.
  const parts = c.split(/\s*(?:&&|\|\||;|\|)\s*/).filter(Boolean);
  if (parts.every((p) => VERT.some((r) => r.test(p.trim())) && !/[>]/.test(p))) return "vert";
  return "orange";
}

export const ICON = { vert: "🟢", orange: "🟠", rouge: "🔴" };
