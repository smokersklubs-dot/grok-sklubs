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
import { clip, now, rows, users, setSummaryFilter, type BotRecord } from "../store.js";
import { joinDigits, mentions, similar } from "./memorycompare.js";
import { ownerLines } from "./compactlines.js";
import { fold, tokenize } from "./recall.js";

q.run(`CREATE TABLE IF NOT EXISTS memory_skip_rows (
  bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE, generation INTEGER NOT NULL, seq INTEGER NOT NULL, at INTEGER NOT NULL,
  PRIMARY KEY (bot_id, generation, seq))`);
q.run(`CREATE TABLE IF NOT EXISTS memory_tombstones (
  id INTEGER PRIMARY KEY AUTOINCREMENT, bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE, text TEXT NOT NULL, at INTEGER NOT NULL)`);
q.run("CREATE INDEX IF NOT EXISTS memory_tombstones_bot ON memory_tombstones(bot_id, id)");

// No FIFO eviction: the 501st withdrawal cannot restore consent for the first one.
// Deduplicate exact requests, keep the same bot-owned rows, never share them.
q.run("CREATE INDEX IF NOT EXISTS memory_tombstones_text ON memory_tombstones(bot_id, text)");

const phrase = (text: string) => fold(text).replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** One local snapshot per read, never cached across turns. Use on model-generated
 * summaries, checkpoints, and lessons, not on the owner's original transcript.
 * A matching bullet is dropped whole: removing just one clause can invert a rule.
 * Include the original quote while available (the note can be in another language).
 * The history of a changed note remains visible to its owner, never authoritative.
 * `withdrawnOnly`: for the conversation itself and the owner's own rules. An archived or replaced note is out of date,
 * not withdrawn: a request that shares its words (« Fais le devis du client Dupont ») is still a request.
 * `saidAt` (of the returned function): when the owner wrote that line, if they did. What they write after a withdrawal is
 * a new request, even when it holds the words of the note they removed (« Livraison le mardi »).
 */
function derivativeFilter(botId: string, withdrawnOnly = false): (text: string, saidAt?: (line: string) => number | undefined) => string {
  let sources = q.all<{ text: string; quote: string | null; withdrawn?: number }>(
    `SELECT text, NULL AS quote, at AS withdrawn FROM memory_tombstones WHERE bot_id = ?
     UNION ALL SELECT text, quote, 0 FROM memories WHERE bot_id = ? AND (status = 'archived' OR until_day < date('now'))
     UNION ALL SELECT json_extract(r.body, '$.text'), NULL, s.at FROM memory_skip_rows s
       JOIN rows r ON r.bot_id = s.bot_id AND r.generation = s.generation AND r.seq = s.seq
       WHERE s.bot_id = ? AND r.kind = 'message'`, botId, botId, botId);
  // memorybook is optional in standalone workers.
  if (q.get("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'memory_history'")) {
    sources.push(...q.all<{ text: string; quote: string | null }>(
      `SELECT h.before AS text, NULL AS quote FROM memory_history h
       LEFT JOIN memories m ON m.id = h.memory_id AND m.bot_id = h.bot_id
       WHERE h.bot_id = ? AND h.action IN ('edited','restored') AND h.before IS NOT NULL AND h.before IS NOT m.text
         AND h.before NOT LIKE 'until %' AND h.before <> 'no end date'
       UNION ALL SELECT json_extract(row,'$.text'), json_extract(row,'$.quote') FROM memory_trash WHERE bot_id = ?`, botId, botId));
  }
  if (withdrawnOnly) sources = sources.filter((s) => s.withdrawn);
  if (!sources.length) return (text) => text;
  // An old expiry, archive or bin entry must not shadow an explicit renewal.
  // A withdrawal still takes precedence until the owner actually lifts it.
  const active = sources.some((s) => !s.withdrawn) ? new Set(q.all<{ text: string }>(
    "SELECT text FROM memories WHERE bot_id = ? AND status = 'active' AND (until_day IS NULL OR until_day >= date('now'))",
    botId).map((m) => m.text)) : new Set<string>();

  // Index once. Only compare candidates sharing a token with a line. Exact
  // phrases can be embedded in a longer sentence, including CJK without spaces.
  const index = new Map<string, Set<string>>();
  const exact = new Map<string, string>();
  const withdrawnAt = new Map<string, number>(); // the latest one of each
  const unindexed: string[] = [];
  for (const { text, quote, withdrawn } of sources) {
    if (!withdrawn && active.has(text)) continue;
    for (const s of [text, quote].flatMap((t) => t?.split(/\r?\n/) ?? []).map(joinDigits)) {
      if (s) withdrawnAt.set(s, Math.max(withdrawnAt.get(s) ?? 0, withdrawn || Infinity)); // an archived note has no such date
      if (!s || exact.has(s)) continue;
      const key = phrase(s);
      if (!key) continue;
      exact.set(s, key);
      const terms = tokenize(s);
      if (!terms.length) unindexed.push(s);
      for (const word of terms) {
        if (!index.has(word)) index.set(word, new Set());
        index.get(word)!.add(s);
      }
    }
  }
  const visible = (line: string, saidAt?: (line: string) => number | undefined) => {
    const written = line;
    if (!line.trim()) return true;
    line = joinDigits(line);
    const key = phrase(line);
    const candidates = new Set(unindexed);
    for (const word of tokenize(line)) for (const s of index.get(word) ?? []) candidates.add(s);
    for (const s of candidates) {
      const match = exact.get(s)!;
      if ((/[\p{Script=Han}]/u.test(match) ? key.includes(match) : ` ${key} `.includes(` ${match} `)) || mentions(line, s))
        if (!((saidAt?.(written) ?? 0) > withdrawnAt.get(s)!)) return false;
    }
    return true;
  };
  return (text, saidAt) => text.split("\n").filter((line) => visible(line, saidAt)).join("\n");
}
// Applied each time a condensed conversation is read: what the owner wrote after a withdrawal stays in it.
setSummaryFilter((botId, generation, thread) => {
  const filter = derivativeFilter(botId, true), said = ownerLines({ id: botId, generation }, thread);
  return (text) => filter(text, said);
});

export const memoryKeep = {
  derivativeFilter,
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
    q.run("UPDATE memory_tombstones SET at = ? WHERE bot_id = ? AND text = ?", now(), botId, t); // removed again: what was said since the first time goes too
    q.run("INSERT INTO memory_tombstones (bot_id, text, at) SELECT ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM memory_tombstones WHERE bot_id = ? AND text = ?)", botId, t, now(), botId, t);
  },
  /** A fact like one the owner removed: never learned again by itself. */
  buried: (botId: string, text: string) => q.all<{ text: string }>("SELECT text FROM memory_tombstones WHERE bot_id = ?", botId).some((r) => similar(r.text, text)),
  /** Corrections and archives are not permanent withdrawals. But the previously processed wording must never be
   * learned again from an earlier message, or from a tool with no fresh explicit owner source. The history is scoped
   * to this bot, including when a different thread invokes the tool. A later source or restored note stays usable.
   * Date-marker entries have no factual text; deleted notes are handled by the tombstone mechanism above.
   */
  superseded(botId: string, text: string, sourceAt = 0): boolean {
    if (!q.get("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'memory_history'")) return false;
    return q.all<{ text: string }>(
      `SELECT h.before AS text FROM memory_history h JOIN memories m ON m.id = h.memory_id AND m.bot_id = h.bot_id
        WHERE h.bot_id = ? AND h.at >= ? AND h.action IN ('edited','restored') AND h.before IS NOT NULL
          AND h.before IS NOT m.text AND h.before NOT LIKE 'until %' AND h.before <> 'no end date'
       UNION ALL SELECT m.text FROM memory_history h JOIN memories m ON m.id = h.memory_id AND m.bot_id = h.bot_id
        WHERE h.bot_id = ? AND h.at >= ? AND h.action = 'status' AND h.after = 'archived' AND m.status = 'archived'`,
      botId, sourceAt, botId, sourceAt).some(r => similar(r.text, text));
  },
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
