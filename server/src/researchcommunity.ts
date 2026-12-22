import { guardedFetch } from "./net.js"; import { firstJson } from "./textdecode.js";
import { reachRead, reachSubtitles } from "./reach.js";
import type { ResearchSource } from "./researchevidence.js";
import type { BotRecord } from "./store.js";

/**
 * What people actually say, read in the deep research (sweep LAST30DAYS-SKILL S1 and S5; our own code):
 *
 *  - YouTube: the transcript of the best videos (at most VIDEOS), not only their title and description. Through the
 *    path Sklubot already has: Agent Reach's `youtube subtitle` on the bot's own computer (reach.ts reachSubtitles,
 *    read-only, the video's published subtitles). The official YouTube Data API is NOT used for this: its captions.download
 *    needs OAuth authorization by the video's owner (https://developers.google.com/youtube/v3/docs/captions/download),
 *    so it cannot read other people's videos; nothing is scraped against YouTube's terms.
 *  - Reddit: the top comments of the best threads (at most THREADS, TOP_COMMENTS each).
 *      · With the official Reddit Data API when the server owner configured an app (RESEARCH_REDDIT_CLIENT_ID and
 *        RESEARCH_REDDIT_CLIENT_SECRET): application-only OAuth, POST https://www.reddit.com/api/v1/access_token with
 *        grant_type=client_credentials (https://github.com/reddit-archive/reddit/wiki/OAuth2#application-only-oauth), then
 *        GET https://oauth.reddit.com/comments/{article}?sort=top&limit=…&depth=1 (https://www.reddit.com/dev/api#GET_comments_{article}),
 *        with a descriptive User-Agent as Reddit's API rules ask (https://github.com/reddit-archive/reddit/wiki/API).
 *      · Otherwise through Agent Reach's read-only `read` of the thread (reach.ts), as the research already does.
 *  - Everything read is untrusted evidence (the synthesis prompt says so); a failure leaves the source as it was.
 */
export const VIDEOS = 2;
export const THREADS = 2;
export const TOP_COMMENTS = 3;
export const TRANSCRIPT_CHARS = 5000;
const UA = "server:sklubot-research:1.0 (read-only research)";
const authBase = () => (process.env.RESEARCH_REDDIT_AUTH_BASE ?? "https://www.reddit.com").replace(/\/$/, "");
const apiBase = () => (process.env.RESEARCH_REDDIT_API_BASE ?? "https://oauth.reddit.com").replace(/\/$/, "");

/** The thread id of a Reddit address (…/comments/<id>/…), or null. */
export const redditThreadId = (url: string) => /\/comments\/([a-z0-9]{2,12})(?:\/|$)/i.exec(url)?.[1] ?? null;

let token: { value: string; until: number } | null = null;
async function redditToken(signal: AbortSignal): Promise<string | null> {
  const id = process.env.RESEARCH_REDDIT_CLIENT_ID, secret = process.env.RESEARCH_REDDIT_CLIENT_SECRET;
  if (!id || !secret) return null;
  if (token && token.until > Date.now()) return token.value;
  const res = await guardedFetch(`${authBase()}/api/v1/access_token`, {
    method: "POST", signal,
    headers: { authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString("base64")}`, "content-type": "application/x-www-form-urlencoded", "user-agent": UA },
    body: "grant_type=client_credentials",
  });
  if (!res.ok) { await res.body?.cancel(); return null; }
  const j = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!j.access_token) return null;
  token = { value: j.access_token, until: Date.now() + Math.max(60, (j.expires_in ?? 3600) - 60) * 1000 };
  return token.value;
}
export const resetRedditToken = () => { token = null; };

interface Comment { body: string; score: number }
/** Top comments of a thread through the official API, or null when it is not configured or did not answer. */
export async function officialTopComments(url: string, signal: AbortSignal): Promise<Comment[] | null> {
  const idOf = redditThreadId(url);
  if (!idOf) return null;
  const t = await redditToken(signal).catch(() => null);
  if (!t) return null;
  const res = await guardedFetch(`${apiBase()}/comments/${idOf}?sort=top&limit=${TOP_COMMENTS * 3}&depth=1&raw_json=1`, { signal, headers: { authorization: `Bearer ${t}`, "user-agent": UA, accept: "application/json" } });
  if (!res.ok) { await res.body?.cancel(); return null; }
  const j = (await firstJson(res)) as any[];
  const kids = Array.isArray(j) ? j[1]?.data?.children ?? [] : [];
  return kids.filter((k: any) => k?.kind === "t1" && typeof k.data?.body === "string" && !["[deleted]", "[removed]"].includes(k.data.body))
    .map((k: any) => ({ body: String(k.data.body), score: Number(k.data.score) || 0 }));
}

/** Top comments through Agent Reach's read of the thread (its items after the post), or []. */
async function reachTopComments(bot: BotRecord, url: string, signal: AbortSignal): Promise<Comment[]> {
  const env = await reachRead(bot, url, signal);
  if (!env.ok) return [];
  return (env.items ?? []).slice(1).map((i: any) => ({ body: String(i?.text ?? i?.body ?? ""), score: Number(i?.score ?? i?.ups ?? 0) || 0 })).filter((c) => c.body.trim());
}

export function withComments(s: ResearchSource, comments: Comment[]): ResearchSource {
  const top = [...comments].sort((a, b) => b.score - a.score).slice(0, TOP_COMMENTS);
  if (!top.length) return s;
  return { ...s, comments: true, text: `${s.text}\n\nTop comments:\n\n${top.map((c) => c.body.replace(/\s+/g, " ").trim().slice(0, 800)).join("\n\n")}`.slice(0, 9000) };
}

/** The sources with transcripts and top comments added to the best ones (in place, same order). */
export async function enrichCommunity(bot: BotRecord, sources: ResearchSource[], signal: AbortSignal): Promise<{ transcripts: number; comments: number }> {
  let transcripts = 0, comments = 0;
  const videos = sources.map((s, i) => [s, i] as const).filter(([s]) => s.origin === "youtube").slice(0, VIDEOS);
  const threads = sources.map((s, i) => [s, i] as const).filter(([s]) => s.origin === "reddit" && redditThreadId(s.url)).slice(0, THREADS);
  await Promise.all([
    ...videos.map(async ([s, i]) => {
      try {
        const sub = await reachSubtitles(bot, s.url, undefined, signal);
        if (sub.text.trim().length >= 40) { sources[i] = { ...s, transcript: true, text: `${s.text.slice(0, 600)}\n\nTranscript:\n\n${sub.text.replace(/\s+/g, " ").slice(0, TRANSCRIPT_CHARS)}` }; transcripts++; }
      } catch { /* no subtitles, YouTube refusing the server…: the description stays */ }
    }),
    ...threads.map(async ([s, i]) => {
      try {
        const list = (await officialTopComments(s.url, signal).catch(() => null)) ?? await reachTopComments(bot, s.url, signal);
        const next = withComments(s, list);
        if (next !== s) { sources[i] = next; comments++; }
      } catch { /* the thread stays as it was */ }
    }),
  ]);
  return { transcripts, comments };
}
