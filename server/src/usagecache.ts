/**
 * OBT-056 — how much of the prompt was served again from the provider's cache: over the last 30 days (the window of the
 * daily chart, usagedaily.ts), for the whole account, per model and per bot. The rate is cached input tokens over all
 * input tokens (`input_tokens` already counts the cached ones, usage.ts). A line without input tokens (an image, a
 * flat-priced call) is left out; a model or a bot that sent no input is not listed.
 */
import { q } from "./db.js";
import { DAILY_DAYS } from "./usagedaily.js";

const DAY = 86_400_000;
export const CACHE_ROWS = 12;

export interface CacheShare { inputTokens: number; cachedTokens: number; /** 0–1 */ rate: number }
export interface CacheReuse { days: number; total: CacheShare; byModel: (CacheShare & { model: string })[]; byBot: (CacheShare & { botId: string; name: string })[] }

const share = (input: number, cached: number): CacheShare => {
  const c = Math.max(0, Math.min(cached, input));
  return { inputTokens: input, cachedTokens: c, rate: input > 0 ? c / input : 0 };
};

export function cacheReuse(userId: string, nowMs = Date.now(), days = DAILY_DAYS): CacheReuse {
  const start = Math.floor(nowMs / DAY) * DAY - (days - 1) * DAY;
  const where = "FROM usage u WHERE u.user_id = ? AND u.at >= ? AND u.at <= ? AND u.input_tokens > 0";
  const sums = "SUM(u.input_tokens) AS i, SUM(MIN(COALESCE(u.cached_tokens, 0), u.input_tokens)) AS c";
  const all = q.get<{ i: number | null; c: number | null }>(`SELECT ${sums} ${where}`, userId, start, nowMs);
  const models = q.all<{ model: string; i: number; c: number }>(`SELECT u.model AS model, ${sums} ${where} GROUP BY u.model ORDER BY i DESC LIMIT ${CACHE_ROWS}`, userId, start, nowMs);
  const perBot = q.all<{ id: string; name: string | null; i: number; c: number }>(
    `SELECT u.bot_id AS id, (SELECT b.name FROM bots b WHERE b.id = u.bot_id) AS name, ${sums} ${where} GROUP BY u.bot_id ORDER BY i DESC LIMIT ${CACHE_ROWS}`, userId, start, nowMs);
  return {
    days,
    total: share(all?.i ?? 0, all?.c ?? 0),
    byModel: models.map((m) => ({ model: m.model, ...share(m.i, m.c) })),
    byBot: perBot.map((b) => ({ botId: b.id ?? "", name: b.name ?? "", ...share(b.i, b.c) })),
  };
}
