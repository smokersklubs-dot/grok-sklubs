import type { Effort } from "./types.js";

/**
 * xAI (Grok) specifics of its OpenAI-compatible Chat Completions API, for the server's own xAI provider and for a provider
 * the user added at api.x.ai (both go through openai-compat.ts).
 *
 * Documented by xAI (read 2026-12-07):
 *  - `reasoning_effort`: "grok-4.7, grok-4.6, grok-4.5 and grok-4.3 support the reasoning_effort parameter". grok-4.7 and
 *    grok-4.6: low, medium, high (default), xhigh. grok-4.5: low, medium, high (default; xhigh is read as high). grok-4.3:
 *    none, low (default), medium. On grok-4.20-multi-agent it sets the number of agents, not the depth: never sent there.
 *    https://docs.grok.com/developers/model-capabilities/text/reasoning
 *  - prompt cache: "We highly recommend setting a prompt_cache_key (Responses API; x-grok-conv-id header on Chat
 *    Completions)" so that cache hits are reliable. https://docs.grok.com/developers/grok-4-7
 *
 * Sklubot's own default effort is "medium" (a new bot): it sends nothing then, so the model keeps xAI's default, as before
 * this change. "low" answers faster; "high" / "xhigh" think longer.
 */
export function isXaiBaseUrl(baseUrl: string): boolean {
  try { const h = new URL(baseUrl).hostname; return h === "api.x.ai" || h === "us.api.x.ai"; } catch { return false; }
}

const bare = (model: string) => model.replace(/^x-ai\//, "").toLowerCase();

/** The `reasoning_effort` to send for this xAI model and Sklubot effort, or undefined to send none. */
export function xaiEffort(model: string, effort: Effort | undefined): string | undefined {
  if (!effort || effort === "medium") return undefined;
  const m = bare(model);
  const deep = effort === "xhigh" || effort === "max";
  if (/^grok-4\.(7|6)\b/.test(m)) return deep ? "xhigh" : effort;
  if (/^grok-4\.5\b/.test(m)) return deep ? "high" : effort;
  if (/^grok-4\.3\b/.test(m)) return effort === "low" ? undefined : "medium"; // low is its default; medium is its deepest
  return undefined;
}

/** The `x-grok-conv-id` header value: one stable id per conversation, letters, digits and dashes only. */
export function xaiConvId(key: string | undefined): string | undefined {
  const v = (key ?? "").replace(/[^A-Za-z0-9_-]/g, "-").slice(0, 120);
  return v || undefined;
}
