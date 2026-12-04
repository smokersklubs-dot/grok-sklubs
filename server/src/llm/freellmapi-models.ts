export const NATIVE_FREE_LLM_ID = "up-freellmapi";

export const ANONYMOUS_MODEL = "kilo-auto-gratuit";

export const FREE_LLM_PROVIDERS = {
  openrouter: {
    name: "OpenRouter", link: "https://openrouter.ai/keys", origin: "https://openrouter.ai/api/v1",
    verify: "https://openrouter.ai/api/v1/key", model: "openrouter/free", alias: "sklubot-openrouter-free", images: true,
  },
  groq: {
    name: "Groq", link: "https://console.groq.com/keys", origin: "https://api.groq.com/openai/v1",
    verify: "https://api.groq.com/openai/v1/models", model: "openai/gpt-oss-20b", alias: "sklubot-groq", images: false,
  },
  google: {
    name: "Google Gemini", link: "https://aistudio.google.com/apikey", origin: "https://generativelanguage.googleapis.com/v1beta/openai",
    verify: "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite", model: "gemini-3.1-flash-lite", alias: "sklubot-gemini", images: true,
  },
} as const;

export type FreeLlmProviderId = keyof typeof FREE_LLM_PROVIDERS;
export function isFreeLlmProviderId(value: unknown): value is FreeLlmProviderId {
  return typeof value === "string" && Object.hasOwn(FREE_LLM_PROVIDERS, value);
}
