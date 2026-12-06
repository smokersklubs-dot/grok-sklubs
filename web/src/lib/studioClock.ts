import { timecode } from "./studioTimecode.ts";

/**
 * Times as people read them in the editor: « 0:07 », « 1:05 », « 1:02:09 » from one hour on; with `tenths`, the tenth of
 * a second too (« 0:07.4 »), for a paused playhead or the ruler when zoomed in. Never rounds up past the real moment:
 * 7.96 s reads « 0:07.9 » (or « 0:07 »), so a running clock never shows the next second early. The frame-accurate
 * timecode of the export (studioTimecode.ts) stays for tooltips, where editors look for it.
 */
export function clock(seconds: number, tenths = false): string {
  const tenth = Math.floor(Math.max(0, seconds) * 10 + 1e-6);
  const whole = Math.floor(tenth / 10);
  const s = whole % 60, m = Math.floor(whole / 60) % 60, h = Math.floor(whole / 3600);
  const pad = (n: number) => String(n).padStart(2, "0");
  const base = h ? h + ":" + pad(m) + ":" + pad(s) : m + ":" + pad(s);
  return tenths ? base + "." + (tenth % 10) : base;
}

/** The length of a film: rounded to the nearest second (a 12.96 s film is « 0:13 »), at least « 0:01 » when not empty. */
export function length(seconds: number): string {
  const n = Math.round(Math.max(0, seconds));
  return clock(seconds > 0 ? Math.max(1, n) : 0);
}

/** « 0:07 / 0:13 » for the viewer, with the exact timecodes kept for the tooltip. */
export function position(time: number, total: number, tenths = false) {
  return { text: clock(Math.min(time, total), tenths), total: length(total), exact: timecode(time) + " / " + timecode(total) };
}
