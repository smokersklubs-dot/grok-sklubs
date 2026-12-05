import { CLOUDFLARE_FREE_MODEL } from "./cloudflare-config.js";
import { ERGO_MODEL } from "./llm/coarena-ergo.js";
import { NVIDIA_FREE_MODELS } from "./nvidia-build-config.js";

interface PublicModelRate {
  model: string;
  provider: string;
  source: string;
  input: number;
  output: number;
  cached: number | null;
}

// USD per million tokens, including cache reads where the provider publishes a separate rate.
// Reference prices only. For example, the direct MiniMax rate is not the price of an NVIDIA call.
export const PUBLIC_MODEL_RATES_DATE = "2026-12-05";
export const PUBLIC_MODEL_RATES: readonly PublicModelRate[] = [
  { model: ERGO_MODEL, provider: "Coarena", source: "https://coarena.ai/api/v1/models", input: 0.6, output: 1.8, cached: null },
  { model: ERGO_MODEL, provider: "Amazon Bedrock (Global)", source: "https://aws.amazon.com/products/ergo/pricing/", input: 1, output: 3, cached: 0.03 },
  ...NVIDIA_FREE_MODELS.map((model) => ({ model, provider: "NVIDIA Build", source: "https://build.nvidia.com/models", input: 0, output: 0, cached: 0 })),
  { model: "minimaxai/minimax-m3.1-flash", provider: "MiniMax", source: "https://platform.minimax.io/docs/pricing/overview", input: 0.15, output: 0.6, cached: 0.015 },
  { model: "z-ai/glm-5.3-flash", provider: "Z.ai", source: "https://docs.z.ai/guides/overview/pricing", input: 0.15, output: 0.5, cached: 0.03 },
  { model: "moonshotai/kimi-k3.1-pro", provider: "Kimi", source: "https://platform.kimi.ai/", input: 2, output: 10, cached: 0.2 },
  { model: CLOUDFLARE_FREE_MODEL, provider: "Cloudflare Workers AI", source: "https://developers.cloudflare.com/workers-ai/platform/pricing/", input: 0.06, output: 0.4, cached: null },
  { model: "kilo-auto/free", provider: "Kilo Gateway", source: "https://kilo.ai/docs/getting-started/rate-limits-and-costs", input: 0, output: 0, cached: 0 },
  { model: "openrouter/free", provider: "OpenRouter", source: "https://openrouter.ai/openrouter/free", input: 0, output: 0, cached: 0 },
  { model: "deepseek/deepseek-v4.1-flash", provider: "OpenRouter", source: "https://openrouter.ai/deepseek/deepseek-v4.1-flash", input: 0.0503, output: 0.48, cached: 0.018 },
  { model: "google/gemini-3.8-flash", provider: "OpenRouter", source: "https://openrouter.ai/google/gemini-3.8-flash", input: 0.825, output: 4.125, cached: 0.0825 },
  { model: "mistralai/mistral-small-2603", provider: "OpenRouter", source: "https://openrouter.ai/mistralai/mistral-small-2603", input: 0.15, output: 0.6, cached: 0.015 },
  { model: "anthropic/claude-sonnet-5.5", provider: "OpenRouter", source: "https://openrouter.ai/anthropic/claude-sonnet-5.5", input: 2, output: 10, cached: 0.1 },
  { model: "qwen/qwen3.8-flash", provider: "OpenRouter", source: "https://openrouter.ai/qwen/qwen3.8-flash", input: 0.15, output: 0.47, cached: 0.016 },
  { model: "meta-llama/llama-4-maverick", provider: "OpenRouter", source: "https://openrouter.ai/meta-llama/llama-4-maverick", input: 0.35, output: 1, cached: 0.17 },
];
