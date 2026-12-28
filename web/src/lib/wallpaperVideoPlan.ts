export const MAX_SECONDS = 10;
export const VIDEO_EDGE = 1280;
const KEEP_AS_IS_BYTES = 6 * 1024 * 1024;

// A WebM produced by MediaRecorder may report Infinity until its duration can be resolved.
// A fallback trim target is not evidence that the source is short enough to preserve.
export function canKeepVideo(duration: number, bytes: number, width: number, height: number): boolean {
  return Number.isFinite(duration) && duration > 0 && duration <= MAX_SECONDS && Number.isFinite(bytes) && bytes > 0 && bytes <= KEEP_AS_IS_BYTES &&
    Number.isFinite(width) && width > 0 && width <= VIDEO_EDGE && Number.isFinite(height) && height > 0 && height <= VIDEO_EDGE;
}

// A fixed 2.5 Mbps encoder can inflate already efficient or low-frame-rate sources.
// Leave 25% of the source-byte budget for container overhead/rate-control variation.
const MAX_VIDEO_BITRATE = 2_500_000, MIN_VIDEO_BITRATE = 32_000;
export function videoBitrateForBudget(bytes: number, seconds: number): number {
  const target = Math.floor(bytes * 8 * 0.75 / seconds);
  return Number.isFinite(target) ? Math.min(MAX_VIDEO_BITRATE, Math.max(MIN_VIDEO_BITRATE, target)) : MIN_VIDEO_BITRATE;
}
