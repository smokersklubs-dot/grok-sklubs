import { ConvError } from "./convs.js";
import { q } from "./db.js";
import { audit, clip, now, rows, type BotRecord } from "./store.js";
import { fold } from "./agent/recall.js";
import { markThreadRead, markThreadUnread, unreadThreads } from "./threadseen.js";

/**
 * OBT-076 (docs/cleanroom/11-openbot.md) — a thread (the side conversation under one message) by hand: rename it,
 * archive it, delete it.
 *  - Renommer: a title of its own, shown in the list of threads and at the top of the thread (empty: the message's words).
 *  - Archiver: hidden from the list (« Archivés » shows it again); nothing is deleted, and writing in it reopens it.
 *  - Supprimer: its replies go for good — after UNDO_MS, during which « Annuler » puts it back. A thread whose turn is
 *    running cannot be deleted. The message it hangs on stays: only the main chat is never a thread.
 * The table is keyed by bot and conversation, so a deleted or erased conversation takes its thread titles with it.
 */
q.run(`CREATE TABLE IF NOT EXISTS thread_meta (
  bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE, generation INTEGER NOT NULL, thread INTEGER NOT NULL,
  title TEXT NOT NULL DEFAULT '', archived INTEGER NOT NULL DEFAULT 0, deleted_at INTEGER, updated_at INTEGER NOT NULL,
  PRIMARY KEY (bot_id, generation, thread)
)`);

export const THREAD_UNDO_MS = 8_000;
export const THREAD_TITLE_MAX = 80;
export interface ThreadItem { thread: number; title: string; about: string; replies: number; lastAt: number; archived: boolean; /** OBT-087: a reply not opened yet */ unread: boolean }
interface Meta { title: string; archived: number; deleted_at: number | null }

const meta = (bot: BotRecord, thread: number) => q.get<Meta>("SELECT title, archived, deleted_at FROM thread_meta WHERE bot_id = ? AND generation = ? AND thread = ?", bot.id, bot.generation, thread);
const put = (bot: BotRecord, thread: number, set: Partial<{ title: string; archived: number; deleted_at: number | null }>) => {
  const cur = meta(bot, thread) ?? { title: "", archived: 0, deleted_at: null }, next = { ...cur, ...set };
  q.run(`INSERT INTO thread_meta (bot_id, generation, thread, title, archived, deleted_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (bot_id, generation, thread) DO UPDATE SET title = excluded.title, archived = excluded.archived, deleted_at = excluded.deleted_at, updated_at = excluded.updated_at`,
    bot.id, bot.generation, thread, next.title, next.archived, next.deleted_at, now());
};

/** The message a thread hangs on, or a 404: the main chat (0) and plain replies are never threads. */
function parentOf(bot: BotRecord, thread: number) {
  const p = Number.isInteger(thread) && thread > 0 ? rows.get(bot.id, bot.generation, thread) : null;
  if (!p || p.thread || p.body.kind !== "message" || !q.get("SELECT 1 FROM rows WHERE bot_id = ? AND generation = ? AND thread = ? LIMIT 1", bot.id, bot.generation, thread)) throw new ConvError(404, "That thread does not exist.");
  return p;
}

/** The threads of the open conversation, the latest first. `archived`: the archived ones instead. Threads being deleted are left out. */
export function listThreads(bot: BotRecord, archived = false): ThreadItem[] {
  const found = q.all<{ thread: number; n: number; last: number }>("SELECT thread, COUNT(CASE WHEN kind = 'message' THEN 1 END) AS n, MAX(created_at) AS last FROM rows WHERE bot_id = ? AND generation = ? AND thread > 0 GROUP BY thread ORDER BY last DESC", bot.id, bot.generation);
  const out: ThreadItem[] = [], fresh = new Set(unreadThreads(bot.id, bot.generation));
  for (const f of found) {
    const m = meta(bot, f.thread), p = rows.get(bot.id, bot.generation, f.thread);
    if (m?.deleted_at || !!m?.archived !== archived) continue;
    out.push({ thread: f.thread, title: m?.title ?? "", about: p?.body.kind === "message" ? clip(p.body.text.replace(/\s+/g, " ").trim(), 120) : "", replies: f.n, lastAt: f.last, archived, unread: fresh.has(f.thread) });
  }
  return out;
}

/** OBT-085: the most messages read for one thread search (the newest), and the most threads returned. */
export const THREAD_SEARCH_ROWS = 4000;
export const THREAD_SEARCH_MAX = 20;
export interface ThreadHit extends ThreadItem { /** Where the words were found. */ where: "title" | "about" | "message"; snippet: string }

/**
 * OBT-085: a bot's threads found by their name or by what was said in them — open and archived ones, never a deleted
 * one. Accents and case are ignored; every word typed must be in the same place (the name, the message the thread hangs
 * on, or one of its messages). A name match comes first, then the opening message, then the newest matching message.
 */
export function searchThreads(bot: BotRecord, query: string): ThreadHit[] {
  const words = fold(String(query ?? "")).split(/\s+/).filter(Boolean).slice(0, 8);
  if (words.join("").length < 2) return [];
  const has = (text: string) => { const f = fold(text); return words.every((w) => f.includes(w)); };
  const all = [...listThreads(bot, false), ...listThreads(bot, true)];
  const hits = new Map<number, ThreadHit>();
  for (const t of all) {
    if (t.title && has(t.title)) hits.set(t.thread, { ...t, where: "title", snippet: "" });
    else if (t.about && has(t.about)) hits.set(t.thread, { ...t, where: "about", snippet: "" });
  }
  const known = new Map(all.map((t) => [t.thread, t]));
  const said = q.all<{ thread: number; body: string }>(
    "SELECT thread, body FROM rows WHERE bot_id = ? AND generation = ? AND thread > 0 AND kind = 'message' ORDER BY seq DESC LIMIT ?", bot.id, bot.generation, THREAD_SEARCH_ROWS);
  for (const r of said) {
    const t = known.get(r.thread);
    if (!t || hits.has(r.thread)) continue;
    let text = "";
    try { const b = JSON.parse(r.body) as { text?: unknown }; text = typeof b.text === "string" ? b.text : ""; } catch { continue; }
    if (!text || !has(text)) continue;
    const flat = text.replace(/\s+/g, " ").trim(), at = Math.max(0, fold(flat).indexOf(words[0]) - 40);
    hits.set(r.thread, { ...t, where: "message", snippet: (at > 0 ? "…" : "") + clip(flat.slice(at), 140) });
  }
  const rank = { title: 0, about: 1, message: 2 } as const;
  return [...hits.values()].sort((a, b) => rank[a.where] - rank[b.where] || b.lastAt - a.lastAt).slice(0, THREAD_SEARCH_MAX);
}

export function renameThread(bot: BotRecord, thread: number, title: string): void {
  parentOf(bot, thread);
  put(bot, thread, { title: clip(String(title ?? "").replace(/\s+/g, " ").trim(), THREAD_TITLE_MAX) });
}

export function archiveThread(bot: BotRecord, thread: number, archived: boolean): void {
  parentOf(bot, thread);
  put(bot, thread, { archived: archived ? 1 : 0 });
  if (archived) markThreadRead(bot.id, bot.generation, thread); // put away: nothing left to signal
}

/** OBT-087 (threadseen.ts): opening a thread reads it; « Marquer comme non lu » brings its dot back. */
export function markThread(bot: BotRecord, thread: number, read: boolean): void {
  parentOf(bot, thread);
  if (read) markThreadRead(bot.id, bot.generation, thread); else markThreadUnread(bot.id, bot.generation, thread);
}

/** Someone wrote in the thread: an archived one is open again. */
export function reopenThread(bot: BotRecord, thread: number): void {
  if (thread > 0 && meta(bot, thread)?.archived) put(bot, thread, { archived: 0 });
}

/** Every table that holds something of one thread (bot_id + generation + thread). */
function threadTables(): string[] {
  return q.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND sql NOT LIKE '%VIRTUAL TABLE%'").map((t) => t.name)
    .filter((t) => { const cols = q.all<{ name: string }>(`PRAGMA table_info("${t}")`).map((c) => c.name); return cols.includes("bot_id") && cols.includes("generation") && cols.includes("thread"); });
}

const timers = new Map<string, ReturnType<typeof setTimeout>>();
const key = (bot: BotRecord, thread: number) => `${bot.id}:${bot.generation}:${thread}`;

/** « Supprimer »: the thread leaves the list now and its replies go after THREAD_UNDO_MS, unless undone. Returns until when. */
export function deleteThread(bot: BotRecord, thread: number, busy: boolean, at = now()): number {
  parentOf(bot, thread);
  if (busy) throw new ConvError(409, "The bot is working in this thread: wait for it to finish, or stop it, then delete.");
  put(bot, thread, { deleted_at: at }); markThreadRead(bot.id, bot.generation, thread);
  const k = key(bot, thread);
  clearTimeout(timers.get(k));
  const t = setTimeout(() => { timers.delete(k); purge(bot.id, bot.generation, thread, bot); }, THREAD_UNDO_MS);
  t.unref?.();
  timers.set(k, t);
  return at + THREAD_UNDO_MS;
}

/** « Annuler »: false when the replies are already gone. */
export function undeleteThread(bot: BotRecord, thread: number): boolean {
  const m = meta(bot, thread);
  if (!m?.deleted_at) return false;
  clearTimeout(timers.get(key(bot, thread))); timers.delete(key(bot, thread));
  put(bot, thread, { deleted_at: null });
  return true;
}

function purge(botId: string, generation: number, thread: number, bot: { id: string; userId: string; name: string }): number {
  if (!q.get("SELECT 1 FROM thread_meta WHERE bot_id = ? AND generation = ? AND thread = ? AND deleted_at IS NOT NULL", botId, generation, thread)) return 0;
  const n = q.get<{ n: number }>("SELECT COUNT(*) AS n FROM rows WHERE bot_id = ? AND generation = ? AND thread = ? AND kind = 'message'", botId, generation, thread)?.n ?? 0;
  q.tx(() => { for (const t of threadTables()) q.run(`DELETE FROM "${t}" WHERE bot_id = ? AND generation = ? AND thread = ?`, botId, generation, thread); });
  rows.countReplies(bot, generation, thread); // the « N réponses » line under the message goes to 0
  audit(bot.userId, "system", `${bot.name}: a thread deleted by hand (${n} replies)`, botId);
  return n;
}

/** At start, and for tests: deletions whose undo time is over (a restart during it) are carried out. Returns how many. */
export function purgeDeletedThreads(at = now()): number {
  const due = q.all<{ bot_id: string; generation: number; thread: number; user_id: string; name: string }>(
    "SELECT m.bot_id, m.generation, m.thread, b.user_id, b.name FROM thread_meta m JOIN bots b ON b.id = m.bot_id WHERE m.deleted_at IS NOT NULL AND m.deleted_at <= ?", at - THREAD_UNDO_MS);
  for (const d of due) purge(d.bot_id, d.generation, d.thread, { id: d.bot_id, userId: d.user_id, name: d.name });
  return due.length;
}
purgeDeletedThreads();
