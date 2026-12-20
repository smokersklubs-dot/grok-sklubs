/** Candidate contract shared by web, desktop and native capture adapters. Not mounted yet.
 * A provider adapter MUST assemble deltas into full segment text and supply monotonically
 * increasing revisions. Segment numbers follow audio order, not completion order.
 * This is a draft buffer only: no message submission, tools, TTS, memory or network.
 */
export interface DictationSegment { sessionId: string; segment: number; revision: number; text: string; final: boolean }
export type DictationPhase = "listening" | "draining" | "ready" | "cancelled" | "error";
export function createDictationTranscript(sessionId: string) {
  const segments = new Map<number, DictationSegment>();
  let state: DictationPhase = "listening", last: number | null = null, error: string | null = null;
  const open = () => state === "listening" || state === "draining";
  const done = () => {
    if (state !== "draining" || last === null) return;
    for (let i = 0; i <= last; i++) if (!segments.get(i)?.final) return;
    state = "ready";
  };
  return {
    accept(e: DictationSegment): boolean {
      if (!open() || e.sessionId !== sessionId || !Number.isSafeInteger(e.segment) || e.segment < 0 || e.segment >= 1024 ||
          !Number.isSafeInteger(e.revision) || e.revision < 0 || typeof e.text !== "string" || e.text.length > 20000 ||
          typeof e.final !== "boolean" || (last !== null && e.segment > last)) return false;
      const prev = segments.get(e.segment);
      if (prev?.final || (prev && prev.revision >= e.revision)) return false;
      const total = [...segments.values()].reduce((n,s) => n+s.text.length, 0) - (prev?.text.length ?? 0) + e.text.length;
      if (total > 100000) return false;
      segments.set(e.segment, { ...e }); done(); return true;
    },
    /** After capture closes, the server supplies the last committed audio segment (-1 for silence).
     * Drain has a deadline in the transport controller; expiry must call fail, never silently finalize.
     */
    stop(lastSegment: number): boolean {
      if (state !== "listening" || !Number.isSafeInteger(lastSegment) || lastSegment < -1 || lastSegment >= 1024 ||
          [...segments.keys()].some(n => n > lastSegment)) return false;
      last = lastSegment; state = "draining"; done(); return true;
    },
    cancel() { state = "cancelled"; segments.clear(); error = null; },
    fail(reason: string) { if (open()) { state = "error"; error = reason.slice(0,200); } },
    snapshot() {
      const ordered = [...segments.values()].sort((a,b) => a.segment-b.segment);
      return { sessionId, state, error, text: ordered.map(s=>s.text.trim()).filter(Boolean).join(" "),
        segments: ordered.map(s=>({ ...s })) };
    },
  };
}
