/** Per-call control fencing: a new utterance invalidates stale speech, not completed external effects. */
export class RealtimeFence {
  private epoch = 0;
  private readonly retired = new Set<string>();
  private stopped = false;
  private hearing = false;
  private unidentifiedUnsafe = false;

  /** Ordinary speech is steering; explicit Stop is a barrier until a new utterance starts. */
  beginSpeech() { this.hearing = true; this.stopped = false; this.epoch++; }
  endSpeech() { this.hearing = false; }
  retire(id: string | null) { if (id) this.retired.add(id); }
  cut(responseId: string | null, active = false) {
    this.retire(responseId);
    if (responseId || active) this.unidentifiedUnsafe = true;
    this.epoch++;
  }
  /** An ordered xAI socket may omit ids. Only a terminal event draining the cancelled turn lifts the ambiguity. */
  drained() { this.unidentifiedUnsafe = false; }
  stop(responseId: string | null, active = true) { this.stopped = true; this.cut(responseId, active); }
  token() { return this.epoch; }
  allows(responseId?: string | null) { return !this.stopped && (!responseId || !this.retired.has(responseId)); }
  canDelegate(responseId?: string | null) { return !this.hearing && this.allows(responseId) && (responseId !== null || !this.unidentifiedUnsafe); }
  permitsUnidentifiedResponse() { return !this.unidentifiedUnsafe && this.allows(); }
  canSpeak(token: number) { return token === this.epoch && !this.hearing && this.allows(); }
  /** Only the active response can complete. Never accept a numbered completion with no matching start. */
  belongs(responseId: string | null, currentResponse: string | null) {
    return this.allows(responseId) && (responseId === null ? this.permitsUnidentifiedResponse() : responseId === currentResponse);
  }
  completed(responseId: string | null, currentResponse: string | null, status?: string) {
    return this.belongs(responseId, currentResponse) && (status === undefined || status === "completed");
  }
}
