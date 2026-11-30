/**
 * CopilotKit l. 101 — a routine made of several parts ends with each part closed Done / Blocked / Skipped, checked by the
 * server (our own code; before, routineframe.ts only asked for it in the instruction).
 *
 *  - The parts are the routine's own instruction lines: numbered ("1.", "2)"), bulleted ("-", "*", "•") or "Étape N :".
 *    An instruction with fewer than two such lines has no checklist (nothing changes for it).
 *  - When the run's turn ends, its report is read for one status line per part: "Done:", "Blocked:", "Skipped:" (and
 *    the French "Fait :", "Bloqué :", "Sauté :"). A line is tied to a part by its number, else by the part's words, else
 *    in order when there are exactly as many lines as parts.
 *  - A part with no status: the server asks ONCE, in the run's own thread (a continuation of the run — every approval
 *    and the floor apply as usual), for the missing lines only. What is still missing after that answer is recorded as
 *    "missing", never invented. Not asked while the end check (endcheck.ts) relaunches the work: the relaunch's report
 *    is read instead.
 *  - The routine card shows the last run's list (GET /routines/:id/checklist).
 */
import type { Context, Hono } from "hono";
import { q } from "../db.js";
import { tr } from "../i18n.js";
import { fail } from "../routeinput.js";
import { routines } from "../routines.js";
import { bots, type BotRecord, type UserRecord } from "../store.js";
import { wantsEndCheck } from "./endcheck.js";
import type { Trigger, Turn } from "./loop.js";

q.run(`CREATE TABLE IF NOT EXISTS routine_checklists (run_id TEXT PRIMARY KEY, routine_id TEXT NOT NULL, bot_id TEXT NOT NULL, thread INTEGER NOT NULL DEFAULT 0,
  items TEXT NOT NULL, asked INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL)`);

export type PartStatus = "done" | "blocked" | "skipped" | "missing";
export interface ChecklistItem { part: string; status: PartStatus | null; note: string }
export const MAX_PARTS = 12;

const PART = /^\s*(?:\d{1,2}\s*[.)-]|[-*•]|(?:étape|etape|step)\s*\d{1,2}\s*[:.)-]?)\s+(\S.{1,300})$/i;
/** The parts of an instruction (null under two). */
export function checklistParts(prompt: string): string[] | null {
  const parts = prompt.split("\n").map((l) => PART.exec(l)?.[1]?.trim()).filter((p): p is string => !!p).slice(0, MAX_PARTS);
  return parts.length >= 2 ? parts : null;
}

const STATUS = /^\s*(?:[-*•]\s*)?(?:\*\*|__)?(done|fait|faite|terminé|blocked|bloqué|bloquée|bloque|skipped|sauté|sautée|saute|ignoré)(?:\*\*|__)?\s*[:：]\s*(?:\*\*|__)?\s*(.*)$/i;
const kindOf = (w: string): Exclude<PartStatus, "missing"> => (/^(done|fait|faite|terminé)$/i.test(w) ? "done" : /^(blocked|bloqu)/i.test(w) ? "blocked" : "skipped");
const words = (s: string) => new Set(s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").split(/[^a-z0-9]+/).filter((w) => w.length >= 4));

/** The status lines of a report tied to the parts; parts already closed keep their status. */
export function readStatuses(report: string, parts: string[], before: ChecklistItem[] = []): ChecklistItem[] {
  const items: ChecklistItem[] = parts.map((part, i) => before[i]?.status && before[i].status !== "missing" ? before[i] : { part, status: null, note: "" });
  const lines = report.split("\n").map((l) => STATUS.exec(l)).filter((m): m is RegExpExecArray => !!m).map((m) => ({ status: kindOf(m[1]), rest: m[2].trim() }));
  const free: typeof lines = [];
  for (const l of lines) {
    const num = /^(?:\(?(\d{1,2})[.)]|(?:étape|etape|step)\s*(\d{1,2}))/i.exec(l.rest);
    const n = num ? Number(num[1] ?? num[2]) : NaN;
    if (n >= 1 && n <= items.length && items[n - 1].status === null) { items[n - 1] = { ...items[n - 1], status: l.status, note: l.rest.slice(0, 200) }; continue; }
    const w = words(l.rest);
    let best = -1, score = 0;
    items.forEach((it, i) => {
      if (it.status !== null) return;
      const pw = words(it.part);
      if (!pw.size) return;
      const s = [...pw].filter((x) => w.has(x)).length / pw.size;
      if (s > score) { score = s; best = i; }
    });
    if (best >= 0 && score >= 0.4) items[best] = { ...items[best], status: l.status, note: l.rest.slice(0, 200) };
    else free.push(l);
  }
  // As many leftover lines as open parts: taken in order.
  const open = items.map((it, i) => (it.status === null ? i : -1)).filter((i) => i >= 0);
  if (free.length && free.length === open.length) open.forEach((i, k) => { items[i] = { ...items[i], status: free[k].status, note: free[k].rest.slice(0, 200) }; });
  return items;
}

interface Stored { run_id: string; routine_id: string; items: string; asked: number }
const load = (r: Stored): ChecklistItem[] => { try { return JSON.parse(r.items) as ChecklistItem[]; } catch { return []; } };
const save = (runId: string, items: ChecklistItem[], asked: number) => q.run("UPDATE routine_checklists SET items = ?, asked = ?, updated_at = ? WHERE run_id = ?", JSON.stringify(items), asked, Date.now(), runId);

/** The text that asks, once, for the missing lines. */
export function askText(items: ChecklistItem[]): string {
  const list = items.map((it, i) => (it.status === null ? `${i + 1}. ${it.part}` : "")).filter(Boolean).join("\n");
  return `[Routine checklist, checked by the server] Your report gives no status for these parts of the routine:\n${list}\nFor each one, write exactly one line: "Done: <number>. <what was done>", "Blocked: <number>. <why>" or "Skipped: <number>. <why>". If a part is not done yet and you can do it now, do it first. Do not redo what is already done.`;
}

/**
 * loop.ts, when a turn went through: a routine run's checklist is read; a part without a status is asked for once (a
 * continuation in the run's thread); the answer to that question closes the list. Never throws.
 */
export function maybeChecklist(bot: BotRecord, trigger: Trigger, turn: Turn, o: { taskHelper: boolean; asked: boolean }, enqueue: (botId: string, t: Trigger) => void): void {
  try {
    const thread = turn.thread;
    let runId: string | null = null, items: ChecklistItem[] = [], asked = 0;
    if (trigger.kind === "routine" && trigger.runId) {
      const routineId = q.get<{ routine_id: string }>("SELECT routine_id FROM routine_runs WHERE id = ?", trigger.runId)?.routine_id;
      const r = routineId ? routines.byId(routineId) : null;
      const parts = r ? checklistParts(r.prompt) : null;
      if (!r || !parts) return;
      runId = trigger.runId;
      items = readStatuses(turn.lastText, parts);
      q.run("INSERT OR REPLACE INTO routine_checklists (run_id, routine_id, bot_id, thread, items, asked, updated_at) VALUES (?, ?, ?, ?, ?, 0, ?)", runId, r.id, bot.id, thread, JSON.stringify(items), Date.now());
    } else if (trigger.kind === "system") {
      // A continuation in a run's thread (the question below, or an end-check relaunch): its report is read too.
      const row = q.get<Stored>("SELECT run_id, routine_id, items, asked FROM routine_checklists WHERE bot_id = ? AND thread = ? AND asked < 2 AND updated_at > ? ORDER BY updated_at DESC LIMIT 1", bot.id, thread, Date.now() - 6 * 3600_000);
      if (!row || !thread) return;
      runId = row.run_id;
      asked = row.asked;
      const prev = load(row);
      items = readStatuses(turn.lastText, prev.map((it) => it.part), prev);
    } else return;
    if (!items.some((it) => it.status === null)) { save(runId, items, 2); return; }
    if (asked >= 1 || turn.waitsUser || o.asked) {
      // Asked already (or the run waits on the owner): what is still open is recorded as missing.
      save(runId, items.map((it) => (it.status === null ? { ...it, status: "missing" as const } : it)), asked >= 1 ? 2 : asked);
      return;
    }
    save(runId, items, wantsEndCheck(bot, trigger, turn, o) ? 0 : 1);
    if (wantsEndCheck(bot, trigger, turn, o)) return; // the end check may relaunch: its report is read first
    enqueue(bot.id, { kind: "system", text: askText(items), resumeOf: "steps", thread: thread || undefined, tainted: turn.tainted || undefined, depth: turn.depth, origin: turn.origin, spendScope: turn.spendKey });
  } catch (err) { console.error(`[checklist ${bot.name}]`, (err as Error)?.message ?? err); }
}

/** The last run's list of a routine (for its card), or null. */
export function lastChecklist(routineId: string): { runId: string; items: ChecklistItem[]; updatedAt: number } | null {
  const r = q.get<Stored & { updated_at: number }>("SELECT run_id, routine_id, items, asked, updated_at FROM routine_checklists WHERE routine_id = ? ORDER BY updated_at DESC LIMIT 1", routineId);
  return r ? { runId: r.run_id, items: load(r), updatedAt: r.updated_at } : null;
}

type Env = { Variables: { user: UserRecord } };
export function registerChecklistRoutes(api: Hono<Env>) {
  api.get("/routines/:id/checklist", (c: Context<Env>) => {
    const r = routines.owned(c.get("user").id, c.req.param("id") ?? "") ?? fail(404, tr(c.get("user").locale, "That routine does not exist."));
    if (!bots.byId(r.botId)) fail(404, tr(c.get("user").locale, "That routine does not exist."));
    return c.json({ parts: checklistParts(r.prompt), last: lastChecklist(r.id) });
  });
}
