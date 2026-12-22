import type { Row } from "../shared.js";

/** Only the terminal result in the relevant conversation lane counts. A status update,
 * partial message or failed tool call is never proof of a successful reply. */
export function turnOutcome(rows: readonly Row[], lane = 0, after = -1): "error" | "reply" | null {
  for (let i = rows.length - 1; i >= 0 && rows[i].seq > after; i--) {
    const row = rows[i];
    if ((row.thread ?? 0) !== lane) continue;
    const b = row.body;
    if (b.kind === "notice" && b.tone === "error") return "error";
    if (b.kind === "notice" && b.tone === "warn") return null;
    if (b.kind === "step" || b.kind === "card") return null;
    if (b.kind === "message") {
      return b.role === "assistant" && !b.deleted && !b.streaming && (b.text.trim() || b.attachments?.length || b.page)
        ? "reply" : null;
    }
  }
  return null;
}


/** Only a turn actually witnessed from its start in a loaded, unchanged thread can trigger a short wave. */
export interface CompanionTurnMark { seq: number; generation: number; lane: number }
export interface CompanionThread { loaded: boolean; generation: number; rows: readonly Row[] }
export function markCompanionTurn(thread: CompanionThread | undefined, lane = 0): CompanionTurnMark | null {
  return thread?.loaded ? { seq: thread.rows.at(-1)?.seq ?? -1, generation: thread.generation, lane } : null;
}
export function completedCompanionReply(mark: CompanionTurnMark | null, thread: CompanionThread | undefined, awaiting: boolean): boolean {
  return !!mark && !awaiting && !!thread?.loaded && thread.generation === mark.generation && turnOutcome(thread.rows, mark.lane, mark.seq) === "reply";
}
