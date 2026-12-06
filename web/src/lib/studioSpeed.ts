/**
 * Clip speed (×0.25 to ×4) as a pure edit of the montage. The clip (and its twin: the sound of the same rush,
 * placed at the same moment) gets the new speed, so its length on the timeline changes. Later items move with it
 * (ripple), or, with « keep length », the end of the clip is trimmed instead. Word timings and subtitles inside the
 * clip are rescaled; those after it move. A speed of 1 removes the field (old projects stay byte-identical).
 */
import { clipLength, MAX_SPEED, MIN_SPEED, validClips, type StudioClip } from "../../../server/src/studioclips.ts";
import type { Story } from "./studioStory.ts";

export const SPEED_PRESETS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4] as const;
const round = (n: number) => Math.round(n * 1000) / 1000;
export const snapSpeed = (n: number) => Math.min(MAX_SPEED, Math.max(MIN_SPEED, Math.round(n * 20) / 20));

const twin = (a: StudioClip, b: StudioClip) => a.id !== b.id && a.path === b.path && a.kind !== b.kind &&
  Math.abs(a.start - b.start) < 0.001 && Math.abs(a.inPoint - b.inPoint) < 0.001 && Math.abs(a.outPoint - b.outPoint) < 0.001 && a.speed === b.speed;

export function setClipSpeed(story: Story, id: string, wanted: number, options: { keepLength?: boolean; pitch?: boolean } = {}): Story | null {
  const clip = story.clips?.find(c => c.id === id);
  if (!clip) return null;
  const speed = snapSpeed(wanted);
  const pair = new Set([id, ...story.clips!.filter(c => twin(c, clip)).map(c => c.id)]);
  const oldLength = clipLength(clip), start = clip.start, oldEnd = start + oldLength;
  // Keep length: the end is trimmed so the clip keeps its length (never past the source part it already had).
  const outPoint = options.keepLength ? round(clip.inPoint + Math.min(clip.outPoint - clip.inPoint, oldLength * speed)) : clip.outPoint;
  const newLength = (outPoint - clip.inPoint) / speed, newEnd = start + newLength, delta = round(newLength - oldLength);
  const factor = (clip.speed ?? 1) / speed;
  const apply = (c: StudioClip): StudioClip => {
    const { speed: _s, pitch: _p, ...rest } = c;
    return { ...rest, outPoint, ...(speed !== 1 ? { speed } : {}), ...(speed !== 1 && options.pitch ? { pitch: true as const } : {}) };
  };
  const ripple = !options.keepLength && Math.abs(delta) > 0.0005;
  // A film time after the change, or null when its part of the clip was trimmed away.
  const map = (t: number): number | null => t < start - 0.0005 ? t : t < oldEnd - 0.0005
    ? (start + (t - start) * factor > newEnd + 0.0005 ? null : round(start + (t - start) * factor))
    : ripple ? round(t + delta) : t;
  const clips = story.clips!.map(c => pair.has(c.id) ? apply(c) : ripple && c.start >= oldEnd - 0.001 ? { ...c, start: round(c.start + delta) } : c);
  const next: Story = { ...story, clips };
  const moved = <T extends { start: number; end: number }>(list: T[] | undefined, min: number) => {
    if (!list) return undefined;
    const out: T[] = [];
    for (const item of list) {
      const a = map(item.start), b = map(item.end);
      if (a === null) continue;
      const end = b === null ? round(newEnd) : b;
      if (end - a >= min && a >= (out.at(-1)?.end ?? 0) - 0.0005) out.push({ ...item, start: a, end });
    }
    return out;
  };
  if (story.words) { const words = moved(story.words, 0.001); if (words?.length) next.words = words; else delete next.words; }
  if (story.captions) next.captions = moved(story.captions, 0.08);
  return validClips(next.clips) ? next : null;
}
