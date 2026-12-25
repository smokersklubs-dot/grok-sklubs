import { emit } from "../bus.js";
import { q } from "../db.js";
import type { Memory, MemoryStatus } from "../shared.js";
import { clip, memories, users, type BotRecord } from "../store.js";
import { noteHistory } from "./memorybook.js";
import { looksSecret, sensitiveCategory } from "./sensitive.js";
import { lt } from "./looptext.js";
import { offerUndo, setMemoryUndo } from "./undoable.js";

/**
 * Pinned notes, end dates, and notes that change when the user changes their mind (audit DS-Bot #81, #82, F5; À faire
 * n° 5). Idea from DS-Bot's memory entries (`pinned`, `until`, ds-bot/src/host/memory-entries.js, Apache-2.0): our own
 * code on Sklubot's notes.
 *  - pinned: the automatic passes (learning, tidy) never change, merge or retire it; it is shown first in the prompt.
 *  - until (YYYY-MM-DD): the note holds through that day; after it, it leaves the prompt and memory_search
 *    (store.ts memories.usable) and the daily tidy archives it (memorytidy.ts). Nothing is deleted.
 *  - a change of mind in the user's own words ("finalement je préfère…", "from now on…") updates the note IN PLACE
 *    (same id, its history keeps the old words) with « Annuler » in the chat, instead of a second, duplicate note. A
 *    pinned or sensitive note is never changed this way: the "which is right?" card is shown as before.
 */
const DAY = /^\d{4}-\d{2}-\d{2}$/;
export const today = (at = Date.now()) => new Date(at).toISOString().slice(0, 10);
/** A real calendar day, or null. */
export function cleanDay(v: unknown): string | null {
  const s = String(v ?? "").trim();
  if (!DAY.test(s)) return null;
  const d = new Date(`${s}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s ? null : s;
}
export const isExpired = (m: Pick<Memory, "until">, day = today()) => !!m.until && m.until < day;
export const isPinned = (m: Pick<Memory, "pinned">) => !!m.pinned;

/** Pin / unpin, set or clear the last day. `by`: who did it (kept in the note's history). */
export function setMarks(userId: string, m: Memory, marks: { pinned?: boolean; until?: string | null }, by: "owner" | "bot"): Memory {
  if (typeof marks.pinned === "boolean" && marks.pinned !== !!m.pinned) {
    q.run("UPDATE memories SET pinned = ? WHERE id = ?", marks.pinned ? 1 : 0, m.id);
    noteHistory(m.id, m.botId, "status", m.pinned ? "pinned" : "unpinned", marks.pinned ? "pinned" : "unpinned", by);
  }
  if (marks.until !== undefined && (marks.until ?? null) !== (m.until ?? null)) {
    q.run("UPDATE memories SET until_day = ? WHERE id = ?", marks.until, m.id);
    noteHistory(m.id, m.botId, "edited", m.until ? `until ${m.until}` : "no end date", marks.until ? `until ${marks.until}` : "no end date", by);
  }
  return memories.owned(userId, m.id) ?? m;
}

/** Words with which the user says a fact changed (accents kept: they are matched on the user's own excerpt). */
export const CHANGE_OF_MIND = /(?:^|[^\p{L}\p{N}])(?:finalement|désormais|dorénavant|à partir de maintenant|maintenant je|en fait je|plutôt(?: que)?|à la place|au lieu de|je corrige|correction|je me suis tromp[ée]e?|erreur de ma part|pas \S+ mais|non,? c['’]est|plus jamais|je ne (?:\S+ ){0,2}plus|j['’]ai changé d['’]avis|changed my mind|from now on|instead|no longer|not anymore|any ?more|now i|actually i)(?![\p{L}\p{N}])/iu;
export const saysChangeOfMind = (quote: string) => CHANGE_OF_MIND.test(quote);

interface NoteState {
  botId: string; text: string; quote: string; status: MemoryStatus; category: string | null; confidence: string;
  pinned: number; until: string | null; confirmedAt: number | null; firstConfirmedAt: number | null;
}
const stateOf = (id: string): NoteState | null => q.get<NoteState>("SELECT bot_id AS botId, text, quote, status, category, confidence, pinned, until_day AS until, confirmed_at AS confirmedAt, first_confirmed_at AS firstConfirmedAt FROM memories WHERE id = ?", id) ?? null;

/**
 * The note takes the new words in place (same id, date and history: the old words stay in it). The chat gets one line
 * with « Annuler » (undoable.ts kind "memory"). Returns false when the note may not be changed automatically.
 */
export function updateInPlace(bot: BotRecord, m: Memory, text: string, quote: string, why: "changed" | "card" = "changed", until?: string | null): boolean {
  const t = clip(text.trim(), 500);
  if (!t || looksSecret(t) || looksSecret(quote) || (until != null && !cleanDay(until))) return false;
  const category = sensitiveCategory(t) ?? sensitiveCategory(quote);
  if (why === "changed" && (isPinned(m) || m.category || category || m.status !== "active")) return false;
  const before = stateOf(m.id);
  if (!before || before.botId !== bot.id || before.text !== m.text || before.status !== m.status ||
      !!before.pinned !== !!m.pinned || before.until !== (m.until ?? null)) return false;
  const by = why === "card" ? "owner" : "bot";
  const after = q.tx(() => {
    q.run("UPDATE memories SET text = ?, quote = ?, category = ?, status = 'active' WHERE id = ? AND bot_id = ?", t, clip(quote, 500), category, m.id, bot.id);
    memories.confirm(m.id);
    if (t !== m.text) noteHistory(m.id, m.botId, "edited", m.text, t, by);
    if (until !== undefined) setMarks(bot.userId, m, { until }, by);
    return stateOf(m.id)!;
  });
  const dated = (v: NoteState) => clip(v.text, 120) + (v.until ? " (" + v.until + ")" : "");
  if (why === "changed") offerUndo(bot, { kind: "memory", ref: m.id, before: { notes: [{ id: m.id, before, after }] }, text: lt(users.localeOf(bot.userId), "Memory updated: “{old}” is now “{text}”.", { old: dated(before), text: dated(after) }) });
  emit(bot.userId, { type: "memories", botId: bot.id });
  return true;
}

/** What one undoable memory change holds: each note as it was before and right after. */
export interface MemoryUndo { notes: { id: string; before: NoteState; after: NoteState }[] }

/**
 * « Annuler » of a memory change (one note, or a whole tidy batch): all of it comes back, or nothing — when a note changed
 * again since, it is left as it reads and false is returned.
 */
export function undoMemoryChange(bot: BotRecord, u: MemoryUndo): boolean {
  // Only compare fields captured by this undo (older rows did not record dates).
  const same = (a: NoteState | null, b: NoteState) => !!a && a.botId === bot.id &&
    // Heard again since (confirmed): the note still reads the same, « Annuler » still means the same.
    (Object.keys(b) as (keyof NoteState)[]).every((key) => key === "confirmedAt" || key === "firstConfirmedAt" || a[key] === b[key]);
  if (!u.notes.length || u.notes.some((n) => !same(stateOf(n.id), n.after))) return false;
  q.tx(() => {
    for (const n of u.notes) {
      const prev = { ...stateOf(n.id)!, ...n.before };
      q.run(`UPDATE memories SET text = ?, quote = ?, status = ?, confidence = ?, category = ?, until_day = ?,
        confirmed_at = ?, first_confirmed_at = ? WHERE id = ? AND bot_id = ?`,
        prev.text, prev.quote, prev.status, prev.confidence, prev.category, prev.until, prev.confirmedAt, prev.firstConfirmedAt, n.id, bot.id);
      if (n.after.until !== n.before.until) noteHistory(n.id, bot.id, "restored",
        n.after.until ? `until ${n.after.until}` : "no end date", n.before.until ? `until ${n.before.until}` : "no end date", "owner");
      noteHistory(n.id, bot.id, "restored", n.after.text, n.before.text, "owner");
    }
  });
  emit(bot.userId, { type: "memories", botId: bot.id });
  return true;
}
export const noteState = stateOf;
setMemoryUndo(undoMemoryChange);
