import { builtinPrice, type Prices } from "./usage.js";
import { cachedOpenRouterPrice } from "./openrouter.js";
import { PUBLIC_MODEL_RATES, PUBLIC_MODEL_RATES_DATE } from "./public-model-rates.js";
import type { TurnUsage } from "./llm/types.js";

/**
 * « Coût équivalent »: what a call that cost nothing (a free model, the owner's own Qwen server, a subscription tool, a
 * local model) would have cost at the PUBLIC API price of the same model — or of the closest one, then said so
 * (`approximate`). Shown next to the real cost on the usage page, with the total « économisé ». Nothing is guessed: a
 * model with no public price we know of has no equivalent (null), and is counted as such.
 *
 * Where the prices come from, in this order:
 *  1. EQUIVALENT_RATES below (models served for free here whose public price is published elsewhere), with their source;
 *  2. the built-in official prices (usage.ts BUILTIN: Anthropic, xAI, OpenAI pages), for a subscription tool's model too;
 *  3. the reference rates (public-model-rates.ts), when not 0;
 *  4. OpenRouter's catalog when it is already in memory (openrouter.ts, a paid listing of the same model id).
 */
export interface EquivalentRate {
  /** The model whose public price is used. */
  basis: string;
  /** USD per million tokens: [input, output, cached input]. */
  prices: Prices;
  source: string;
  checkedOn: string;
  /** True when `basis` is not exactly the model used (closest model, or another quantisation of the same weights). */
  approximate: boolean;
}

/**
 * Qwen4-35B-A3B, the model of the owner's server (repository smokersklubs-dot/contabo: config/model-selection.json
 * "model_id": "Qwen/Qwen4-35B-A3B", quantisation UD-Q3_K_XL of unsloth/Qwen4-35B-A3B-GGUF, served by llama.cpp as
 * "qwen4-35b-a3b"). Public price of the same model id, read on 2026-12-08:
 *  - Alibaba Cloud Model Studio, https://www.alibabacloud.com/help/en/model-studio/model-pricing — qwen4-35b-a3b,
 *    International (Singapore), "Non-thinking and thinking modes", 0 < tokens ≤ 1M: input $0.06, output $0.36 per
 *    million tokens ("Chain-of-thought + response" billed as output). (Frankfurt/Virginia/Tokyo: $0.057 / $0.339.)
 *  - OpenRouter, https://openrouter.ai/qwen/qwen4-35b-a3b (catalog https://openrouter.ai/api/v1/models): $0.06 input,
 *    $0.36 output, $0.003 cache read per million tokens — the cache read rate used here (Model Studio gives no figure).
 * Approximate on purpose: the public price is for the provider's full-precision service; the owner runs a 3-bit
 * quantisation of the same weights on his CPU.
 */
const QWEN4_35B: EquivalentRate = {
  basis: "qwen4-35b-a3b (Alibaba Cloud Model Studio)", prices: [0.06, 0.36, 0.003],
  source: "https://www.alibabacloud.com/help/en/model-studio/model-pricing", checkedOn: "2026-12-08", approximate: true,
};
export const EQUIVALENT_RATES: Readonly<Record<string, EquivalentRate>> = {
  "qwen4-35b-a3b": QWEN4_35B,
  "qwen/qwen4-35b-a3b": QWEN4_35B,
  "qwenprive:qwen4-35b-a3b": QWEN4_35B,
  // The 9B distillation models (qwenprive:deepseek-9b, qwenprive:kimi-k3-9b) have no known public price: they stay
  // "unknown" rather than being given an invented equivalent rate.
};

/** A subscription tool's model, by name, to the official API model it stands for (usage.ts BUILTIN). */
function subscriptionBasis(model: string): { id: string; exact: boolean } | null {
  const name = model.slice(model.indexOf(":") + 1).toLowerCase();
  // An exact model id the tool reported keeps its own price (claude-opus-5-5 is not approximated by 5.6).
  const exact = builtinPrice(name);
  if (exact && ((model.startsWith("claude-code:") && exact.provider === "anthropic") || (model.startsWith("codex:") && exact.provider === "openai"))) return { id: name, exact: true };
  if (model.startsWith("claude-code:")) {
    for (const [word, id] of [["fable", "claude-fable-5-2"], ["opus", "claude-opus-5-6"], ["haiku", "claude-haiku-5-5"], ["sonnet", "claude-sonnet-5-6"]] as const) {
      if (name.includes(word)) return { id, exact: name === id };
    }
    return { id: "claude-sonnet-5-6", exact: false }; // the tool's default model (same price as 5.5)
  }
  if (model.startsWith("codex:")) {
    for (const [word, id] of [["nano", "gpt-5-nano"], ["mini", "gpt-5-mini"]] as const) if (name.includes(word)) return { id, exact: name === id };
    return { id: "gpt-5", exact: name === "gpt-5" };
  }
  return null;
}

/**
 * Last resort, so that every free call is priced (the owner's rule: « tout doit être chiffré »): a model with no public
 * price of its own (a local model, a private distillation, a free router that does not say which model answered) is
 * priced like a common low-cost model sold by an API vendor, and always shown as approximate. Basis: Qwen3.8 Flash on
 * OpenRouter, from the reference rates (public-model-rates.ts, read on PUBLIC_MODEL_RATES_DATE).
 */
const FALLBACK_BASIS = "qwen/qwen3.8-flash";
export function fallbackRate(model: string): EquivalentRate | null {
  if (!model) return null;
  const ref = PUBLIC_MODEL_RATES.find((r) => r.model === FALLBACK_BASIS);
  return ref ? { basis: `${ref.model} (${ref.provider}, prix d'un modèle comparable)`, prices: [ref.input, ref.output, ref.cached ?? ref.input], source: ref.source, checkedOn: PUBLIC_MODEL_RATES_DATE, approximate: true } : null;
}

/** The rate used on the usage page: the model's own public price, else the comparable model's (approximate). */
export function pricedRate(model: string): EquivalentRate | null {
  return equivalentRate(model) ?? fallbackRate(model);
}

/** The public rate a call of `model` (as written on its usage line) is compared with, or null when none is known. */
export function equivalentRate(model: string): EquivalentRate | null {
  if (!model) return null;
  const direct = EQUIVALENT_RATES[model] ?? EQUIVALENT_RATES[model.toLowerCase()];
  if (direct) return direct;
  const sub = subscriptionBasis(model);
  if (sub) {
    const b = builtinPrice(sub.id);
    return b ? { basis: sub.id, prices: b.prices, source: "built-in official price (usage.ts)", checkedOn: "2026-12-28", approximate: !sub.exact } : null;
  }
  // "vendor/model:free" (OpenRouter's free variant) is the same model as its paid listing.
  const id = model.replace(/:free$/, "");
  const b = builtinPrice(id);
  if (b) return { basis: id, prices: b.prices, source: "built-in official price (usage.ts)", checkedOn: "2026-12-28", approximate: false };
  const ref = PUBLIC_MODEL_RATES.find((r) => r.model === id && r.input + r.output > 0);
  if (ref) return { basis: `${ref.model} (${ref.provider})`, prices: [ref.input, ref.output, ref.cached ?? ref.input], source: ref.source, checkedOn: PUBLIC_MODEL_RATES_DATE, approximate: false };
  const or = cachedOpenRouterPrice(id);
  if (or) return { basis: `${id} (OpenRouter)`, prices: [or.input, or.output, or.cached ?? or.input], source: "https://openrouter.ai/api/v1/models", checkedOn: "catalog in memory", approximate: false };
  return null;
}

/** The equivalent cost in USD of one call's tokens at that rate (cached input at its own rate, reasoning counted as output). */
export function equivalentUsd(rate: EquivalentRate, u: Pick<TurnUsage, "inputTokens" | "outputTokens" | "cachedTokens">): number {
  const fresh = Math.max(0, u.inputTokens - u.cachedTokens);
  return (fresh * rate.prices[0] + u.outputTokens * rate.prices[1] + u.cachedTokens * rate.prices[2]) / 1_000_000;
}

/**
 * The equivalent cost of a usage line: the real cost when it has one (the same work at its own price), else the public
 * price of the same model; null when no public price is known.
 */
export function equivalentOf(model: string, u: Pick<TurnUsage, "inputTokens" | "outputTokens" | "cachedTokens">, realCostUsd: number): number | null {
  if (realCostUsd > 0) return realCostUsd;
  const rate = equivalentRate(model);
  return rate ? equivalentUsd(rate, u) : null;
}
