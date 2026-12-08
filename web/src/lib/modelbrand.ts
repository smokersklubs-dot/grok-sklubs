/**
 * Which model family a bot thinks with, read from its model (server commandtypes.ts CommandModel: the effective
 * "provider:model" ref, the provider's name, local or not), for the constellation's small provider mark and the words
 * next to it (« modèle : Claude »). Pure: web/scripts/constellation.test.mjs runs it in plain Node.
 *
 * The family comes from the model's name first ("anthropic/claude-sonnet" through OpenRouter is still Claude), then from
 * the provider (a subscription: Claude Code → Claude, Codex → GPT). A model on the owner's own machine (Ollama, LM
 * Studio, localhost) is marked local. A brand only identifies which model the bot uses (nominative use, shown small).
 */
export type ModelBrand = "claude" | "openai" | "gemini" | "mistral" | "xai" | "deepseek" | "llama" | "qwen" | "kimi" | "nvidia" | "perplexity" | "openrouter" | "ollama" | "lmstudio" | "other";

export interface ModelInfo {
  brand: ModelBrand;
  /** The family's name as people know it ("Claude", "GPT", "Gemini"…), else the model's own short name. */
  family: string;
  local: boolean;
}

/** [brand, family name, words of a model name]: the first match wins (order matters: "codestral" before "gpt"). */
const FAMILIES: [ModelBrand, string, RegExp][] = [
  ["claude", "Claude", /claude|anthropic|sonnet|opus|haiku/],
  ["gemini", "Gemini", /gemini/],
  ["mistral", "Mistral", /mistral|mixtral|codestral|magistral|devstral|ministral|pixtral/],
  ["xai", "Grok", /grok/],
  ["deepseek", "DeepSeek", /deepseek/],
  ["llama", "Llama", /llama/],
  ["qwen", "Qwen", /qwen|qwq/],
  ["kimi", "Kimi", /kimi|moonshot/],
  ["nvidia", "Nemotron", /nemotron/],
  ["perplexity", "Sonar", /sonar|perplexity/],
  ["openai", "GPT", /gpt|chatgpt|openai|codex|(^|\/)o[1-9](-|$)/],
  ["openrouter", "OpenRouter", /openrouter/],
];
/** Built-in providers and subscriptions whose model name alone may say nothing ("codex:default", "xai:latest"). */
const PROVIDERS: Record<string, ModelBrand> = { "claude-code": "claude", anthropic: "claude", codex: "openai", xai: "xai", openrouter: "openrouter", mistral: "mistral", deepseek: "deepseek", gemini: "gemini", google: "gemini" };
const FAMILY_OF: Partial<Record<ModelBrand, string>> = Object.fromEntries(FAMILIES.map(([b, f]) => [b, f]));

/** "gpt-mini" → "gpt-mini"; "meta-llama/llama-instruct" → "llama-instruct"; "default" or empty: "". */
function shortName(model: string): string {
  const s = model.split("/").pop() ?? "";
  return s === "default" || s === "auto" ? "" : s;
}

export function modelInfoOf(m: { ref: string; provider: string; local: boolean } | null | undefined): ModelInfo | null {
  if (!m || !m.ref) return null;
  const sep = m.ref.indexOf(":");
  const pid = sep > 0 ? m.ref.slice(0, sep).toLowerCase() : "";
  const model = (sep > 0 ? m.ref.slice(sep + 1) : m.ref).toLowerCase();
  const provider = m.provider.toLowerCase();
  const found = FAMILIES.find(([, , re]) => re.test(model));
  if (found) return { brand: m.local && !["llama", "qwen", "mistral", "deepseek"].includes(found[0]) ? localBrand(provider) : found[0], family: found[1], local: m.local };
  if (m.local) return { brand: localBrand(provider), family: shortName(model) || m.provider, local: true };
  const byProvider = PROVIDERS[pid] ?? PROVIDERS[provider] ?? FAMILIES.find(([, , re]) => re.test(provider))?.[0];
  if (byProvider) return { brand: byProvider, family: FAMILY_OF[byProvider] ?? m.provider, local: false };
  const name = shortName(model);
  return { brand: "other", family: name ? name[0].toUpperCase() + name.slice(1) : m.provider || m.ref, local: false };
}

/** A local model's mark: the program it runs in when we know it, else none (a monogram). */
function localBrand(provider: string): ModelBrand {
  if (provider.includes("ollama")) return "ollama";
  if (provider.includes("lm studio") || provider.includes("lmstudio")) return "lmstudio";
  return "other";
}
