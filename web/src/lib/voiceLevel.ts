/**
 * The bot's output level (0–1) for the speaking animation. Server calls supply measured audio.
 * Browser speech synthesis exposes no samples: only that fallback uses word-boundary estimates.
 */

let speaking = false;
let lastWord = 0;
let audioSource: (() => number) | null = null;

export function voiceStarted(): void {
  audioSource = null;
  speaking = true;
  lastWord = performance.now();
}

/** Kept separate from voiceStarted, which is also a SpeechSynthesis event handler. */
export function voiceAudioStarted(source: () => number): void {
  audioSource = source;
  speaking = true;
}

export function voiceWord(): void {
  lastWord = performance.now();
}

export function voiceStopped(): void {
  speaking = false;
  audioSource = null;
}

export function getVoiceLevel(): number {
  if (!speaking) return 0;
  if (audioSource) {
    const level = audioSource();
    return Number.isFinite(level) ? Math.max(0, Math.min(1, level)) : 0;
  }
  const now = performance.now();
  const sinceWord = now - lastWord;
  // A syllable-ish wobble (3–6 Hz) under an envelope that peaks just after each word starts.
  const wobble = 0.5 + 0.5 * Math.sin(now / 58) * Math.sin(now / 131 + 1.3);
  const envelope = sinceWord < 900 ? 1 - sinceWord / 1400 : 0.55;
  return Math.max(0, Math.min(1, 0.15 + 0.85 * wobble * envelope));
}

/** The user's microphone level (0–1), smoothed, for the listening aura of the full-screen call. Never stored. */
let mic = 0;
let micAt = 0;
export function micLevel(level: number): void {
  const v = Number.isFinite(level) ? Math.max(0, Math.min(1, level * 6)) : 0;
  mic = v > mic ? v : mic * 0.82 + v * 0.18;
  micAt = performance.now();
}
export function getMicLevel(): number {
  return performance.now() - micAt > 400 ? 0 : mic;
}
