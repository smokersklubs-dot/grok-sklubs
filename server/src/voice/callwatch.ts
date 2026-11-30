/**
 * Item 5 — a call that does not stay open for nothing (our own code; idea from the call sweeps): it is hung up
 *  - when its audio never connects: no microphone frame at all NO_AUDIO_MS after the call opened (a blocked or broken
 *    microphone, a page left open), close code 4011 « no_audio »;
 *  - after a long silence: nobody spoke and the bot neither talked nor worked for SILENCE_WARN_MS → a warning (the app
 *    shows it and the call says it), then, still nothing SILENCE_HANGUP_MS − SILENCE_WARN_MS later, close code 4010
 *    « silence ». Speaking (a frame louder than SPEECH_LEVEL), the bot answering or working, or pressing a button resets it.
 * Transport-free with an injectable clock, so the tests drive it; voice/session.ts wires it to the call's socket.
 * VOICE_SILENCE_WARN_MS / VOICE_SILENCE_HANGUP_MS / VOICE_NO_AUDIO_MS change the delays (tests, unusual setups).
 */
const env = (k: string, d: number) => { const n = Number(process.env[k]); return Number.isFinite(n) && n > 0 ? n : d; };
export const SILENCE_WARN_MS = env("VOICE_SILENCE_WARN_MS", 4 * 60_000);
export const SILENCE_HANGUP_MS = Math.max(env("VOICE_SILENCE_HANGUP_MS", SILENCE_WARN_MS + 30_000), SILENCE_WARN_MS + 1000);
export const NO_AUDIO_MS = env("VOICE_NO_AUDIO_MS", 20_000);
/** Peak of a 16-bit frame that counts as someone speaking (about −20 dBFS). */
export const SPEECH_LEVEL = 3000;
export const CLOSE_SILENCE = 4010, CLOSE_NO_AUDIO = 4011;

export class CallWatch {
  private openedAt: number;
  private lastActive: number;
  private heard = false;
  private warnedAt = 0;
  private done = false;
  constructor(private d: { now?: () => number; warn: () => void; hangUp: (why: "silence" | "no_audio") => void }) {
    this.openedAt = this.lastActive = this.now();
  }
  private now() { return this.d.now ? this.d.now() : Date.now(); }
  /** A microphone frame. */
  audio(pcm: Int16Array) {
    this.heard = true;
    let peak = 0;
    for (let i = 0; i < pcm.length; i += 4) { const v = Math.abs(pcm[i]); if (v > peak) peak = v; }
    if (peak >= SPEECH_LEVEL) this.active();
  }
  /** The bot spoke, worked, or the user pressed something. */
  botActive() { this.active(); }
  private active() { this.lastActive = this.now(); this.warnedAt = 0; }
  tick() {
    if (this.done) return;
    const t = this.now();
    if (!this.heard) { if (t - this.openedAt >= NO_AUDIO_MS) { this.done = true; this.d.hangUp("no_audio"); } return; }
    if (!this.warnedAt) { if (t - this.lastActive >= SILENCE_WARN_MS) { this.warnedAt = t; this.d.warn(); } return; }
    if (t - this.warnedAt >= SILENCE_HANGUP_MS - SILENCE_WARN_MS) { this.done = true; this.d.hangUp("silence"); }
  }
}
