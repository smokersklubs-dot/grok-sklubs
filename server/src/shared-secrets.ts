import { inRuns } from "./htmlscan.js"; import { EXTRA_SECRET_FORMATS, type ExtraSecretFormat } from "./secretformats.js";

// ── A secret pasted in a chat message ────────────────────────────────────────
/**
 * Formats that are a key, a token or a password and almost never anything else (low false positives): provider key
 * prefixes (sk-…, sk_live_…, ghp_…, github_pat_…, glpat-…, xox?-…, AKIA…, AIza…, xai-…, hf_…), Telegram bot tokens,
 * JWTs, PEM private keys, and a labelled value ("password: …", "mot de passe = …", "api key: …", "token: …"). A long
 * random string alone is not enough (document ids, hashes and URLs look like that). Shared by the server (which masks
 * them before anything is stored or sent to a model) and the composer (which warns before sending).
 */
const SECRET_FORMATS: ExtraSecretFormat[] = [
  { kind: "private-key", re: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)/g },
  { kind: "key", re: /\bsk-(?:ant-|proj-|or-|svcacct-)?[A-Za-z0-9_-]{20,}/g },
  { kind: "key", re: /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}/g },
  { kind: "token", re: /\bgh[pousr]_[A-Za-z0-9]{36,}/g },
  { kind: "token", re: /\bgithub_pat_[A-Za-z0-9_]{40,}/g },
  { kind: "token", re: /\bglpat-[A-Za-z0-9_-]{20,}/g },
  { kind: "token", re: /\bxox[abeprs]-[A-Za-z0-9-]{10,}/g },
  { kind: "key", re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g },
  { kind: "key", re: /\bAIza[0-9A-Za-z_-]{35}/g },
  { kind: "key", re: /\bxai-[A-Za-z0-9]{20,}/g },
  { kind: "token", re: /\bhf_[A-Za-z0-9]{30,}/g },
  { kind: "token", re: /\b\d{8,10}:AA[A-Za-z0-9_-]{33}\b/g },
  { kind: "token", from: [/\beyJ/, /[A-Za-z0-9_-]*/], re: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g },
  {
    kind: "password", group: 2,
    re: /(?<![\p{L}\p{N}_])(password|passwd|pwd|passcode|mot de passe|mdp|api[_ -]?key|cl[eé] (?:d'|de l'|d')?api|access[_ -]?token|auth[_ -]?token|bearer token|secret|token)\s*(?:[:=]|=>)\s*(?:["'«]\s*)?([^\s"'»]{4,300})/giu,
  }, ...EXTRA_SECRET_FORMATS, // L46: patterns adapted from ECC (secretformats.ts)
];
/** Values that are clearly not a secret even after "password:" (a placeholder, stars, an earlier mask). */
const NOT_A_SECRET = /^(?:\*+|x+|\.+|•+|<[^>]*>?|\[.*|\{\{.*|null|none|undefined|aucun|vide|empty|changeme|example|exemple)$/i;

export interface SecretFound { start: number; end: number; value: string; kind: "key" | "token" | "password" | "private-key" }

/** The secrets in a text, in order, without overlaps. */
export function findSecrets(text: string): SecretFound[] {
  if (!text || text.length < 8) return [];
  const all: SecretFound[] = [];
  for (const f of SECRET_FORMATS) {
    f.re.lastIndex = 0;
    for (const m of f.from ? inRuns(text, ...f.from, f.re) : text.matchAll(f.re)) {
      const value = f.group ? m[f.group] : m[0];
      if (!value || NOT_A_SECRET.test(value)) continue;
      // "secret: …" and "token: …" also open ordinary sentences: only a value that looks generated counts there.
      if (f.group && /^(?:secret|token)$/i.test(m[1]) && !(/\d/.test(value) && /[A-Za-z]/.test(value)) && value.length < 16) continue;
      const start = (m.index ?? 0) + (f.group ? m[0].lastIndexOf(value) : 0);
      all.push({ start, end: start + value.length, value, kind: f.kind });
    }
  }
  all.sort((a, b) => a.start - b.start || b.end - a.end);
  const out: SecretFound[] = [];
  for (const s of all) if (!out.length || s.start >= out[out.length - 1].end) out.push(s);
  return out;
}

/** Export review for validated JSON-like data. Returns counts only, never matched secret values.
 * This is heuristic, not a proof that a document is safe to share.
 */
export function countExportSecretMatches(value:unknown):number {
  const stack:unknown[]=[value];let count=0,nodes=0;
  while(stack.length){const v=stack.pop();if(++nodes>250000)throw new Error("Export review limit");
    if(typeof v==="string"){count+=findSecrets(v).length;continue;}
    if(Array.isArray(v)){for(const item of v)stack.push(item);continue;}
    if(v&&typeof v==="object"){for(const [k,item] of Object.entries(v)){count+=findSecrets(k).length;stack.push(item);}}
  }
  return count;
}

/** The text with every secret replaced by `placeholder`, and the secrets taken out. */
export function maskSecrets(text: string, placeholder: string): { text: string; secrets: SecretFound[] } {
  const secrets = findSecrets(text);
  if (!secrets.length) return { text, secrets };
  let out = "";
  let at = 0;
  for (const s of secrets) { out += text.slice(at, s.start) + placeholder; at = s.end; }
  return { text: out + text.slice(at), secrets };
}
