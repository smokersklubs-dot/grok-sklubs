/** Local DSP candidates, not gender guarantees or trained speaker identities.
 * FFmpeg reference: https://ffmpeg.org/ffmpeg-filters.html#rubberband
 * Resampling approximates a formant change; Rubber Band compensates pitch/tempo.
 * A real voice must be auditioned before any quality claim or catalogue publication.
 */
export const VOICE_VARIANT_PRESETS = {
  mascdeep: { pitchSemitones: -4, formantRatio: 0.92, tempo: 0.96 },
  mascwarm: { pitchSemitones: -2, formantRatio: 0.96, tempo: 1 },
  neutral: { pitchSemitones: 0, formantRatio: 1, tempo: 1 },
  femsoft: { pitchSemitones: 3, formantRatio: 1.08, tempo: 0.98 },
  fembright: { pitchSemitones: 5, formantRatio: 1.12, tempo: 1.04 },
  narrator: { pitchSemitones: -1, formantRatio: 0.98, tempo: 0.94 },
} as const;

export type VoiceVariantPreset = keyof typeof VOICE_VARIANT_PRESETS;
export type VoiceVariant = { preset: VoiceVariantPreset; pitchSemitones: number; formantRatio: number; tempo: number; filter: string };

export function voiceVariant(a: { preset?: unknown; pitchSemitones?: unknown; formantRatio?: unknown; tempo?: unknown }): VoiceVariant | { error: string } {
  const preset = a.preset ?? "neutral";
  if (typeof preset !== "string" || !Object.hasOwn(VOICE_VARIANT_PRESETS, preset)) return { error: "Unknown voice variant preset." };
  const chosen = VOICE_VARIANT_PRESETS[preset as VoiceVariantPreset];
  const values = { pitchSemitones: a.pitchSemitones ?? chosen.pitchSemitones, formantRatio: a.formantRatio ?? chosen.formantRatio, tempo: a.tempo ?? chosen.tempo };
  for (const [key, min, max] of [["pitchSemitones", -7, 7], ["formantRatio", 0.88, 1.18], ["tempo", 0.8, 1.2]] as const) {
    const value = values[key];
    if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) return { error: `${key} must be a finite number between ${min} and ${max}.` };
  }
  const { pitchSemitones, formantRatio, tempo } = values as { pitchSemitones: number; formantRatio: number; tempo: number };
  const rate = Math.round(24000 * formantRatio);
  // Use the effective rounded ratio to avoid a residual pitch/tempo offset.
  const ratio = rate / 24000;
  const filter = `aresample=24000,asetrate=${rate},aresample=24000,rubberband=tempo=${(tempo / ratio).toFixed(9)}:pitch=${(2 ** (pitchSemitones / 12) / ratio).toFixed(9)}:formant=preserved:pitchq=quality,alimiter=limit=0.95`;
  return { preset: preset as VoiceVariantPreset, pitchSemitones, formantRatio, tempo, filter };
}
