/**
 * One line in front of each whisper.cpp server: it decodes one recording at a time, whoever sends it (calls, dictation,
 * voice messages, meetings). The words of a call go before the other recordings that wait; a live preview is only made
 * when nobody waits, and is skipped otherwise. A wait given up (`signal`) never reaches the service. The time spent
 * waiting counts in the caller's own time limit.
 */
export type SttRank = "call" | "other" | "preview";
interface Line { busy: boolean; waiting: { rank: SttRank; start(): void }[] }
const lines = new Map<string, Line>();

/** Runs `decode` when its turn comes on this server; null: a preview that was skipped. */
export async function inSttLine<T>(server: string, rank: SttRank, signal: AbortSignal, decode: () => Promise<T>): Promise<T | null> {
  signal.throwIfAborted();
  let line = lines.get(server);
  if (!line) lines.set(server, line = { busy: false, waiting: [] });
  const mine = line;
  if (mine.busy) {
    if (rank === "preview") return null;
    await new Promise<void>((resolve, reject) => {
      const leave = () => { mine.waiting = mine.waiting.filter((w) => w !== place); reject(signal.reason); };
      const place = { rank, start: () => { signal.removeEventListener("abort", leave); resolve(); } };
      const before = rank === "call" ? mine.waiting.findIndex((w) => w.rank !== "call") : -1;
      mine.waiting.splice(before < 0 ? mine.waiting.length : before, 0, place);
      signal.addEventListener("abort", leave, { once: true });
    });
  }
  mine.busy = true;
  try { return await decode(); }
  finally {
    const next = mine.waiting.shift();
    // The place is handed over directly: nothing slips in between.
    if (next) next.start(); else { mine.busy = false; lines.delete(server); }
  }
}
