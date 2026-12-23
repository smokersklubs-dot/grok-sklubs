/** Presentation-only response to rendered audio, shared by web and native.
 * This is an energy envelope, NOT a phoneme/viseme prediction.
 */
export const SPEECH_BODY_X = -0.035;
export const SPEECH_BODY_Y = 0.055;
export const SPEECH_ATTACK_MS = 55;
export const SPEECH_RELEASE_MS = 140;
export const SPEECH_STALE_MS = 220;

/** Compress quiet-to-loud RMS into a bounded visual amplitude, with an explicit silence floor. */
export function companionSpeechEnergy(level: number): number {
  if (!Number.isFinite(level) || level <= 0.018) return 0;
  return Math.sqrt(Math.min(1, (level - 0.018) / 0.30));
}
