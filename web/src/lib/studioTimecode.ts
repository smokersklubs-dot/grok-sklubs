/** Times shown in the editor, at the export rate of 25 images per second. */
export const FPS = 25;
const pad = (n: number) => String(n).padStart(2, "0");

/**
 * Hours:minutes:seconds:images, the usual way video editors write a moment (« 00:01:05:12 » is 1 min 5 s and 12 images).
 * With `short`, the hours are left out and, for whole seconds, the images too (ruler labels).
 */
export function timecode(seconds: number, fine = true, short = false) {
  const frames = Math.round(Math.max(0, seconds) * FPS);
  const ff = frames % FPS, total = Math.floor(frames / FPS);
  const ss = total % 60, mm = Math.floor(total / 60) % 60, hh = Math.floor(total / 3600);
  if (short) return mm + ":" + pad(ss) + (fine ? ":" + pad(ff) : "");
  return pad(hh) + ":" + pad(mm) + ":" + pad(ss) + ":" + pad(ff);
}
