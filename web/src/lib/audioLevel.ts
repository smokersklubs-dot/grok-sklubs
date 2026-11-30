/** Read the audio actually sent to the speakers, including pauses and output gain changes. */
export function createAudioLevelSource(
  analyser: Pick<AnalyserNode, "fftSize" | "getFloatTimeDomainData">,
  now: () => number = () => performance.now(),
): () => number {
  const samples = new Float32Array(analyser.fftSize);
  let level = 0;
  let lastRead = now();
  return () => {
    analyser.getFloatTimeDomainData(samples);
    let energy = 0;
    for (const sample of samples) energy += sample * sample;
    const rms = Math.sqrt(energy / samples.length);
    // Ignore near-silence; speech with an RMS of 0.25 reaches full expression.
    const target = Number.isFinite(rms) ? Math.min(1, Math.max(0, (rms - 0.008) / 0.242)) : 0;
    const time = now();
    const elapsed = Math.max(0, time - lastRead);
    lastRead = time;
    // Time-based smoothing stays stable when several avatars read the same source in one frame.
    level = target + (level - target) * Math.exp(-elapsed / (target > level ? 35 : 90));
    if (target === 0 && level < 0.005) level = 0;
    return level;
  };
}
