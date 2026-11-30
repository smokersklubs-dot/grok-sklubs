import { tokens } from "./researchsignals.js";
import type { ResearchSource } from "./researchevidence.js";

/**
 * Research results grouped into « histoires », with sources varied on purpose, and the « ce qui monte en ce moment »
 * ranking (sweep LAST30DAYS-SKILL R5 and R16; ideas from last30days' clustering and trending passes, our own code —
 * nothing copied):
 *
 *  - groupStories: sources that talk about the same thing (their titles and openings share most of their meaningful
 *    words: Jaccard ≥ STORY_SIMILARITY) form one story; a story is named by its best-ranked source, and lists how many
 *    sources and which kinds (web, Reddit, YouTube, Hacker News…) tell it. Deterministic, no model.
 *  - diversify: the order given to the synthesis and the extracts keeps the ranking but never lets one site, or one
 *    story, take the first places: at most MAX_PER_HOST sources of a site and MAX_PER_STORY of a story in the first
 *    DIVERSE_TOP; the rest follows in its own order. Nothing is dropped.
 *  - trendScore: for « ce qui monte » — engagement per day since publication (votes, comments, views), fresher first.
 */
export const STORY_SIMILARITY = 0.34;
export const MAX_PER_HOST = 2;
export const MAX_PER_STORY = 2;
export const DIVERSE_TOP = 12;
export interface StorySummary { title: string; url: string; count: number; origins: string[] }

const host = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return url; } };
const words = (s: ResearchSource) => tokens(`${s.title.replace(/^(?:Reddit|YouTube) · /, "")} ${s.text.slice(0, 300)}`);
function jaccard(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  let n = 0;
  for (const w of a) if (b.has(w)) n++;
  return n / (a.size + b.size - n);
}

/** Story index of each source (same order as `sources`, which is best first) and the stories, biggest first. */
export function groupStories(sources: readonly ResearchSource[]): { storyOf: number[]; stories: StorySummary[] } {
  const sets = sources.map(words);
  const storyOf: number[] = [];
  const heads: number[] = []; // index of the source that names each story
  sources.forEach((_, i) => {
    const k = heads.findIndex((h) => jaccard(sets[h], sets[i]) >= STORY_SIMILARITY);
    if (k >= 0) storyOf.push(k);
    else { storyOf.push(heads.length); heads.push(i); }
  });
  const stories = heads.map((h, k) => {
    const members = sources.filter((_, i) => storyOf[i] === k);
    return { title: sources[h].title.slice(0, 160), url: sources[h].url, count: members.length, origins: [...new Set(members.map((m) => m.origin ?? "web"))] };
  });
  return { storyOf, stories: [...stories].sort((a, b) => b.count - a.count || stories.indexOf(a) - stories.indexOf(b)) };
}

/** The same sources, reordered so the first DIVERSE_TOP come from several sites and several stories. */
export function diversify<S extends ResearchSource>(sources: readonly S[], storyOf: readonly number[] = groupStories(sources).storyOf): S[] {
  const first: S[] = [], later: S[] = [];
  const perHost = new Map<string, number>(), perStory = new Map<number, number>();
  sources.forEach((s, i) => {
    const h = host(s.url), st = storyOf[i] ?? i;
    if (first.length < DIVERSE_TOP && (perHost.get(h) ?? 0) < MAX_PER_HOST && (perStory.get(st) ?? 0) < MAX_PER_STORY) {
      first.push(s); perHost.set(h, (perHost.get(h) ?? 0) + 1); perStory.set(st, (perStory.get(st) ?? 0) + 1);
    } else later.push(s);
  });
  return [...first, ...later];
}

/** « Ce qui monte »: what people did with it per day since it was published (fresh and discussed first), plus relevance. */
export function trendScore(s: Pick<ResearchSource, "published" | "engagement">, rel: number, now = Date.now()): number {
  const e = s.engagement ?? {};
  const crowd = (e.points ?? 0) + (e.score ?? 0) + 2 * (e.comments ?? 0) + (e.views ?? 0) / 100 + (e.volume ?? 0) / 1000;
  const t = s.published ? Date.parse(`${s.published}T00:00:00Z`) : NaN;
  const days = Number.isFinite(t) ? Math.max(1, (now - t) / 86400_000) : 14;
  return Math.log1p(crowd / days) + rel;
}
