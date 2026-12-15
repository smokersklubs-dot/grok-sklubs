/** Per-call control fencing: a new utterance invalidates stale speech, not completed external effects. */
export class RealtimeFence {
  private epoch = 0;
  private readonly cancelled = new Set<string>();
  private stopped = false;
  private hearing = false;
  private unidentifiedUnsafe = false;

  /** Ordinary speech is steering; explicit Stop is a barrier until a new utterance starts. */
  beginSpeech() { this.hearing = true; this.stopped = false; this.epoch++; }
  endSpeech() { this.hearing = false; }
  cut(responseId: string | null, active = false) { if (responseId) this.cancelled.add(responseId); if (responseId || active) this.unidentifiedUnsafe = true; this.epoch++; }
  stop(responseId: string | null) { this.stopped = true; this.cut(responseId, true); }
  token() { return this.epoch; }
  allows(responseId?: string | null) { return !this.stopped && (responseId ? !this.cancelled.has(responseId) : true); }
  canDelegate(responseId?: string | null) { return !this.hearing && this.allows(responseId) && (responseId !== null || !this.unidentifiedUnsafe); }
  permitsUnidentifiedResponse() { return !this.unidentifiedUnsafe && this.allows(); }
  canSpeak(token: number) { return token === this.epoch && !this.hearing && this.allows(); }
  /** An early or late final answer from an older response must not flush another response's audio. */
  belongs(responseId: string | null, currentResponse: string | null) { return this.allows(responseId) && (responseId === null ? this.permitsUnidentifiedResponse() : !currentResponse || responseId === currentResponse); }
  completed(responseId: string | null, currentResponse: string | null, status?: string) {
    return this.belongs(responseId, currentResponse) && (status === undefined || status === "completed");
  }
}
