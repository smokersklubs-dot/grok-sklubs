/** Fail closed: the server must return an explicit decision for every distinct pair. */
export interface AskMatrixView {
  mode: "open" | "hierarchy";
  bots: { id: string; name: string; sectionId: string | null; lead: boolean; primary: boolean }[];
  cells: Record<string, Record<string, { ok: boolean; via: string | null }>>;
  maxHelpers: number; queued: number;
}
export function isAskMatrix(value: unknown): value is AskMatrixView {
  if (!value || typeof value !== "object") return false;
  const m = value as AskMatrixView;
  if ((m.mode !== "open" && m.mode !== "hierarchy") || !Array.isArray(m.bots) || !m.cells || typeof m.cells !== "object" ||
      !Number.isInteger(m.maxHelpers) || m.maxHelpers < 0 || !Number.isInteger(m.queued) || m.queued < 0) return false;
  if (!m.bots.every(b => b && typeof b.id === "string" && !!b.id && typeof b.name === "string")) return false;
  if (new Set(m.bots.map(b=>b.id)).size !== m.bots.length) return false;
  return m.bots.every(from => m.bots.every(to => {
    if (from.id === to.id) return true;
    const c = m.cells[from.id]?.[to.id];
    return !!c && typeof c.ok === "boolean" && (c.via === null || typeof c.via === "string");
  }));
}

export type AskMode = "open" | "hierarchy";
/** The ask-policy answers the settings panel reads (TeamAskPolicy.tsx): validate before trusting, fail closed. */
export const isAskMode = (v: unknown): v is AskMode => v === "open" || v === "hierarchy";
export const isAskLeads = (v: unknown): v is Record<string, string | null> =>
  !!v && typeof v === "object" && !Array.isArray(v) && Object.values(v as Record<string, unknown>).every((x) => x === null || typeof x === "string");
