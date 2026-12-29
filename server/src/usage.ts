import { db, q } from "./db.js";
import { accountUsage, lastBotAccountUsage, observeAccount, type AccountIdentity } from "./subscriptionaccounts.js";
import { emit } from "./bus.js";
import { pushLater } from "./push.js";
import { tr } from "./i18n.js";
import { audit, bots, now, rows, settings, users } from "./store.js";
import type { TurnUsage } from "./llm/types.js";
import type { Engine, SubscriptionUsage, UsageSummary } from "./shared.js";
import { addSpend } from "./agent/spend.js";
import { noteCost } from "./journal.js";
import { afterUsage } from "./usagecaps.js";
import { equivalentOf, equivalentRate, equivalentUsd, pricedRate } from "./equivcost.js";

/**
 * « Coût équivalent » (equivcost.ts) and the measures of each call, on its usage line: equiv_usd (NULL: no public price
 * known), reasoning_tokens (included in output_tokens) and duration_ms. Additive columns, like usagekeys.ts key_name.
 */
for (const [name, type] of [["equiv_usd", "REAL"], ["reasoning_tokens", "INTEGER NOT NULL DEFAULT 0"], ["duration_ms", "INTEGER NOT NULL DEFAULT 0"]] as const) {
  if (!q.all<{ name: string }>("PRAGMA table_info(usage)").some((c) => c.name === name)) q.run(`ALTER TABLE usage ADD COLUMN ${name} ${type}`);
}
const count = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.round(v) : 0);

/**
 * Latest known use of each account's subscription windows (Claude Code, Codex), as the tools report it. Kept in the
 * database (subscription_usage, migration 2) so it survives a restart; the token counts of those turns are in `usage`.
 */
export function noteSubscription(userId: string, u: SubscriptionUsage) {
  // Ignore malformed timestamps and out-of-order observations from concurrent bots.
  if (!Number.isSafeInteger(u.at) || u.at <= 0) return;
  const quota = (v: number | null) => typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null;
  const reset = typeof u.resetsAt === "number" && Number.isSafeInteger(u.resetsAt) && u.resetsAt > 0 ? u.resetsAt : null;
  q.run("INSERT INTO subscription_usage (user_id, engine, five_hour, seven_day, resets_at, at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(user_id, engine) DO UPDATE SET five_hour = excluded.five_hour, seven_day = excluded.seven_day, resets_at = excluded.resets_at, at = excluded.at WHERE excluded.at > subscription_usage.at",
    userId, u.engine, quota(u.fiveHour), quota(u.sevenDay), reset, u.at);
  emit(userId, { type: "usage" });
}
/** Attribution extends the existing usage engine; failure never interrupts the model turn. */
export function noteAccountSubscription(userId: string, botId: string, u: SubscriptionUsage, identity: AccountIdentity | null) {
  try {
    const alerts = observeAccount(db,userId,botId,u,identity);
    emit(userId,{type:"usage"});
    if (!identity || !alerts.length) return;
    const bot = bots.primary(userId);
    if (!bot) return;
    const loc=users.localeOf(userId), provider=u.engine==="codex"?"ChatGPT":"Claude";
    // One notification per newly crossed window; the durable snapshot prevents repeats from another bot.
    for(const alert of alerts) {
      const window=tr(loc,alert.window==="fiveHour"?"5-hour window":"7-day window");
      const message=tr(loc,"{provider} account {account}: {threshold}% of the {window} reached.",{provider,account:identity.accountId.slice(0,8),threshold:alert.threshold,window});
      rows.append(bot,{kind:"notice",tone:"warn",text:message},0);
      pushLater(userId,{kind:"needs",title:provider,body:message,botId:bot.id,tag:"sub-quota-"+identity.accountId.slice(0,16)+"-"+alert.window});
    }
  }
  catch { console.error("[subscription usage] could not save account observation"); }
}
export const lastSubscriptionForBot = (userId: string, botId: string, engine: Engine) => lastBotAccountUsage(db,userId,botId,engine);
function subscriptionsOf(userId: string, since: number): SubscriptionUsage[] {
  const tokens = new Map(q.all<{ e: string; i: number; o: number; n: number }>(
    "SELECT CASE WHEN model LIKE 'codex:%' THEN 'codex' ELSE 'claude-code' END AS e, SUM(input_tokens) AS i, SUM(output_tokens) AS o, COUNT(*) AS n FROM usage WHERE user_id = ? AND at >= ? AND (model LIKE 'claude-code:%' OR model LIKE 'codex:%') GROUP BY e",
    userId, since).map((r) => [r.e, r]));
  return q.all<{ engine: Engine; five_hour: number | null; seven_day: number | null; resets_at: number | null; at: number }>("SELECT * FROM subscription_usage WHERE user_id = ? ORDER BY engine", userId)
    .map((r) => ({ engine: r.engine, fiveHour: r.five_hour, sevenDay: r.seven_day, resetsAt: r.resets_at, at: r.at, inputTokens: tokens.get(r.engine)?.i ?? 0, outputTokens: tokens.get(r.engine)?.o ?? 0, turns: tokens.get(r.engine)?.n ?? 0 }));
}

/** USD per million tokens: [input (not cached), output, cached input]. */
export type Prices = [number, number, number];
interface BuiltinPrice {
  provider: "anthropic" | "xai" | "openai" | "meta";
  prices: Prices;
  /** Tiered models: a request whose prompt (input tokens, cached included) reaches `atPrompt` is billed at `prices` for all its tokens. */
  over?: { atPrompt: number; prices: Prices };
}

/**
 * Built-in prices of the models the server's own keys (.env: ANTHROPIC_API_KEY, XAI_API_KEY, OPENAI_API_KEY) are set
 * up for (llm/index.ts, llm/anthropic.ts), plus the other text models those providers list and the code names
 * (llm/xai.ts: grok-4.6/4.5/4.3/4.20) and their current successors, so switching XAI_MODELS / OPENAI_MODELS to one
 * of them never falls back to "unknown". Taken ONLY from the providers' official pricing pages, first read
 * 2026-11-16 and re-read 2026-12-28 (every price below unchanged at the re-read, except the additions):
 *  - Anthropic — https://platform.claude.com/docs/en/about-claude/pricing ("Model pricing" table: base input, cache
 *    hits and refreshes, output). Claude Opus 5.6 and Sonnet 5.6 (2026-12-21) carry the 5.5 prices; Claude Haiku 5.5
 *    has a second tier for prompts over 100,000 tokens (same table).
 *    Not modelled: cache writes (1.25x / 2x input), batch, fast mode, US-only inference (1.1x) — Ollobu uses none of them.
 *  - xAI — https://docs.x.ai/docs/models (grok-4.7 and grok-4.6: input $2.00, cached input $0.50, output $6.00;
 *    grok-4.5: $2.00 / $0.30 / $6.00; grok-4.3 and the grok-4.20-0309 variants: $1.25 / $0.20 / $2.50; prompts of
 *    200k tokens or more: double for all tokens of the request). Region us-east-1/us-west-2; us-central-1 is listed
 *    10% higher on the same page — set the price in Settings → Models if your key bills there.
 *  - OpenAI — https://developers.openai.com/api/docs/pricing (Standard tier, text tokens). Current line, prompts up
 *    to 272,000 tokens (over: input and cached double, output x1.5, for the whole request): gpt-6.3-astra
 *    $8.00 / cached $0.40 / output $40.00; gpt-6.2-sol $2.00 / $0.10 / $10.00; gpt-6.1-terra $1.00 / $0.05 / $5.00;
 *    gpt-6-luna $0.10 / $0.01 / $0.50. The gpt-5 family (gpt-5 $1.25 / $0.125 / $10.00; gpt-5-mini $0.25 / $0.025 /
 *    $2.00; gpt-5-nano $0.05 / $0.005 / $0.40) was retired on 2026-12-11 and is no longer on that page: its last
 *    published prices stay here so old usage lines and a still-configured OPENAI_MODELS keep counting, but a new
 *    setup should name a gpt-6 model. Cache writes (1.25x / 2.5x input) are not modelled, as for Anthropic.
 * A model not listed here (another XAI_MODELS / OPENAI_MODELS entry, a model of another OpenAI-compatible service) has
 * NO built-in price: it is "unknown" until the instance owner sets one (model_prices). Nothing is guessed.
 * A built-in price only applies while its provider's address is the official one (an OPENAI_BASE_URL pointing to another
 * service bills its own prices for the same model names).
 */
const BUILTIN: Record<string, BuiltinPrice> = {
  "claude-fable-5-2": { provider: "anthropic", prices: [8, 40, 0.2] },
  "claude-opus-5-6": { provider: "anthropic", prices: [4, 20, 0.2] },
  "claude-opus-5-5": { provider: "anthropic", prices: [4, 20, 0.2] },
  "claude-sonnet-5-6": { provider: "anthropic", prices: [2, 10, 0.1] },
  "claude-sonnet-5-5": { provider: "anthropic", prices: [2, 10, 0.1] },
  "claude-haiku-5-5": { provider: "anthropic", prices: [0.1, 0.5, 0.01], over: { atPrompt: 100_001, prices: [0.5, 2.5, 0.05] } },
  "grok-4.7": { provider: "xai", prices: [2, 6, 0.5], over: { atPrompt: 200_000, prices: [4, 12, 1] } },
  "grok-4.6": { provider: "xai", prices: [2, 6, 0.5], over: { atPrompt: 200_000, prices: [4, 12, 1] } },
  "grok-4.5": { provider: "xai", prices: [2, 6, 0.3], over: { atPrompt: 200_000, prices: [4, 12, 0.6] } },
  "grok-4.3": { provider: "xai", prices: [1.25, 2.5, 0.2], over: { atPrompt: 200_000, prices: [2.5, 5, 0.4] } },
  "grok-4.20-0309-reasoning": { provider: "xai", prices: [1.25, 2.5, 0.2], over: { atPrompt: 200_000, prices: [2.5, 5, 0.4] } },
  "grok-4.20-0309-non-reasoning": { provider: "xai", prices: [1.25, 2.5, 0.2], over: { atPrompt: 200_000, prices: [2.5, 5, 0.4] } },
  "grok-4.20-multi-agent-0309": { provider: "xai", prices: [1.25, 2.5, 0.2], over: { atPrompt: 200_000, prices: [2.5, 5, 0.4] } },
  "gpt-6.3-astra": { provider: "openai", prices: [8, 40, 0.4], over: { atPrompt: 272_001, prices: [16, 60, 0.8] } },
  "gpt-6.2-sol": { provider: "openai", prices: [2, 10, 0.1], over: { atPrompt: 272_001, prices: [4, 15, 0.2] } },
  "gpt-6.1-terra": { provider: "openai", prices: [1, 5, 0.05], over: { atPrompt: 272_001, prices: [2, 7.5, 0.1] } },
  "gpt-6-luna": { provider: "openai", prices: [0.1, 0.5, 0.01], over: { atPrompt: 272_001, prices: [0.2, 0.75, 0.02] } },
  "gpt-5": { provider: "openai", prices: [1.25, 10, 0.125] },
  "gpt-5-mini": { provider: "openai", prices: [0.25, 2, 0.025] },
  "gpt-5-nano": { provider: "openai", prices: [0.05, 0.4, 0.005] },
  // Meta Model API (dev.meta.ai), prix lus le 2026-12-28 : Muse Wonder $4 / caché $0.20 / sortie $20 ;
  // Muse Spark 1.3 $1.25 / caché $0.15 / sortie $4.25. Les variantes « -contributor » (Meta peut entraîner
  // sur les prompts) ne sont volontairement pas tarifées ni proposées.
  "muse-wonder-1.0": { provider: "meta", prices: [4, 20, 0.2] },
  "muse-spark-1.3": { provider: "meta", prices: [1.25, 4.25, 0.15] },
};
export const PRICE_SOURCES = {
  anthropic: "https://platform.claude.com/docs/en/about-claude/pricing",
  xai: "https://docs.x.ai/docs/models",
  openai: "https://developers.openai.com/api/docs/pricing",
  meta: "https://dev.meta.ai/docs/pricing-rate-limits",
  checkedOn: "2026-12-28",
} as const;
/**
 * Magpie audit item 6: which built-in prices have an official machine-readable source (checked 2026-11-30).
 * - xAI: GET https://api.x.ai/v1/models lists the models "including … pricing" (pricerefresh.ts refreshes them).
 * - Anthropic: GET /v1/models has no price field (https://platform.claude.com/docs/en/api/models/list) — built-in only.
 * - OpenAI: GET /v1/models gives "basic information" only, no price
 *   (https://developers.openai.com/api/reference/resources/models/methods/list) — built-in only.
 * OpenRouter's prices come from its own catalog (openrouter.ts). Built-in prices older than PRICE_STALE_DAYS are flagged
 * in Settings → Models (pricerefresh.ts priceFreshness).
 */
export const builtinModels = (): string[] => Object.keys(BUILTIN);
export const builtinPrice = (model: string): { provider: BuiltinPrice["provider"]; prices: Prices; over?: { atPrompt: number; prices: Prices } } | null => BUILTIN[model] ?? null;

/** Prices read from a provider's official list (pricerefresh.ts), for the server's own providers at their official address. */
export interface LivePrice { provider: BuiltinPrice["provider"]; prices: Prices; over?: { atPrompt: number; prices: Prices }; source: string; fetchedAt: number }
let liveSource: (model: string) => LivePrice | null = () => null;
export const setLivePriceSource = (fn: (model: string) => LivePrice | null) => { liveSource = fn; };

const OFFICIAL: Record<BuiltinPrice["provider"], [string, string]> = {
  anthropic: ["ANTHROPIC_BASE_URL", "api.anthropic.com"],
  xai: ["XAI_BASE_URL", "api.x.ai"],
  openai: ["OPENAI_BASE_URL", "api.openai.com"],
  meta: ["META_BASE_URL", "api.meta.ai"],
};
export function officialEndpoint(provider: BuiltinPrice["provider"]): boolean {
  const [env, host] = OFFICIAL[provider];
  const v = process.env[env];
  if (!v) return true;
  try { return new URL(v).hostname === host; } catch { return false; }
}

/**
 * The estimate used for a model without a price, per million tokens: the highest price of each kind in the built-in
 * table (any tier). Why this choice: a budget or a spend checkpoint that counts an unknown model as free never stops it
 * (what an operator's free plan cannot afford), while refusing the model outright breaks bots that work. Counting it at
 * the dearest known rate keeps the budget and the checkpoints working — they stop earlier rather than later — and the
 * screens say "coût inconnu" with the tokens, so nobody mistakes the estimate for a bill. Setting the real price
 * (Settings → Models) replaces the estimate for the calls that follow.
 */
export const UNKNOWN_ESTIMATE: Prices = (() => {
  const all = Object.values(BUILTIN).flatMap((b) => [b.prices, ...(b.over ? [b.over.prices] : [])]);
  return [0, 1, 2].map((i) => Math.max(...all.map((p) => p[i]))) as Prices;
})();
/** A refreshed price above the estimate raises it (never lowers it): an unknown model never counts below a known one. */
export function raiseUnknownEstimate(p: Prices) { for (const i of [0, 1, 2]) if (p[i] > UNKNOWN_ESTIMATE[i]) UNKNOWN_ESTIMATE[i] = p[i]; }

/** Prices the instance owner set (model_prices); they win over the built-in table. */
export const ownerPrices = {
  list: () => q.all<{ model: string; input: number | null; output: number | null; cached: number | null; note: string; updated_at: number }>("SELECT * FROM model_prices ORDER BY model"),
  get(model: string): Prices | null {
    const r = q.get<{ input: number | null; output: number | null; cached: number | null }>("SELECT input, output, cached FROM model_prices WHERE model = ?", model);
    if (!r || (r.input === null && r.output === null)) return null;
    return [r.input ?? 0, r.output ?? 0, r.cached ?? r.input ?? 0];
  },
  set(model: string, p: { input: number | null; output: number | null; cached: number | null; note?: string }, by: string) {
    if (p.input === null && p.output === null && p.cached === null) { q.run("DELETE FROM model_prices WHERE model = ?", model); return; }
    q.run("INSERT INTO model_prices (model, input, output, cached, note, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(model) DO UPDATE SET input = excluded.input, output = excluded.output, cached = excluded.cached, note = excluded.note, updated_by = excluded.updated_by, updated_at = excluded.updated_at",
      model, p.input, p.output, p.cached, (p.note ?? "").slice(0, 200), by, now());
  },
};

/** Prices the user gave for a model of their own providers (apimodels.ts), when it has some. */
let priceSource: (userId: string, model: string) => Prices | null = () => null;
export const setPriceSource = (fn: (userId: string, model: string) => Prices | null) => { priceSource = fn; };

export type PriceOrigin = "owner" | "live" | "builtin" | "user";
export interface PriceInfo { prices: Prices; over?: { atPrompt: number; prices: Prices }; origin: PriceOrigin; source?: string }

/** Where `model`'s price comes from: the owner's prices, then the provider's own refreshed list, then the built-in table (official address only for both), then the user's own providers. */
export function priceInfo(model: string, userId?: string): PriceInfo | null {
  const own = ownerPrices.get(model);
  if (own) return { prices: own, origin: "owner" };
  const live = liveSource(model);
  if (live && officialEndpoint(live.provider)) return { prices: live.prices, over: live.over, origin: "live", source: live.source };
  const b = BUILTIN[model];
  if (b && officialEndpoint(b.provider)) return { prices: b.prices, over: b.over, origin: "builtin", source: PRICE_SOURCES[b.provider] };
  const u = userId ? priceSource(userId, model) : null;
  return u ? { prices: u, origin: "user" } : null;
}

/** The (base tier) price of `model` for this user, or null when it is unknown. */
export function priceFor(model: string, userId?: string): Prices | null {
  return priceInfo(model, userId)?.prices ?? null;
}

const priced = (p: Prices, u: TurnUsage) => {
  const fresh = Math.max(0, u.inputTokens - u.cachedTokens);
  return (fresh * p[0] + u.outputTokens * p[1] + u.cachedTokens * p[2]) / 1_000_000;
};

/** A subscription tool (Claude Code, Codex): no per-token charge, its use is shown as tokens and window percentages. */
export const isSubscriptionModel = (model: string) => model.startsWith("claude-code:") || model.startsWith("codex:") || model.startsWith("acp:");

/** The real cost of a call (0 when the price is unknown: see costEstimate). */
export function costOf(model: string, u: TurnUsage, userId?: string): number {
  const info = priceInfo(model, userId);
  if (!info) return 0;
  const p = info.over && u.inputTokens >= info.over.atPrompt ? info.over.prices : info.prices;
  return priced(p, u);
}

/** How a call is priced: its cost, the status written to `usage`, and the conservative estimate for an unknown price. */
export function costEstimate(model: string, u: TurnUsage, userId?: string): { cost: number; status: "priced" | "unknown" | "subscription"; estimate: number } {
  if (u.unavailable) return { cost: 0, status: "unknown", estimate: priced(UNKNOWN_ESTIMATE, u) };
  if (u.freeTrial) return { cost: 0, status: "priced", estimate: 0 };
  if (isSubscriptionModel(model)) return { cost: 0, status: "subscription", estimate: 0 };
  if (model === "demo") return { cost: 0, status: "priced", estimate: 0 }; // the built-in demonstration model is free
  if (priceInfo(model, userId)) return { cost: costOf(model, u, userId), status: "priced", estimate: 0 };
  return { cost: 0, status: "unknown", estimate: priced(UNKNOWN_ESTIMATE, u) };
}

/** Accounts already told this month that a model's price or token usage is unknown. */
const unknownWarned = new Set<string>();

/** Who started the bot's running turn (loop.ts registers it; usage.ts cannot import loop.ts). */
let actorHook: (botId: string) => string | null = () => null;
export const setActorHook = (fn: (botId: string) => string | null) => { actorHook = fn; };

/**
 * Hosted mode (hosted.ts): who pays for a usage line — "operator", "own" or "subscription". Without hosted mode it says
 * nothing ("") and the line is written exactly as before.
 */
let payerHook: (userId: string, model: string, u: TurnUsage, status: string) => string = () => "";
export const setPayerHook = (fn: typeof payerHook) => { payerHook = fn; };

/** Writes the name of the key that paid on the line just inserted (usagekeys.ts). */
let keyHook: (model: string, u: TurnUsage) => void = () => {};
export const setUsageKeyHook = (fn: typeof keyHook) => { keyHook = fn; };

/** Usage caps (usagecaps.ts) hear of every usage line, for their warning and their "reached" card; never fails the line. */
const told = (userId: string, botId: string) => { try { afterUsage(userId, botId); } catch (err) { console.error("[usage caps]", err); } };

/** `costUsd`: the price the service itself reported (e.g. a video), used instead of our token price list. */
export function record(userId: string, botId: string, model: string, u: TurnUsage, costUsd?: number) {
  // A cost the provider reported for this very call (OpenRouter's usage.cost) wins over the listed token prices.
  const reported = costUsd ?? (typeof u.costUsd === "number" && Number.isFinite(u.costUsd) && u.costUsd >= 0 ? u.costUsd : undefined);
  const base = reported !== undefined ? { cost: reported, status: "reported" as const, estimate: 0 } : costEstimate(model, u, userId);
  // A call that ended before its result (agent/cutcalls.ts): its counts are not final, whatever the price.
  const e = u.partial && base.status !== "unknown" ? { ...base, status: "estimated" as const } : base;
  const payer = payerHook(userId, model, u, e.status);
  // actor_id (wave 6): the workspace member whose message started the turn, for per-member usage (null: the owner).
  const inserted = payer ? q.run("INSERT INTO usage (user_id, bot_id, at, model, input_tokens, output_tokens, cached_tokens, cost_usd, actor_id, price_status, est_cost_usd, payer) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    userId, botId, now(), model, u.inputTokens, u.outputTokens, u.cachedTokens, e.cost, actorHook(botId), e.status, e.estimate, payer)
  : q.run("INSERT INTO usage (user_id, bot_id, at, model, input_tokens, output_tokens, cached_tokens, cost_usd, actor_id, price_status, est_cost_usd) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    userId, botId, now(), model, u.inputTokens, u.outputTokens, u.cachedTokens, e.cost, actorHook(botId), e.status, e.estimate);
  try {
    q.run("UPDATE usage SET equiv_usd = ?, reasoning_tokens = ?, duration_ms = ? WHERE rowid = ?",
      equivalentOf(model, u, e.cost), count(u.reasoningTokens), count(u.durationMs), inserted.lastInsertRowid);
  } catch (err) { console.error("[usage equivalent]", err); } // the line itself is never lost for its extra measures
  try { keyHook(model, u); } catch (err) { console.error("[usage key]", err); } // « Clé utilisée » (usagekeys.ts)
  // The task's spend checkpoint (A5) counts the same money — for an unknown price, the conservative estimate, so a
  // checkpoint still stops the work. The journal's per-action cost (A14) only ever shows real, known costs.
  addSpend(botId, e.cost + e.estimate);
  noteCost(botId, e.cost);
  emit(userId, { type: "usage" });
  if (e.status === "unknown" && !u.partial) warnUnknown(userId, model, !!u.unavailable); // a cut call may only lack the price its end would have given
  if (budgetJustNeared(userId)) {
    const main = bots.primary(userId);
    if (main) rows.append(main, { kind: "notice", tone: "warn", text: tr(users.localeOf(userId), "You have used 80% of this month's budget.") });
    audit(userId, "system", "80% of this month's budget is used");
  }  told(userId, botId);
}

/**
 * Hosted mode only: a paid service the operator's keys paid for and that reports no price (a picture, a voice minute…),
 * counted at the operator's estimate (hosted settings) like an unknown model price: est_cost_usd, status "unknown".
 */
export function recordEstimate(userId: string, botId: string, label: string, estimateUsd: number, payer: string) {
  q.run("INSERT INTO usage (user_id, bot_id, at, model, input_tokens, output_tokens, cached_tokens, cost_usd, actor_id, price_status, est_cost_usd, payer) VALUES (?, ?, ?, ?, 0, 0, 0, 0, ?, 'unknown', ?, ?)",
    userId, botId, now(), label, botId ? actorHook(botId) : null, Math.max(0, estimateUsd), payer);
  if (botId) addSpend(botId, Math.max(0, estimateUsd));
  emit(userId, { type: "usage" });
  told(userId, botId);
}

/**
 * A paid service on the account's OWN key (e.g. Fish Audio's speech, voice/fish.ts), priced from the provider's published
 * price list: one usage line with that cost (status "reported", like a price the service gives). `payer`: "own" in
 * hosted mode (the account's key pays, not the operator's), "" otherwise (written exactly as record() does).
 */
export function recordServiceCost(userId: string, botId: string, label: string, costUsd: number, payer: string) {
  const cost = Math.max(0, costUsd);
  if (payer) q.run("INSERT INTO usage (user_id, bot_id, at, model, input_tokens, output_tokens, cached_tokens, cost_usd, actor_id, price_status, est_cost_usd, payer) VALUES (?, ?, ?, ?, 0, 0, 0, ?, ?, 'reported', 0, ?)",
    userId, botId, now(), label, cost, botId ? actorHook(botId) : null, payer);
  else q.run("INSERT INTO usage (user_id, bot_id, at, model, input_tokens, output_tokens, cached_tokens, cost_usd, actor_id, price_status, est_cost_usd) VALUES (?, ?, ?, ?, 0, 0, 0, ?, ?, 'reported', 0)",
    userId, botId, now(), label, cost, botId ? actorHook(botId) : null);
  if (botId) { addSpend(botId, cost); noteCost(botId, cost); }
  emit(userId, { type: "usage" });
  told(userId, botId);
}

function warnUnknown(userId: string, model: string, missingUsage = false) {
  const key = `${userId}|${model}|${missingUsage ? "usage" : "price"}|${monthStart().label}`;
  if (unknownWarned.has(key)) return;
  unknownWarned.add(key);
  const loc = users.localeOf(userId);
  const main = bots.primary(userId);
  const text = missingUsage
    ? tr(loc, "The model {model} did not report complete token usage. Its cost is unknown; budgets and spend checkpoints may undercount this call.", { model })
    : tr(loc, "The price of the model {model} is unknown: its tokens are counted, and budgets and spend checkpoints count them at the highest known price ({in} $ / {out} $ per million tokens). The owner of this server can set its real price in Settings → Models.",
    { model, in: UNKNOWN_ESTIMATE[0], out: UNKNOWN_ESTIMATE[1] });
  if (main) rows.append(main, { kind: "notice", tone: "warn", text });
  audit(userId, "system", missingUsage ? `Incomplete token usage reported by model: ${model} (total cost unknown)` : `Model without a known price used: ${model} (counted at the conservative estimate for budgets)`);
}

function monthStart(): { start: number; label: string } {
  const d = new Date();
  return { start: Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1), label: `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}` };
}

export function summary(userId: string): UsageSummary {
  const { start, label } = monthStart();
  const names = new Map(bots.list(userId, true).map((b) => [b.id, b.name]));
  // equiv: « coût équivalent » (equivcost.ts; a line without a known public price counts its real cost), saved: what the
  // free and private models saved against it, noeq: tokens of free lines with no public price known.
  const per = q.all<{ bot_id: string; i: number; o: number; n: number; c: number; ut: number; e: number; q: number; s: number; r: number; d: number; ne: number }>(
    `SELECT bot_id, SUM(input_tokens) AS i, SUM(output_tokens) AS o, COUNT(*) AS n, SUM(cost_usd) AS c,
       SUM(CASE WHEN price_status = 'unknown' THEN input_tokens + output_tokens ELSE 0 END) AS ut, SUM(est_cost_usd) AS e,
       SUM(COALESCE(equiv_usd, cost_usd)) AS q, SUM(CASE WHEN equiv_usd > cost_usd THEN equiv_usd - cost_usd ELSE 0 END) AS s,
       SUM(reasoning_tokens) AS r, SUM(duration_ms) AS d,
       SUM(CASE WHEN equiv_usd IS NULL AND cost_usd = 0 THEN input_tokens + output_tokens ELSE 0 END) AS ne
     FROM usage WHERE user_id = ? AND at >= ? GROUP BY bot_id ORDER BY c DESC, o DESC`, userId, start);
  // Every free line is priced (« tout doit être chiffré »): a line stored without a public price is priced now, at its
  // model's price if one became known since (the OpenRouter catalog), else at a comparable model's (approximate).
  const free = q.all<{ bot_id: string; model: string; ni: number; no: number; nc: number; nt: number; t: number }>(
    `SELECT bot_id, model,
       SUM(CASE WHEN equiv_usd IS NULL THEN input_tokens ELSE 0 END) AS ni, SUM(CASE WHEN equiv_usd IS NULL THEN output_tokens ELSE 0 END) AS no,
       SUM(CASE WHEN equiv_usd IS NULL THEN cached_tokens ELSE 0 END) AS nc, SUM(CASE WHEN equiv_usd IS NULL THEN input_tokens + output_tokens ELSE 0 END) AS nt,
       SUM(input_tokens + output_tokens) AS t
     FROM usage WHERE user_id = ? AND at >= ? AND cost_usd = 0 GROUP BY bot_id, model`, userId, start);
  const extra = new Map<string, { usd: number; priced: number; approx: number }>();
  for (const f of free) {
    const own = equivalentRate(f.model);
    const x = extra.get(f.bot_id) ?? { usd: 0, priced: 0, approx: 0 };
    if ((f.nt ?? 0) > 0) {
      const rate = pricedRate(f.model);
      if (rate) {
        x.usd += equivalentUsd(rate, { inputTokens: f.ni ?? 0, outputTokens: f.no ?? 0, cachedTokens: f.nc ?? 0 });
        x.priced += f.nt;
        if (rate.approximate) x.approx += f.nt;
      }
    }
    // Lines already priced at insert: approximate when their model's own rate is (e.g. a quantised private model).
    if (own?.approximate) x.approx += (f.t ?? 0) - (f.nt ?? 0);
    extra.set(f.bot_id, x);
  }
  const byBot = per.map((r) => {
    const x = extra.get(r.bot_id) ?? { usd: 0, priced: 0, approx: 0 };
    return { botId: r.bot_id, name: names.get(r.bot_id) ?? "Removed bot", inputTokens: r.i, outputTokens: r.o, turns: r.n, costUsd: r.c, unknownTokens: r.ut ?? 0, estimatedUsd: r.e ?? 0,
      equivalentUsd: (r.q ?? 0) + x.usd, savedUsd: (r.s ?? 0) + x.usd, reasoningTokens: r.r ?? 0, durationMs: r.d ?? 0,
      noEquivalentTokens: Math.max(0, (r.ne ?? 0) - x.priced), approxEquivalentTokens: x.approx };
  });
  const totals = byBot.reduce((a, b) => ({ inputTokens: a.inputTokens + b.inputTokens, outputTokens: a.outputTokens + b.outputTokens, turns: a.turns + b.turns, costUsd: a.costUsd + b.costUsd, unknownTokens: a.unknownTokens + b.unknownTokens, estimatedUsd: a.estimatedUsd + b.estimatedUsd,
    equivalentUsd: a.equivalentUsd + b.equivalentUsd, savedUsd: a.savedUsd + b.savedUsd, reasoningTokens: a.reasoningTokens + b.reasoningTokens, durationMs: a.durationMs + b.durationMs, noEquivalentTokens: a.noEquivalentTokens + b.noEquivalentTokens, approxEquivalentTokens: (a.approxEquivalentTokens ?? 0) + (b.approxEquivalentTokens ?? 0) }),
    { inputTokens: 0, outputTokens: 0, turns: 0, costUsd: 0, unknownTokens: 0, estimatedUsd: 0, equivalentUsd: 0, savedUsd: 0, reasoningTokens: 0, durationMs: 0, noEquivalentTokens: 0, approxEquivalentTokens: 0 } as UsageSummary["totals"]);
  const unknownModels = q.all<{ model: string }>("SELECT DISTINCT model FROM usage WHERE user_id = ? AND at >= ? AND price_status = 'unknown' ORDER BY model", userId, start).map((r) => r.model);
  const budgetUsd = settings.budget(userId);
  // The budget meter counts the conservative estimate of unknown prices too (see UNKNOWN_ESTIMATE).
  const counted = totals.costUsd + totals.estimatedUsd;
  return { month: label, totals, byBot, budgetUsd, subscriptions: subscriptionsOf(userId, start), subscriptionAccounts: accountUsage(db,userId), unknownModels, nearBudget: budgetUsd !== null && budgetUsd > 0 && counted >= budgetUsd * 0.8 };
}

/** Returns true exactly once per month: the first time spending passes 80% of the budget. */
export function budgetJustNeared(userId: string): boolean {
  const s = summary(userId);
  if (!s.nearBudget || settings.budgetWarned(userId) === s.month) return false;
  settings.setBudgetWarned(userId, s.month);
  return true;
}

export function csv(userId: string): string {
  const names = new Map(bots.list(userId, true).map((b) => [b.id, b.name]));
  const lines = q.all<any>("SELECT * FROM usage WHERE user_id = ? AND at >= ? ORDER BY at", userId, monthStart().start)
    .map((r) => [new Date(r.at).toISOString(), `"${(names.get(r.bot_id) ?? "Removed bot").replace(/"/g, '""')}"`, r.model, r.input_tokens, r.output_tokens, r.cached_tokens, r.cost_usd.toFixed(6), r.price_status || "", (r.est_cost_usd ?? 0).toFixed(6), r.equiv_usd === null || r.equiv_usd === undefined ? "" : Number(r.equiv_usd).toFixed(6), r.reasoning_tokens ?? 0, r.duration_ms ?? 0].join(","));
  return ["time,bot,model,input_tokens,output_tokens,cached_tokens,cost_usd,price_status,estimated_usd_if_unknown,equivalent_usd,reasoning_tokens,duration_ms", ...lines].join("\n") + "\n";
}

/**
 * What this month's spending counts as for budgets: known costs plus the conservative estimate of calls whose price is
 * unknown (est_cost_usd, see UNKNOWN_ESTIMATE). Also used by the paid third-party tools' budget check (thirdparty.ts).
 */
export function spentThisMonth(userId: string, since = monthStart().start): number {
  return q.get<{ c: number | null }>("SELECT SUM(cost_usd + est_cost_usd) AS c FROM usage WHERE user_id = ? AND at >= ?", userId, since)?.c ?? 0;
}

/** True when a monthly budget is set and already spent (unknown prices counted at their conservative estimate). */
export function overBudget(userId: string): boolean {
  const budget = settings.budget(userId);
  if (budget === null) return false;
  return spentThisMonth(userId) >= budget;
}
