/**
 * Memory under the owner's control, the rest of L66 (audits mem0, claude-mem; docs/cleanroom/10-timon.md T67, ideas only):
 *
 *  - « Ne pas retenir ce message »: the owner marks one of their messages; the automatic learning (memory.ts) never reads
 *    it, whatever it says. Unmarking it lets the next passes read it only if the mark has not moved past it.
 *  - Removed facts are never learned again: a note the owner deleted (« Oublier »), or the bot set aside at the owner's
 *    request, leaves a tombstone (its text). The automatic learning and an unasked memory_save skip any fact similar to
 *    a tombstone; only the owner's own explicit « retiens… » brings it back (and lifts the tombstone).
 *  - A fresh conversation is proposed: the current conversation may still hold what was removed (T67), so a notice in
 *    the bot's main chat says so and points to « Nouvelle conversation ». Nothing is reset without the owner.
 *
 * Tables at load (the house pattern); they go with their bot (ON DELETE CASCADE).
 */
import { q } from "../db.js"; import { tr } from "../i18n.js";
import { clip, now, rows, users, type BotRecord } from "../store.js";
import { mentions, similar, SUMMARY_MARK } from "./memory.js";

q.run(`CREATE TABLE IF NOT EXISTS memory_skip_rows (
  bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE, generation INTEGER NOT NULL, seq INTEGER NOT NULL, at INTEGER NOT NULL,
  PRIMARY KEY (bot_id, generation, seq))`);
q.run(`CREATE TABLE IF NOT EXISTS memory_tombstones (
  id INTEGER PRIMARY KEY AUTOINCREMENT, bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE, text TEXT NOT NULL, at INTEGER NOT NULL)`);
q.run("CREATE INDEX IF NOT EXISTS memory_tombstones_bot ON memory_tombstones(bot_id, id)");

/** Tombstones kept per bot (the oldest go first). */
export const MAX_TOMBSTONES = 500;

export const memoryKeep = {
  skip(botId: string, generation: number, seq: number, on: boolean) {
    if (on) q.run("INSERT OR IGNORE INTO memory_skip_rows (bot_id, generation, seq, at) VALUES (?, ?, ?, ?)", botId, generation, seq, now());
    else q.run("DELETE FROM memory_skip_rows WHERE bot_id = ? AND generation = ? AND seq = ?", botId, generation, seq);
  },
  skipped: (botId: string, generation: number, seq: number) => !!q.get("SELECT 1 FROM memory_skip_rows WHERE bot_id = ? AND generation = ? AND seq = ?", botId, generation, seq),
  /** The marked messages of a conversation generation (for the learning pass and the chat). */
  skippedSeqs: (botId: string, generation: number) => new Set(q.all<{ seq: number }>("SELECT seq FROM memory_skip_rows WHERE bot_id = ? AND generation = ?", botId, generation).map((r) => r.seq)),

  bury(botId: string, text: string) {
    const t = clip(String(text ?? "").trim(), 500);
    if (!t) return;
    q.run("INSERT INTO memory_tombstones (bot_id, text, at) VALUES (?, ?, ?)", botId, t, now());
    q.run("DELETE FROM memory_tombstones WHERE bot_id = ? AND id NOT IN (SELECT id FROM memory_tombstones WHERE bot_id = ? ORDER BY id DESC LIMIT ?)", botId, botId, MAX_TOMBSTONES);
    scrubSummaries(botId, t);
  },
  /** A fact like one the owner removed: never learned again by itself. */
  buried: (botId: string, text: string) => q.all<{ text: string }>("SELECT text FROM memory_tombstones WHERE bot_id = ?", botId).some((r) => similar(r.text, text)),
  /** The owner explicitly asked to remember it again: the tombstones it matches are lifted. */
  unbury(botId: string, text: string) {
    for (const r of q.all<{ id: number; text: string }>("SELECT id, text FROM memory_tombstones WHERE bot_id = ?", botId)) if (similar(r.text, text)) q.run("DELETE FROM memory_tombstones WHERE id = ?", r.id);
  },
  count: (botId: string) => q.get<{ n: number }>("SELECT COUNT(*) AS n FROM memory_tombstones WHERE bot_id = ?", botId)!.n,
};

/** After a note was removed: the bot's main chat proposes a fresh conversation (at most one notice per bot per hour). */
const lastProposed = new Map<string, number>();
export function proposeFreshConversation(bot: Pick<BotRecord, "id" | "userId">, at = now()) {
  if ((lastProposed.get(bot.id) ?? 0) > at - 3600_000) return false;
  lastProposed.set(bot.id, at);
  rows.append(bot, { kind: "notice", tone: "info", text: tr(users.localeOf(bot.userId), "Note removed from memory: the bot will not learn it again by itself. The current conversation may still hold it: to start clean, begin a « New conversation ».") });
  return true;
}

/**
 * Méthode d'agent, en dur: a removed note does not come back through an earlier summary. The lines that state it are
 * taken out of the bot's conversation summaries (the checkpoint at the head of its history, every conversation and
 * thread) and of the summaries kept for « Voir le résumé ». Returns how many lines went.
 */
const SUMMARY_OPEN = "<compacted-summary>";
export function scrubSummaries(botId: string, note: string): number {
  let removed = 0;
  const strip = (text: string) => text.split("\n").filter((l) => { const drop = !!l.trim() && !l.startsWith("[") && mentions(l, note); if (drop) removed++; return !drop; }).join("\n");
  for (const r of q.all<{ id: number; content: string }>("SELECT id, content FROM history WHERE bot_id = ? AND role = 'user' AND (content LIKE ? OR content LIKE ?)", botId, `%${SUMMARY_OPEN}%`, `%${SUMMARY_MARK.slice(1, 40)}%`)) {
    let blocks: { type: string; text?: string }[];
    try { blocks = JSON.parse(r.content); } catch { continue; }
    if (!Array.isArray(blocks)) continue;
    const before = removed;
    const next = blocks.map((b) => (b.type === "text" && typeof b.text === "string" && (b.text.includes(SUMMARY_OPEN) || b.text.startsWith(SUMMARY_MARK)) ? { ...b, text: strip(b.text) } : b));
    if (removed > before) q.run("UPDATE history SET content = ? WHERE id = ?", JSON.stringify(next), r.id);
  }
  for (const r of q.all<{ id: number; summary: string }>("SELECT id, summary FROM compaction_summaries WHERE bot_id = ?", botId)) {
    const before = removed, text = strip(r.summary);
    if (removed > before) q.run("UPDATE compaction_summaries SET summary = ? WHERE id = ?", text, r.id);
  }
  return removed;
}
