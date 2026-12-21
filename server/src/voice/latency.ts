/**
 * Latence d'un tour d'appel, étape par étape, pour voir où ça traîne (journaux du serveur, et l'événement `latency`
 * envoyé à l'appli). Le chronomètre part quand la détection de parole juge que l'utilisateur a fini (après le silence
 * de fin de tour, VOICE_END_SILENCE_MS) ; chaque étape est notée une fois :
 *   stt        le texte reconnu est revenu (voix → texte)
 *   firstText  la première phrase complète de la réponse du bot est arrivée (premier morceau lisible du modèle)
 *   firstAudio le premier son de la réponse part vers le navigateur
 * Le total ressenti = silence de fin de tour + firstAudio. Aucune parole ni texte n'est écrit dans ces journaux.
 */
export type LatencyStage = "stt" | "firstText" | "firstAudio";
export interface TurnLatency { endSilenceMs: number; stt: number | null; firstText: number | null; firstAudio: number | null }

export const END_SILENCE_MS = (() => {
  const v = Number(process.env.VOICE_END_SILENCE_MS);
  return Number.isFinite(v) && v > 0 ? Math.min(2000, Math.max(300, Math.round(v))) : 800;
})();

export class TurnTimer {
  private t0 = 0;
  private marks: Partial<Record<LatencyStage, number>> = {};
  private open = false;
  /** Turns measured during this call (the last 50). */
  readonly turns: TurnLatency[] = [];
  constructor(private report: (t: TurnLatency) => void, private clock: () => number = Date.now) {}

  /** The user just finished speaking: a new turn starts (an unfinished one is reported as it is). */
  speechEnded() {
    if (this.open) this.flush();
    this.t0 = this.clock();
    this.marks = {};
    this.open = true;
  }
  mark(stage: LatencyStage) {
    if (!this.open || this.marks[stage] !== undefined) return;
    // An acknowledgement (« un instant ») is not the answer: the first audio counts once the answer has begun.
    if (stage === "firstAudio" && this.marks.firstText === undefined) return;
    this.marks[stage] = this.clock() - this.t0;
    if (stage === "firstAudio") this.flush();
  }
  /** The turn ended without audio (barge-in, nothing recognised, call closed): reported with what it reached. */
  abandon() { if (this.open && this.marks.stt !== undefined) this.flush(); else this.open = false; }

  private flush() {
    this.open = false;
    const t: TurnLatency = { endSilenceMs: END_SILENCE_MS, stt: this.marks.stt ?? null, firstText: this.marks.firstText ?? null, firstAudio: this.marks.firstAudio ?? null };
    this.turns.push(t);
    if (this.turns.length > 50) this.turns.shift();
    this.report(t);
  }
}

/** One log line, numbers only: `[voice] latency call=ab12 stt=420ms firstText=980ms firstAudio=1310ms felt=2110ms`. */
export function latencyLine(callId: string, t: TurnLatency): string {
  const f = (v: number | null) => (v == null ? "—" : `${v}ms`);
  const felt = t.firstAudio == null ? "—" : `${t.firstAudio + t.endSilenceMs}ms`;
  return `[voice] latency call=${callId.slice(-6)} stt=${f(t.stt)} firstText=${f(t.firstText)} firstAudio=${f(t.firstAudio)} endSilence=${t.endSilenceMs}ms felt=${felt}`;
}
