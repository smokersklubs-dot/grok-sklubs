import { createHash } from "node:crypto";
import { config } from "./config.js";
import { q } from "./db.js";
import { localizeVars } from "./lang/index.js";
import { MASK_KINDS, MaskSession, setMaskContext, setMaskHashKey, type MaskFound, type MaskKind, type MaskPolicy } from "./secretmask.js";
import { hiddenValuesOf, newId, now, rowScope, users } from "./store.js";

/**
 * The account side of the last-moment masking (secretmask.ts; magpie audit item 5, docs/audits/AUDIT-MAGPIE.md lines
 * 52 and 54): the account's settings (mask e-mails too; kinds to block), its rules (« Ne jamais masquer » / « Bloquer »
 * one value, kept as a keyed hash, never the value) and the recent events (kind, which bot, when, how many — never the
 * value). Everything is per account: no route or lookup crosses accounts.
 */
q.run(`CREATE TABLE IF NOT EXISTS secret_mask_settings (user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, emails INTEGER NOT NULL DEFAULT 0, block_kinds TEXT NOT NULL DEFAULT '[]', updated_at INTEGER NOT NULL)`);
q.run(`CREATE TABLE IF NOT EXISTS secret_mask_rules (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, hash TEXT NOT NULL, action TEXT NOT NULL, kind TEXT NOT NULL, hint TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL, UNIQUE(user_id, hash))`);
q.run(`CREATE TABLE IF NOT EXISTS secret_mask_events (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, bot_id TEXT, kind TEXT NOT NULL, action TEXT NOT NULL, count INTEGER NOT NULL, at INTEGER NOT NULL)`);
q.run("CREATE INDEX IF NOT EXISTS secret_mask_events_user ON secret_mask_events (user_id, at)");

const SECRETMASK_FR: Record<string, string> = {
  "This message was not sent to the model: it contains a secret you chose to block ({kinds}). Nothing left the server. Remove it, or change the rule in Settings → Secret masking.": "Ce message n'a pas été envoyé au modèle : il contient un secret que tu as choisi de bloquer ({kinds}). Rien n'est sorti du serveur. Retire-le, ou change la règle dans Réglages → Masquage des secrets.",
  "The secret-masking step failed, so nothing was sent to the model (fail closed). Try again; if it keeps failing, tell the owner of this server.": "L'étape de masquage des secrets a échoué : rien n'a été envoyé au modèle (échec fermé). Réessaie ; si ça continue, préviens le propriétaire de ce serveur.",
  "That rule does not exist.": "Cette règle n'existe pas.",
  "A vault value is always masked.": "Une valeur du coffre est toujours masquée.",
  "Type a text to try (at most 20,000 characters).": "Tape un texte à essayer (20 000 caractères au plus).",
  "Unknown rule.": "Règle inconnue.",
};
const say = (userId: string | null, english: string, vars: Record<string, string | number> = {}) => localizeVars(userId ? users.localeOf(userId) : "en", english, SECRETMASK_FR, vars);
export const maskText = say;

const KEEP = 500, KEEP_MS = 30 * 86_400_000;
const isKind = (k: unknown): k is MaskKind => MASK_KINDS.includes(k as MaskKind);

export interface MaskSettings { emails: boolean; blockKinds: MaskKind[] }
export interface MaskRule { id: string; action: "allow" | "block"; kind: MaskKind; hint: string; createdAt: number }
export interface MaskEvent { id: number; botId: string | null; kind: MaskKind; action: "masked" | "blocked"; count: number; at: number }

export const maskSettings = {
  get(userId: string): MaskSettings {
    const r = q.get<{ emails: number; block_kinds: string }>("SELECT emails, block_kinds FROM secret_mask_settings WHERE user_id = ?", userId);
    let kinds: unknown = [];
    try { kinds = JSON.parse(r?.block_kinds ?? "[]"); } catch { /* unreadable: none */ }
    return { emails: !!r?.emails, blockKinds: Array.isArray(kinds) ? kinds.filter(isKind) : [] };
  },
  set(userId: string, s: Partial<MaskSettings>) {
    const cur = maskSettings.get(userId);
    const next = { emails: s.emails ?? cur.emails, blockKinds: (s.blockKinds ?? cur.blockKinds).filter(isKind) };
    q.run("INSERT INTO secret_mask_settings (user_id, emails, block_kinds, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET emails = excluded.emails, block_kinds = excluded.block_kinds, updated_at = excluded.updated_at",
      userId, next.emails ? 1 : 0, JSON.stringify([...new Set(next.blockKinds)]), now());
    return maskSettings.get(userId);
  },
};

export const maskRules = {
  list: (userId: string): MaskRule[] => q.all<{ id: string; action: string; kind: string; hint: string; created_at: number }>("SELECT id, action, kind, hint, created_at FROM secret_mask_rules WHERE user_id = ? ORDER BY created_at DESC", userId)
    .map((r) => ({ id: r.id, action: r.action === "block" ? "block" : "allow", kind: isKind(r.kind) ? r.kind : "key", hint: r.hint, createdAt: r.created_at })),
  /** One rule for one value's hash (the hash comes from « Essayer »; the same value always gives the same hash). */
  set(userId: string, hash: string, action: "allow" | "block", kind: MaskKind, hint: string): MaskRule {
    const id = newId("smr");
    q.run("INSERT INTO secret_mask_rules (id, user_id, hash, action, kind, hint, created_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(user_id, hash) DO UPDATE SET action = excluded.action, kind = excluded.kind, hint = excluded.hint",
      id, userId, hash, action, kind, hint.slice(0, 40), now());
    return maskRules.list(userId).find((r) => r.id === (q.get<{ id: string }>("SELECT id FROM secret_mask_rules WHERE user_id = ? AND hash = ?", userId, hash)?.id))!;
  },
  remove: (userId: string, id: string): boolean => q.run("DELETE FROM secret_mask_rules WHERE user_id = ? AND id = ?", userId, id).changes > 0,
};

export const maskEvents = {
  list: (userId: string, limit = 100): MaskEvent[] => q.all<{ id: number; bot_id: string | null; kind: string; action: string; count: number; at: number }>("SELECT * FROM secret_mask_events WHERE user_id = ? ORDER BY id DESC LIMIT ?", userId, Math.min(200, Math.max(1, limit)))
    .map((r) => ({ id: r.id, botId: r.bot_id, kind: isKind(r.kind) ? r.kind : "key", action: r.action === "blocked" ? "blocked" : "masked", count: r.count, at: r.at })),
  /** Counts of the last 7 days by kind (the page's summary). */
  week(userId: string): Record<string, number> {
    const out: Record<string, number> = {};
    for (const r of q.all<{ kind: string; n: number }>("SELECT kind, SUM(count) AS n FROM secret_mask_events WHERE user_id = ? AND at >= ? GROUP BY kind", userId, now() - 7 * 86_400_000)) out[r.kind] = r.n;
    return out;
  },
};

/**
 * Each value is counted once per bot while the server runs (a conversation sends its whole history at every call: the
 * same key would otherwise be « masked » at every step). Blocked requests are always counted.
 */
const seen = new Map<string, Set<string>>();
function record(userId: string | null, found: MaskFound[]) {
  if (!userId) return;
  const botId = rowScope.getStore()?.botId ?? null;
  const key = `${userId}|${botId ?? ""}`;
  let set = seen.get(key);
  if (!set) { set = new Set(); seen.set(key, set); if (seen.size > 5000) seen.clear(); }
  const counts = new Map<string, number>();
  for (const f of found) {
    if (!f.blocked && set.has(f.hash)) continue;
    if (!f.blocked) set.add(f.hash);
    const k = `${f.kind}|${f.blocked ? "blocked" : "masked"}`;
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  if (!counts.size) return;
  const t = now();
  for (const [k, n] of counts) { const [kind, action] = k.split("|"); q.run("INSERT INTO secret_mask_events (user_id, bot_id, kind, action, count, at) VALUES (?, ?, ?, ?, ?, ?)", userId, botId, kind, action, n, t); }
  q.run("DELETE FROM secret_mask_events WHERE user_id = ? AND (at < ? OR id NOT IN (SELECT id FROM secret_mask_events WHERE user_id = ? ORDER BY id DESC LIMIT ?))", userId, t - KEEP_MS, userId, KEEP);
}

function policy(userId: string | null): MaskPolicy {
  if (!userId) return { vault: [], emails: false, allow: new Set(), block: new Set(), blockKinds: new Set() };
  const s = maskSettings.get(userId);
  const rules = q.all<{ hash: string; action: string }>("SELECT hash, action FROM secret_mask_rules WHERE user_id = ?", userId);
  return {
    vault: hiddenValuesOf(userId), emails: s.emails, blockKinds: new Set(s.blockKinds),
    allow: new Set(rules.filter((r) => r.action === "allow").map((r) => r.hash)),
    block: new Set(rules.filter((r) => r.action === "block").map((r) => r.hash)),
  };
}

/** « Essayer »: what would be masked in this text, with the account's rules — placeholders and hashes, never stored. */
export function tryMask(userId: string, text: string): { masked: string; found: (MaskFound & { hint: string })[] } {
  const s = new MaskSession(userId, policy(userId));
  const masked = s.text(text);
  const values = new Map<string, string>();
  for (const [n, v] of s.restorable) values.set(`«secret_${n}»`, v);
  return { masked, found: [...s.found.values()].map((f) => ({ ...f, hint: hintOf(f.kind, values.get(f.placeholder) ?? "") })) };
}
/** What a rule shows to recognise its value: a well-known prefix and the length, never the value (nothing for a password). */
export function hintOf(kind: MaskKind, value: string): string {
  if (!value || kind === "password" || kind === "vault") return value ? `${value.length}` : "";
  const prefix = /^(sk-ant-|sk-proj-|sk-or-|sk_live_|sk_test_|rk_live_|sk-|ghp_|gho_|ghs_|ghu_|ghr_|github_pat_|glpat-|xox[abeprs]-|AKIA|ASIA|AIza|xai-|hf_|eyJ|GOCSPX-|SG\.|key-|-----BEGIN)/.exec(value)?.[1] ?? "";
  if (kind === "email") return `…@${value.split("@")[1] ?? ""}`;
  return `${prefix}${prefix ? "… " : ""}${value.length}`;
}

setMaskHashKey(createHash("sha256").update(`sklubot-secret-mask\u0000${config.sessionSecret}`).digest());
/** Registers the account side with the masking step (also used by tests that swap it out for a moment). */
export const reinstallMaskContext = () => setMaskContext({
  policy, record,
  blockedText: (userId, kinds) => say(userId, "This message was not sent to the model: it contains a secret you chose to block ({kinds}). Nothing left the server. Remove it, or change the rule in Settings → Secret masking.", { kinds: kinds.join(", ") }),
  failedText: (userId) => say(userId, "The secret-masking step failed, so nothing was sent to the model (fail closed). Try again; if it keeps failing, tell the owner of this server."),
});
reinstallMaskContext();
