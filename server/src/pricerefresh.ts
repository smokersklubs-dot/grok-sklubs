import { q } from "./db.js";
import { listProviders } from "./llm/index.js";
import { xaiPerMillion } from "./modelpresets.js";
import { guardedFetch } from "./net.js";
import { builtinModels, builtinPrice, officialEndpoint, PRICE_SOURCES, raiseUnknownEstimate, setLivePriceSource, type LivePrice, type Prices } from "./usage.js";

/**
 * Magpie audit item 6 (docs/audits/AUDIT-MAGPIE.md line 40): a price table that updates itself, from OFFICIAL
 * machine-readable sources only.
 *
 * - xAI: GET https://api.x.ai/v1/models — "List all models available to the authenticating API key, including model names
 *   (ID), creation times, and pricing"; prices are integers in "USD cents per 100 million tokens"
 *   (`prompt_text_token_price`, `cached_prompt_text_token_price`, `completion_text_token_price`, their `_long_context`
 *   variants, and `long_context_threshold`: "Token count at or above which the long context prices apply")
 *   — https://docs.x.ai/developers/rest-api-reference/inference/models, read 2026-11-30. Read with the server's own
 *   XAI_API_KEY, every 6 hours, only while XAI_BASE_URL is the official address.
 * - OpenRouter: its public catalog, already re-read every 6 hours (openrouter.ts).
 * - Anthropic, OpenAI, DeepSeek: no official price endpoint found (usage.ts); their built-in prices keep the date they
 *   were read on, and Settings → Models warns when that date is older than PRICE_STALE_DAYS (45 by default).
 *
 * Never under-count: a failed, empty or unreadable answer changes nothing (the last known price stays); a refreshed price
 * above the cautious estimate raises the estimate; a model without a token price (an image model) gets none.
 */
q.run("CREATE TABLE IF NOT EXISTS live_model_prices (model TEXT PRIMARY KEY, provider TEXT NOT NULL, prices TEXT NOT NULL, over_at INTEGER, over_prices TEXT, source TEXT NOT NULL, fetched_at INTEGER NOT NULL)");

const XAI_LIST = "https://api.x.ai/v1/models";
const XAI_SOURCE = "https://docs.x.ai/developers/rest-api-reference/inference/models";
const EVERY_MS = 6 * 3_600_000;

let cache: Map<string, LivePrice> | null = null;
function load(): Map<string, LivePrice> {
  if (cache) return cache;
  cache = new Map();
  for (const r of q.all<{ model: string; provider: string; prices: string; over_at: number | null; over_prices: string | null; source: string; fetched_at: number }>("SELECT * FROM live_model_prices")) {
    try {
      const prices = JSON.parse(r.prices) as Prices;
      const over = r.over_at && r.over_prices ? { atPrompt: r.over_at, prices: JSON.parse(r.over_prices) as Prices } : undefined;
      cache.set(r.model, { provider: r.provider as LivePrice["provider"], prices, over, source: r.source, fetchedAt: r.fetched_at });
      raiseUnknownEstimate(prices); if (over) raiseUnknownEstimate(over.prices);
    } catch { /* unreadable row: ignored, the built-in price applies */ }
  }
  return cache;
}
setLivePriceSource((model) => load().get(model) ?? null);

/** The models xAI prices are kept for: those the server's xAI provider offers, and the built-in xAI ones. */
const xaiModels = () => new Set([...(listProviders().find((p) => p.id === "xai")?.models ?? []), ...builtinModels().filter((m) => builtinPrice(m)?.provider === "xai")]);

export async function refreshXaiPrices(opts: { key?: string; fetch?: typeof fetch } = {}): Promise<{ ok: boolean; count: number; detail: string }> {
  const key = (opts.key ?? process.env.XAI_API_KEY ?? "").trim();
  if (!key) return { ok: false, count: 0, detail: "no XAI_API_KEY" };
  if (!officialEndpoint("xai")) return { ok: false, count: 0, detail: "XAI_BASE_URL is not the official address" };
  try {
    const res = await (opts.fetch ?? ((u: string, i?: RequestInit) => guardedFetch(u, i)))(XAI_LIST, { headers: { authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(20_000) });
    if (!res.ok) { await res.body?.cancel().catch(() => {}); return { ok: false, count: 0, detail: `xAI answered ${res.status}` }; }
    const j = (await res.json().catch(() => null)) as { data?: Record<string, unknown>[] } | null;
    const wanted = xaiModels();
    const t = Date.now();
    const rows: [string, LivePrice][] = [];
    for (const m of Array.isArray(j?.data) ? j!.data : []) {
      const id = typeof m?.id === "string" ? m.id : "";
      const input = xaiPerMillion(m.prompt_text_token_price), output = xaiPerMillion(m.completion_text_token_price);
      if (!id || !wanted.has(id) || input === null || output === null) continue;
      const prices: Prices = [input, output, xaiPerMillion(m.cached_prompt_text_token_price) ?? input];
      // 0 or absent long-context prices mean "the standard price applies" (same page).
      const pick = (v: unknown, base: number) => { const n = xaiPerMillion(v); return n ? n : base; };
      const at = Number(m.long_context_threshold);
      const over = Number.isInteger(at) && at > 0 ? { atPrompt: at, prices: [pick(m.prompt_text_token_price_long_context, prices[0]), pick(m.completion_text_token_price_long_context, prices[1]), pick(m.cached_prompt_text_token_price_long_context, prices[2])] as Prices } : undefined;
      rows.push([id, { provider: "xai", prices, over, source: XAI_SOURCE, fetchedAt: t }]);
    }
    if (!rows.length) return { ok: false, count: 0, detail: "no priced model in xAI's list" };
    const map = load();
    for (const [id, p] of rows) {
      q.run("INSERT INTO live_model_prices (model, provider, prices, over_at, over_prices, source, fetched_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(model) DO UPDATE SET provider = excluded.provider, prices = excluded.prices, over_at = excluded.over_at, over_prices = excluded.over_prices, source = excluded.source, fetched_at = excluded.fetched_at",
        id, p.provider, JSON.stringify(p.prices), p.over?.atPrompt ?? null, p.over ? JSON.stringify(p.over.prices) : null, p.source, p.fetchedAt);
      map.set(id, p);
      raiseUnknownEstimate(p.prices); if (p.over) raiseUnknownEstimate(p.over.prices);
    }
    return { ok: true, count: rows.length, detail: "" };
  } catch (err) {
    return { ok: false, count: 0, detail: String((err as Error)?.message ?? err).slice(0, 200) };
  }
}

export const staleDays = () => { const n = Number(process.env.PRICE_STALE_DAYS ?? 45); return Number.isFinite(n) && n > 0 ? n : 45; };
const day = (t: number) => new Date(t).toISOString().slice(0, 10);

/** For Settings → Models: when this model's price was read, whether that is too old, and the built-in price it replaced. */
export function priceFreshness(model: string): { checkedOn: string | null; stale: boolean; changedFrom: Prices | null } {
  const live = load().get(model);
  const b = builtinPrice(model);
  if (live && officialEndpoint(live.provider)) {
    const changed = b && b.prices.some((v, i) => v !== live.prices[i]) ? b.prices : null;
    return { checkedOn: day(live.fetchedAt), stale: Date.now() - live.fetchedAt > staleDays() * 86_400_000, changedFrom: changed };
  }
  if (b) return { checkedOn: PRICE_SOURCES.checkedOn, stale: Date.now() - Date.parse(PRICE_SOURCES.checkedOn) > staleDays() * 86_400_000, changedFrom: null };
  return { checkedOn: null, stale: false, changedFrom: null };
}

let timer: NodeJS.Timeout | null = null;
/** Every 6 hours (first a minute after start), when the server has an xAI key. Off with NO_SCHEDULER (tests). */
export function startPriceRefresh() {
  if (timer || process.env.NO_SCHEDULER === "1" || !process.env.XAI_API_KEY) return;
  const run = () => { void refreshXaiPrices().then((r) => { if (!r.ok) console.log(`[prices] xAI prices not refreshed: ${r.detail}`); }); };
  setTimeout(run, 60_000).unref();
  timer = setInterval(run, EVERY_MS);
  timer.unref();
}
