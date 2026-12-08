import { q } from "./db.js";

/**
 * OBT-087 (docs/cleanroom/11-openbot.md): a bot's unread count is its main chat's only. A thread with a reply the
 * owner has not opened is « unread » on its own: no number, a dot. This file keeps, per thread, when it was last
 * opened, and « Marquer comme non lu » (forced). Replies older than this feature (thread_seen_since) never count.
 */
q.run(`CREATE TABLE IF NOT EXISTS thread_seen (
  bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE, generation INTEGER NOT NULL, thread INTEGER NOT NULL,
  seen_at INTEGER NOT NULL DEFAULT 0, forced INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (bot_id, generation, thread)
)`);
q.run("CREATE TABLE IF NOT EXISTS thread_seen_since (at INTEGER NOT NULL)");
if (!q.get("SELECT 1 FROM thread_seen_since")) q.run("INSERT INTO thread_seen_since (at) VALUES (?)", Date.now());
const since = (): number => q.get<{ at: number }>("SELECT at FROM thread_seen_since")?.at ?? 0;

/** The threads of this conversation that hold a reply of the bot newer than their last opening, or marked unread. */
export function unreadThreads(botId: string, generation: number): number[] {
  return q.all<{ thread: number }>(`SELECT r.thread AS thread FROM rows r
    LEFT JOIN thread_seen s ON s.bot_id = r.bot_id AND s.generation = r.generation AND s.thread = r.thread
    WHERE r.bot_id = ? AND r.generation = ? AND r.thread > 0
      AND (COALESCE(s.forced, 0) = 1 OR (r.kind = 'message' AND r.body LIKE '%"role":"assistant"%' AND r.created_at > COALESCE(s.seen_at, ?)))
    GROUP BY r.thread`, botId, generation, since()).map((x) => x.thread);
}

/** Opened (or archived, deleted): read up to now. */
export function markThreadRead(botId: string, generation: number, thread: number, at = Date.now()): void {
  q.run(`INSERT INTO thread_seen (bot_id, generation, thread, seen_at, forced) VALUES (?, ?, ?, ?, 0)
    ON CONFLICT (bot_id, generation, thread) DO UPDATE SET seen_at = excluded.seen_at, forced = 0`, botId, generation, thread, at);
}

/** « Marquer comme non lu »: the dot stays until the thread is opened again. */
export function markThreadUnread(botId: string, generation: number, thread: number): void {
  q.run(`INSERT INTO thread_seen (bot_id, generation, thread, seen_at, forced) VALUES (?, ?, ?, 0, 1)
    ON CONFLICT (bot_id, generation, thread) DO UPDATE SET forced = 1`, botId, generation, thread);
}
