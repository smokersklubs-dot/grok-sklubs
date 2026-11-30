import type { Memory, MemoryStatus } from "../shared.js";

/**
 * Filters of memory_search and of the Memory screen's search (sweep MEM0 « Lecture, l. 75 »: « ce que je t'ai dit ce
 * mois-ci »): a date range (the day the note was written), a status and where the note came from. Our own code.
 */
export interface NoteFilter { since?: number; until?: number; status?: MemoryStatus[]; source?: Memory["source"][] }
export const NOTE_STATUSES: MemoryStatus[] = ["active", "contested", "archived"];
export const NOTE_SOURCES: Memory["source"][] = ["chat", "learned", "import"];
/** memory_search answers at most this many characters (the rest is said, not sent). */
export const SEARCH_MAX_CHARS = 6000;

/** "YYYY-MM-DD" → ms at UTC midnight (the day after when `end`, so the day itself is included); undefined otherwise. */
export function dayMs(v: unknown, end = false): number | undefined {
  const s = typeof v === "string" ? v.trim() : "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return undefined;
  const t = Date.parse(`${s}T00:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === s ? t + (end ? 86400_000 : 0) : undefined;
}

const list = <T extends string>(v: unknown, allowed: readonly T[]): T[] | undefined => {
  const parts = (Array.isArray(v) ? v : typeof v === "string" ? v.split(",") : []).map((x) => String(x).trim()).filter((x): x is T => (allowed as readonly string[]).includes(x));
  return parts.length ? [...new Set(parts)] : undefined;
};

/** A filter from a tool's arguments or a query string (unknown values are ignored). `statuses`: the ones allowed here. */
export function noteFilter(a: Record<string, unknown>, statuses: readonly MemoryStatus[] = NOTE_STATUSES): NoteFilter {
  return { since: dayMs(a.since ?? a.from), until: dayMs(a.until ?? a.to, true), status: list(a.status, statuses), source: list(a.source, NOTE_SOURCES) };
}

export const isEmptyFilter = (f: NoteFilter) => f.since === undefined && f.until === undefined && !f.status && !f.source;

export function applyNoteFilter<N extends Pick<Memory, "createdAt" | "status" | "source">>(notes: readonly N[], f: NoteFilter): N[] {
  if (isEmptyFilter(f)) return [...notes];
  return notes.filter((m) => (f.since === undefined || m.createdAt >= f.since) && (f.until === undefined || m.createdAt < f.until) && (!f.status || f.status.includes(m.status)) && (!f.source || f.source.includes(m.source)));
}

/** A search answer kept under SEARCH_MAX_CHARS, whole lines only. */
export function capLines(lines: string[], max = SEARCH_MAX_CHARS): { content: string; cut: number } {
  const out: string[] = [];
  let n = 0;
  for (const l of lines) { if (n + l.length + 1 > max && out.length) break; out.push(l); n += l.length + 1; }
  const cut = lines.length - out.length;
  return { content: out.join("\n") + (cut ? `\n(${cut} more notes match: narrow the search with other words or dates.)` : ""), cut };
}
