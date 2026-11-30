import type { Context, Hono } from "hono";
import { tr } from "./i18n.js";
import { emit } from "./bus.js";
import { trashNote } from "./agent/memorybook.js";
import { applyNoteFilter, noteFilter } from "./agent/memoryfilter.js";
import { fold, rankNotes, tokenize } from "./agent/recall.js";
import type { Memory } from "./shared.js";
import { body } from "./routeinput.js";
import { audit, bots, memories, type BotRecord, type UserRecord } from "./store.js";

/**
 * The Memory screen's search, on the server (sweep MEM0 « Lecture, l. 87-88 », « Gestion, l. 99 »). The screen loaded
 * at most 500 notes and filtered them in the browser (no accent folding, wrong counters past 500). Now:
 *
 *   GET  /bots/:id/memories/search?q=&status=&source=&from=&to=&offset=&limit=
 *        → { notes, total, offset, limit, counts: { all, active, contested, archived } }
 *        Every note of the bot (no 500 cap), filtered by status (active, contested, archived; comma-separated), source
 *        (chat, learned, import) and the day it was written (from / to, YYYY-MM-DD, both included). With words: the
 *        server's ranking (recall.ts rankNotes: accents, elisions and plurals folded, BM25), archived notes included,
 *        then the notes holding a piece of a word (« 1234 » in « A-1234 »), newest first. Without words: newest first.
 *        A page of `limit` notes (at most MAX_PAGE) from `offset`; `total` counts every match.
 *   POST /bots/:id/memories/forget-all { confirm: true }
 *        « Tout oublier pour ce bot ». Without confirm: 409 with how many notes would go and where to export them first
 *        (the screen offers the export before asking). With it: every note of the bot goes into the bin (memorybook.ts
 *        trashNote: TRASH_DAYS days, « Annuler » brings the very notes back — POST /memories/bulk { action: "restore" }),
 *        and none of them is learned again by itself (tombstones, memorykeep.ts). Nothing of another bot is touched.
 *
 * Only the owner of the bot (an agent) reaches them; anyone else gets 404 (account isolation, hosted mode included).
 */
export const PAGE = 50;
export const MAX_PAGE = 200;
export const ALL_NOTES = 100_000;

export interface MemoryPage { notes: Memory[]; total: number; offset: number; limit: number; counts: { all: number; active: number; contested: number; archived: number } }

/** Every match, best first (see above). */
export function searchBotNotes(botId: string, params: Record<string, unknown>): { list: Memory[]; counts: MemoryPage["counts"] } {
  const all = memories.list(botId, ALL_NOTES);
  const counts = { all: all.length, active: 0, contested: 0, archived: 0 };
  for (const m of all) counts[m.status]++;
  const pool = applyNoteFilter(all, noteFilter(params));
  const query = String(params.q ?? "").trim().slice(0, 500);
  if (!query) return { list: pool, counts };
  // The ranking never returns archived notes: they are ranked here as if active (the screen shows them all).
  const asActive = pool.map((m) => ({ ...m, status: "active" as const, real: m }));
  const ranked = tokenize(query).length ? rankNotes(asActive, query).map((r) => r.note.real) : [];
  const seen = new Set(ranked.map((m) => m.id));
  const pieces = fold(query).split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1);
  const more = pieces.length ? pool.filter((m) => !seen.has(m.id) && pieces.some((p) => fold(m.text).includes(p))) : [];
  return { list: [...ranked, ...more], counts };
}

export function registerMemorySearchRoutes(api: Hono<any>) {
  const user = (c: Context) => c.get("user") as UserRecord;
  const ownAgent = (c: Context): BotRecord | null => { const b = bots.owned(user(c).id, c.req.param("id") ?? ""); return b && b.kind === "agent" ? b : null; };
  const missing = (c: Context) => c.json({ error: tr(user(c).locale, "That bot does not exist.") }, 404);

  api.get("/bots/:id/memories/search", (c) => {
    const b = ownAgent(c);
    if (!b) return missing(c);
    const { list, counts } = searchBotNotes(b.id, c.req.query());
    const offset = Math.max(0, Math.floor(Number(c.req.query("offset") ?? 0)) || 0);
    const limit = Math.min(MAX_PAGE, Math.max(1, Math.floor(Number(c.req.query("limit") ?? PAGE)) || PAGE));
    return c.json({ notes: list.slice(offset, offset + limit), total: list.length, offset, limit, counts } satisfies MemoryPage);
  });

  api.post("/bots/:id/memories/forget-all", async (c) => {
    const b = ownAgent(c);
    if (!b) return missing(c);
    const u = user(c);
    const ids = memories.list(b.id, ALL_NOTES).map((m) => m.id);
    if ((await body(c)).confirm !== true)
      return c.json({ error: tr(u.locale, "Confirm first: all {n} notes of this bot will go into the bin. Export them before if you want to keep a copy.", { n: ids.length }), count: ids.length, exportPath: `/bots/${b.id}/memories/export?format=md`, needsConfirm: true }, 409);
    let forgotten = 0;
    for (const id of ids) if (trashNote(u.id, id)) forgotten++;
    audit(u.id, "account", `« Tout oublier » for ${b.name}: ${forgotten} notes put in the bin`, b.id);
    emit(u.id, { type: "memories", botId: b.id });
    return c.json({ forgotten, ids });
  });
}
