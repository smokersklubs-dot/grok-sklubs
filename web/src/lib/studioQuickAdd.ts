import type { Story } from "./studioStory.ts";
import { duration } from "./studioStory.ts";
import { MAX_STUDIO_CAPTIONS } from "../../../server/src/studiocaptions.ts";

const round = (n: number) => Math.round(n * 1000) / 1000;

/**
 * « + Texte »: a new text on screen (a subtitle cue: the preview and the export already draw them), `seconds` long or
 * up to the next one. It goes at the playhead when there is room (half a second at least), else in the first free
 * moment after it, else in the last one before it; null when the film has no free half second left.
 */
export function captionAt(story: Story, time: number, text: string, seconds = 2): { story: Story; index: number } | null {
  const cues = story.captions ?? [];
  const total = duration(story);
  if (cues.length >= MAX_STUDIO_CAPTIONS || !text.trim()) return null;
  const at = Math.max(0, Math.min(time, total));
  // The free moments between texts, in order: [from, to].
  const gaps: [number, number][] = [];
  let from = 0;
  for (const c of cues) { if (c.start - from >= 0.5) gaps.push([from, c.start]); from = Math.max(from, c.end); }
  if (total - from >= 0.5) gaps.push([from, total]);
  const here = gaps.find(([a, b]) => b - Math.max(a, at) >= 0.5 && b > at);
  const gap = here ?? gaps.at(-1);
  if (!gap) return null;
  const start = here ? Math.max(gap[0], at) : Math.max(gap[0], gap[1] - seconds);
  const end = Math.min(gap[1], start + seconds);
  const index = cues.filter(c => c.end <= start + 1e-6).length;
  const captions = [...cues.slice(0, index), { start: round(start), end: round(end), text: text.slice(0, 180) }, ...cues.slice(index)];
  return { story: { ...story, captions }, index };
}
