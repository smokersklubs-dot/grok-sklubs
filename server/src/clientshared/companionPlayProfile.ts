/** Existing per-bot preferences determine attention rhythm without changing identity or autonomy. */
export function companionPlayProfile(intensity: number, still: boolean) {
  const energy = Number.isFinite(intensity) ? Math.min(1, Math.max(0, intensity)) : 0.6;
  return {
    autonomous: !still && energy > 0.08,
    minDelay: Math.round(54_000 - energy * 36_000),
    jitter: Math.round(28_000 - energy * 12_000),
  };
}
