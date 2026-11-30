import type { Hono } from "hono";
import { changeNote, NoteError, restoreNote, trashNote } from "./agent/memorybook.js";
import { body } from "./routeinput.js";
import { emit } from "./bus.js";
import { memories, type UserRecord } from "./store.js";
import { askJournal } from "./journalask.js";
import { tr } from "./i18n.js";

/**
 * Memory panel (sweep reports DS-Bot / Hermes « mémoire lisible »): several notes at once, and « Demander au journal ».
 *   POST /memories/bulk  { ids, action: "status", status } | { ids, action: "delete" } | { ids, action: "restore" }
 *     — the same rules as one note (memorybook.ts: only the owner's notes; « Oublier » puts them in the bin, « Annuler »
 *     brings back the very same notes); at most 500 ids. The answer lists the notes done and each one's status before,
 *     so the web app's « Annuler » puts every note back as it was. Notes of other accounts are skipped (counted as
 *     missing), never touched.
 *   POST /journal/ask    { question } — journalask.ts: answered from the journal's entries only, read-only.
 */
export const MAX_BULK = 500;
const STATUSES = ["active", "contested", "archived"];

export function registerMemoryBulk(api: Hono<any>) {
  api.post("/memories/bulk", async (c) => {
    const user = c.get("user") as UserRecord;
    const b = await body(c);
    const ids = [...new Set((Array.isArray(b.ids) ? b.ids : []).filter((x: unknown): x is string => typeof x === "string" && x.length > 0 && x.length < 100))].slice(0, MAX_BULK);
    if (!ids.length) return c.json({ error: tr(user.locale, "Choose at least one note.") }, 400);
    const action = String(b.action ?? "");
    if (action === "status" && !STATUSES.includes(String(b.status))) return c.json({ error: tr(user.locale, "Unknown status.") }, 400);
    if (!["status", "delete", "restore"].includes(action)) return c.json({ error: tr(user.locale, "Unknown action.") }, 400);
    const done: string[] = [], before: Record<string, string> = {}, botsTouched = new Set<string>();
    let missing = 0;
    for (const id of ids) {
      const m = action === "restore" ? null : memories.owned(user.id, id);
      if (action !== "restore" && !m) { missing++; continue; }
      try {
        if (action === "status") { before[id] = m!.status; changeNote(user, id, { status: b.status }); }
        else if (action === "delete") { before[id] = m!.status; if (!trashNote(user.id, id)) { missing++; continue; } }
        else { const back = restoreNote(user.id, id); botsTouched.add(back.botId); }
        if (m) botsTouched.add(m.botId);
        done.push(id);
      } catch (err) { if (err instanceof NoteError) { missing++; continue; } throw err; }
    }
    for (const botId of botsTouched) emit(user.id, { type: "memories", botId });
    return c.json({ done, before, missing });
  });
  api.post("/journal/ask", async (c) => {
    const user = c.get("user") as UserRecord;
    const q = String((await body(c)).question ?? "").trim();
    if (!q) return c.json({ error: tr(user.locale, "Write a question first.") }, 400);
    return c.json({ answer: askJournal(user.id, q) });
  });
}
