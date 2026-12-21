/**
 * Browser calls (lib/call.ts): what the speech recognition's results mean for the call.
 *
 * iOS Safari, in continuous mode, rarely marks a result final: the words stay « partial » and, without this, nothing is
 * ever sent to the bot (the call stays on « T'écoute »). After SETTLE_MS without a new word, the running words count as
 * said; the caller then restarts the recognition so they are not sent twice. Pure, with injected timers, so the rule is
 * tested without a browser (web/scripts/call-settle.test.mjs).
 */

/** Silence after which words still marked « partial » count as said. */
export const SETTLE_MS = 1300;

export interface RecognitionResults {
  resultIndex: number;
  results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }>;
}

/** The finished phrases of one recognition event, and the words still being guessed. */
export function readResults(e: RecognitionResults): { finals: string[]; partial: string } {
  const finals: string[] = [];
  let partial = "";
  for (let i = e.resultIndex; i < e.results.length; i++) {
    const res = e.results[i];
    const text = (res[0]?.transcript ?? "").trim();
    if (res.isFinal) { if (text) finals.push(text); }
    else partial = `${partial} ${text}`.trim();
  }
  return { finals, partial };
}

type Timers = { set: (fn: () => void, ms: number) => number; clear: (id: number) => void };
const windowTimers: Timers = { set: (fn, ms) => window.setTimeout(fn, ms), clear: (id) => window.clearTimeout(id) };

/** Turns words that stay « partial » into a said phrase after a silence: `settle(partial)` at each event, `stop()` when listening stops. */
export class PartialSettle {
  private timer = 0;
  private readonly onSettled: (text: string) => void;
  private readonly ms: number;
  private readonly timers: Timers;
  constructor(onSettled: (text: string) => void, ms = SETTLE_MS, timers: Timers = windowTimers) {
    this.onSettled = onSettled;
    this.ms = ms;
    this.timers = timers;
  }
  /** A new event: the previous wait is dropped; still-guessed words start a new one. */
  settle(partial: string): void {
    this.stop();
    if (partial) this.timer = this.timers.set(() => { this.timer = 0; this.onSettled(partial); }, this.ms);
  }
  stop(): void {
    if (this.timer) this.timers.clear(this.timer);
    this.timer = 0;
  }
}
