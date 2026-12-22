import { readdirSync, rmSync } from "node:fs";
import path from "node:path";
import { workspaceOf } from "./computer.js";
import { q } from "./db.js";
import { config } from "./config.js";
import { ConvError } from "./convs.js";
import { audit, bots, now, randomToken, users, type BotRecord } from "./store.js";
import { tr } from "./i18n.js";
import { textDir } from "./clientshared/locales.js"; import { operatorHeld } from "./hosted.js";

/**
 * Sweep reports (Hermes / Agent Zero / Timon T29 « gérer une conversation à la main »): one conversation of a bot can be
 * deleted, archived or shared by its owner, by hand.
 *  - Supprimer: an EARLIER conversation only (the open one: start a new one first) — every table keyed by the bot and
 *    that generation loses its rows (the same list « Garder l'historique » uses, convs.ts), its share links stop working.
 *  - Archiver: hidden from the list (the « Archivées » filter shows it again), nothing deleted, « Désarchiver » undoes it.
 *  - Partager: a READ-ONLY link (/api/conv-share/<token>, public, no sign-in) to the messages of that conversation — the
 *    owner's and the bot's words only: no cards, no steps, no files, no thread; it ends after 1, 7 or 30 days, and the
 *    owner can stop it at any time (« Arrêter le partage »). At most 20 links per bot alive at once. The token is 32
 *    random bytes (the secret: never written to the audit log).
 * Ideas only (Timon is AGPL: docs/cleanroom/10-timon.md; Hermes / Agent Zero MIT, nothing copied): our own code.
 */
q.run(`CREATE TABLE IF NOT EXISTS conv_shares (
  id TEXT PRIMARY KEY, token TEXT NOT NULL UNIQUE, bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE, user_id TEXT NOT NULL,
  generation INTEGER NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, revoked_at INTEGER
)`);

export const SHARE_DAYS = [1, 7, 30] as const;
export const MAX_SHARES_PER_BOT = 20;
export const MAX_SHARED_MESSAGES = 2000;
export interface ConvShare { id: string; generation: number; url: string; createdAt: number; expiresAt: number; revoked: boolean }

const has = (bot: BotRecord, generation: number) =>
  Number.isInteger(generation) && generation > 0 && (generation === bot.generation || !!q.get("SELECT 1 FROM rows WHERE bot_id = ? AND generation = ? LIMIT 1", bot.id, generation));

/** Every table that holds something of one conversation (bot_id + generation). */
function generationTables(): string[] {
  return q.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND sql NOT LIKE '%VIRTUAL TABLE%'")
    .map((t) => t.name)
    .filter((t) => t !== "conv_shares" && (() => { const cols = q.all<{ name: string }>(`PRAGMA table_info("${t}")`).map((c) => c.name); return cols.includes("bot_id") && cols.includes("generation"); })());
}

/** « Supprimer cette conversation »: an earlier one only. Returns how many messages went. */
export function deleteConversation(bot: BotRecord, generation: number): number {
  if (!has(bot, generation)) throw new ConvError(404, "That conversation does not exist.");
  if (generation === bot.generation) throw new ConvError(409, "This is the open conversation: start a new conversation first, then delete this one from the list.");
  const n = q.get<{ n: number }>("SELECT COUNT(*) AS n FROM rows WHERE bot_id = ? AND generation = ? AND kind = 'message'", bot.id, generation)?.n ?? 0;
  q.tx(() => {
    for (const t of generationTables()) q.run(`DELETE FROM "${t}" WHERE bot_id = ? AND generation = ?`, bot.id, generation);
    q.run("UPDATE conv_shares SET revoked_at = ? WHERE bot_id = ? AND generation = ? AND revoked_at IS NULL", now(), bot.id, generation);
  });
  audit(bot.userId, "system", `${bot.name}: an earlier conversation deleted by hand (${n} messages)`, bot.id);
  return n;
}

/**
 * OBT-052 (docs/cleanroom/11-openbot.md) « Tout effacer »: every conversation of the bot, the open one included — all
 * the rows keyed by the bot and a conversation go, and every share link stops. With `files`, the bot's own files on
 * this server go too. Its instructions, memory, skills, routines and connected accounts stay. The caller interrupts
 * the bot first and opens a fresh conversation after (convshareroutes.ts). Nothing of this can be put back.
 */
export function eraseHistory(bot: BotRecord, files: boolean): { messages: number; conversations: number; files: number } {
  const n = q.get<{ m: number; c: number }>("SELECT COUNT(CASE WHEN kind = 'message' THEN 1 END) AS m, COUNT(DISTINCT generation) AS c FROM rows WHERE bot_id = ?", bot.id) ?? { m: 0, c: 0 };
  q.tx(() => {
    for (const t of generationTables()) q.run(`DELETE FROM "${t}" WHERE bot_id = ?`, bot.id);
    q.run("UPDATE conv_shares SET revoked_at = ? WHERE bot_id = ? AND revoked_at IS NULL", now(), bot.id);
  });
  let gone = 0;
  if (files) {
    const dir = workspaceOf(bot.id);
    for (const name of readdirSync(dir)) { try { rmSync(path.join(dir, name), { recursive: true, force: true }); gone++; } catch { /* a file in use stays: the count says so */ } }
  }
  audit(bot.userId, "system", `${bot.name}: whole history erased by hand (${n.m} messages in ${n.c} conversations${files ? `, ${gone} files or folders` : ""})`, bot.id);
  return { messages: n.m, conversations: n.c, files: gone };
}

/** « Archiver » / « Désarchiver ». The open conversation cannot be archived (it would vanish from the list while in use). */
export function archiveConversation(bot: BotRecord, generation: number, archived: boolean) {
  if (!has(bot, generation)) throw new ConvError(404, "That conversation does not exist.");
  if (archived && generation === bot.generation) throw new ConvError(409, "This is the open conversation: start a new conversation first, then archive this one.");
  q.run(`INSERT INTO conv_meta (bot_id, generation, title, pinned, folder, model, updated_at, archived) VALUES (?, ?, NULL, 0, '', '', ?, ?)
    ON CONFLICT (bot_id, generation) DO UPDATE SET archived = excluded.archived, updated_at = excluded.updated_at`, bot.id, generation, now(), archived ? 1 : 0);
}

export const archivedGenerations = (botId: string): Set<number> =>
  new Set(q.all<{ generation: number }>("SELECT generation FROM conv_meta WHERE bot_id = ? AND archived = 1", botId).map((r) => r.generation));

interface ShareRow { id: string; token: string; bot_id: string; user_id: string; generation: number; created_at: number; expires_at: number; revoked_at: number | null }
const view = (r: ShareRow): ConvShare => ({ id: r.id, generation: r.generation, url: `${config.publicUrl}/api/conv-share/${r.token}`, createdAt: r.created_at, expiresAt: r.expires_at, revoked: !!r.revoked_at });

export function createShare(bot: BotRecord, generation: number, days: unknown, at = now()): ConvShare {
  if (!has(bot, generation)) throw new ConvError(404, "That conversation does not exist.");
  const d = Number(days);
  if (!(SHARE_DAYS as readonly number[]).includes(d)) throw new ConvError(400, "Choose how long the link works: 1, 7 or 30 days.");
  const alive = q.get<{ n: number }>("SELECT COUNT(*) AS n FROM conv_shares WHERE bot_id = ? AND revoked_at IS NULL AND expires_at > ?", bot.id, at)?.n ?? 0;
  if (alive >= MAX_SHARES_PER_BOT) throw new ConvError(409, "This bot already has 20 share links that work: stop some first.");
  const row: ShareRow = { id: `cs_${randomToken(9)}`, token: randomToken(32), bot_id: bot.id, user_id: bot.userId, generation, created_at: at, expires_at: at + d * 86_400_000, revoked_at: null };
  q.run("INSERT INTO conv_shares (id, token, bot_id, user_id, generation, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)", row.id, row.token, row.bot_id, row.user_id, row.generation, row.created_at, row.expires_at);
  audit(bot.userId, "system", `${bot.name}: a read-only link to one conversation, for ${d} day${d > 1 ? "s" : ""}`, bot.id);
  return view(row);
}

export const listShares = (bot: BotRecord, at = now()): ConvShare[] =>
  q.all<ShareRow>("SELECT * FROM conv_shares WHERE bot_id = ? AND revoked_at IS NULL AND expires_at > ? ORDER BY created_at DESC", bot.id, at).map(view);

/** « Arrêter le partage »: true when a link of this bot was stopped. */
export function revokeShare(bot: BotRecord, id: string): boolean {
  const r = q.run("UPDATE conv_shares SET revoked_at = ? WHERE id = ? AND bot_id = ? AND revoked_at IS NULL", now(), id, bot.id);
  if (r.changes) audit(bot.userId, "system", `${bot.name}: a conversation share link stopped`, bot.id);
  return r.changes > 0;
}

export interface SharedConversation { bot: string; title: string; locale: string; messages: { role: "user" | "assistant"; text: string; at: number; files: string[] }[] }

/** What a link shows, or null when it does not exist, has ended or was stopped (all the same to the visitor). */
/** The link exists, but the operator suspended its owner's account: 410 rather than 404. */
export const convShareHeld = (token: string) => { const s = q.get<{ user_id: string }>("SELECT user_id FROM conv_shares WHERE token = ?", token); return !!s && operatorHeld(s.user_id); };
export function sharedConversation(token: string, at = now()): SharedConversation | null {
  if (!/^[A-Za-z0-9_-]{20,80}$/.test(token)) return null;
  const s = q.get<ShareRow>("SELECT * FROM conv_shares WHERE token = ?", token);
  if (!s || s.revoked_at || s.expires_at <= at || operatorHeld(s.user_id)) return null;
  const bot = bots.byId(s.bot_id);
  if (!bot || bot.userId !== s.user_id) return null;
  const list = q.all<{ body: string; created_at: number }>(
    "SELECT body, created_at FROM rows WHERE bot_id = ? AND generation = ? AND thread = 0 AND kind = 'message' ORDER BY seq LIMIT ?", bot.id, s.generation, MAX_SHARED_MESSAGES,
  );
  const messages: SharedConversation["messages"] = [];
  for (const r of list) {
    const b = JSON.parse(r.body) as { role?: string; text?: string; streaming?: boolean; deleted?: boolean; attachments?: { name: string }[] };
    if ((b.role !== "user" && b.role !== "assistant") || b.streaming || b.deleted) continue;
    messages.push({ role: b.role, text: String(b.text ?? ""), at: r.created_at, files: (b.attachments ?? []).map((a) => String(a.name)).slice(0, 10) });
  }
  const meta = q.get<{ title: string | null }>("SELECT title FROM conv_meta WHERE bot_id = ? AND generation = ?", bot.id, s.generation);
  const firstUser = messages.find((m) => m.role === "user")?.text.replace(/\s+/g, " ").trim() ?? "";
  return { bot: bot.name, title: meta?.title || firstUser.slice(0, 60) || bot.name, locale: users.localeOf(bot.userId), messages };
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** The read-only page (plain text, nothing that runs; the server sends it with a CSP that allows no script). */
export function sharedPage(c: SharedConversation | null, fallbackLocale = "en"): string {
  const loc = c?.locale ?? fallbackLocale;
  const head = (title: string) => `<!doctype html><html lang="${esc(loc)}" dir="${textDir(loc)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)}</title><style>
:root{color-scheme:light dark;--bg:#f5f6f7;--card:#fff;--me:#1e2024;--meFg:#fff;--text:#1e2024;--muted:#5a5f67;--border:#e0e3e7}
@media (prefers-color-scheme:dark){:root{--bg:#131416;--card:#1a1c1f;--me:#eceef1;--meFg:#131416;--text:#eceef1;--muted:#a7adb5;--border:#2c2f33}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:15px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif}
main{max-width:760px;margin:0 auto;padding:20px 16px 40px}h1{font-size:19px;margin:0 0 4px;overflow-wrap:anywhere}.sub{color:var(--muted);font-size:13px;margin:0 0 18px}
.m{display:flex;margin:10px 0}.m.u{justify-content:flex-end}.b{max-width:85%;padding:9px 13px;border-radius:14px;background:var(--card);border:1px solid var(--border);white-space:pre-wrap;overflow-wrap:anywhere}
.u .b{background:var(--me);color:var(--meFg);border-color:transparent}.f{display:block;font-size:12px;opacity:.75;margin-top:4px}.who{font-size:12px;color:var(--muted);margin:0 4px 2px}
</style></head><body><main>`;
  if (!c) return `${head(tr(loc, "Link no longer valid"))}<h1>${esc(tr(loc, "Link no longer valid"))}</h1><p class="sub">${esc(tr(loc, "This shared conversation has ended or was stopped by its owner."))}</p></main></body></html>`;
  const body = c.messages.map((m) => `<div class="m ${m.role === "user" ? "u" : "a"}"><div><p class="who">${esc(m.role === "user" ? tr(loc, "Owner") : c.bot)}</p><div class="b">${esc(m.text)}${m.files.length ? `<span class="f">📎 ${esc(m.files.join(", "))}</span>` : ""}</div></div></div>`).join("");
  return `${head(c.title)}<h1>${esc(c.title)}</h1><p class="sub">${esc(tr(loc, "A conversation with {bot}, shared read-only.", { bot: c.bot }))}</p>${body || `<p class="sub">${esc(tr(loc, "No messages."))}</p>`}</main></body></html>`;
}
