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

/** Distinguishes actual analyser samples from browser-synthesis timing estimates. */
export function readVoiceSample(): { kind: "none" | "measured" | "estimated"; level: number } {
  if (!speaking) return { kind: "none", level: 0 };
  return { kind: audioSource ? "measured" : "estimated", level: getVoiceLevel() };
}
