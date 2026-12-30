import type { ApiProviderModel } from "./shared.js";
import { NVIDIA_BUILD_URL, NVIDIA_FREE_MODEL_SPECS, NVIDIA_FREE_PRESET } from "./nvidia-build-config.js";

/**
 * Magpie audit item 2 (docs/audits/AUDIT-MAGPIE.md line 1): ready-made model providers with an API key and an
 * OpenAI-compatible chat endpoint. The customer picks one, follows « Créer une clé », pastes the key, presses « Tester »
 * and « Lire la liste » (the provider's own model list, GET {base}/models, when it has one).
 *
 * Every address and link below was checked against official vendor documentation (page and date cited per entry).
 * Models usually come from the provider's own list. A model without a price counts
 * at the cautious estimate (usage.ts UNKNOWN_ESTIMATE) until a price is typed. Consumer-subscription logins are not
 * offered (audit § 2, « NON REPRIS »).
 *
 * 2026-12-09: Perplexity, Qwen (Alibaba Model Studio / DashScope) and MiniMax added. None of the three documents a
 * GET {base}/models list, so the model name is typed by hand; `modelIds` only SUGGESTS the names read on the official
 * page that day (the field is filled with the first one, never a price). Each is marked « à vérifier » in
 * docs/DEPLOIEMENT.md (« Fournisseurs prêts à l'emploi »): names move fast at these providers.
 *
 * Free tiers (2026-12-09, after reading free-claude-code, AGPL-3.0, a proxy for coding agents on one's own computer whose
 * « free » models are these same vendors' free tiers with one's own keys): presets with `free` carry a « Gratuit » mark.
 * Left out: Ollama Cloud (pay as you go only, https://ollama.com/pricing), Hugging Face Inference Providers (no monthly
 * credits for free accounts, https://huggingface.co/docs/inference-providers/pricing), Cerebras (a 30-day trial, not a free
 * tier, https://inference-docs.cerebras.ai/support/rate-limits), and subscription logins (ChatGPT, Copilot, coding plans:
 * personal use only). No code from free-claude-code is copied here (its licence would not fit this MIT project).
 * Not marked although often called free: Google Gemini (its terms: "You may use only Paid Services when making API Clients
 * available to users in the European Economic Area", Switzerland or the UK — https://ai.google.dev/gemini-api/terms), Mistral
 * (« Free mode includes only Vibe usage », no API — https://docs.mistral.ai/admin/billing-usage/subscriptions, read 2026-12-09),
 * Cohere (trial keys, 1,000 calls a month, not for production — https://docs.cohere.com/docs/rate-limits), GitHub Models
 * (retired on 2026-07-30).
 */
export interface ModelPreset {
  preset: string;
  name: string;
  baseUrl: string;
  images: boolean;
  models: ApiProviderModel[];
  /** Where the customer creates a key (« Créer une clé »). */
  keysUrl: string;
  /** The official page the address was read on. */
  source: string;
  checkedOn: string;
  /** GET {base}/models is documented: « Lire la liste » fills the models. Otherwise one model name is typed by hand. */
  listsModels: boolean;
  /** Where to read the model names when they are typed by hand. */
  modelsUrl?: string;
  /** A program on the owner's own machine (http://localhost): offered only on a self-hosted server that allows private addresses. */
  local?: boolean;
  /**
   * A free tier usable with a key, without a card, read on the vendor's own page (freeSource).
   * Its limits are set by the vendor and change: the tile says « Gratuit », never a number.
   */
  free?: boolean;
  freeSource?: string;
  /** Model names read on the official page (suggestions for the typed field, first one prefilled; no price). */
  modelIds?: string[];
  /** The environment variable the provider's own documentation names for the key (shown in the docs, never read by the server). */
  keyName?: string;
}

const CHECKED = "2026-11-30";
/** Perplexity, Qwen and MiniMax: read on their official pages that day. */
const ADDED = "2026-12-09";

export const MODEL_PRESETS: ModelPreset[] = [
  {
    // Baseten Model APIs use the model slug from the supported models table, not a dedicated deployment URL.
    preset: "baseten", name: "Baseten", baseUrl: "https://inference.baseten.co/v1", images: false, models: [],
    keysUrl: "https://app.baseten.co/settings/api_keys", source: "https://docs.baseten.co/reference/inference-api/chat-completions",
    checkedOn: "2026-12-27", listsModels: false, modelsUrl: "https://docs.baseten.co/inference/model-apis/overview#supported-models",
  },
  {
    // Both endpoints use /openai/v1, including GET /models (https://docs.novita.ai/api-reference/model-apis-llm-list-models).
    preset: "novita", name: "Novita AI", baseUrl: "https://api.novita.ai/openai/v1", images: false, models: [],
    keysUrl: "https://novita.ai/settings/key-management", source: "https://docs.novita.ai/api-reference/model-apis-llm-create-chat-completion",
    checkedOn: "2026-12-27", listsModels: true,
  },
  {
    preset: NVIDIA_FREE_PRESET, name: "NVIDIA Build", baseUrl: NVIDIA_BUILD_URL, images: false,
    keysUrl: "https://build.nvidia.com/settings/api-keys", source: "https://docs.api.nvidia.com/nim/reference/llm-apis",
    checkedOn: "2026-12-05", listsModels: true, free: true, freeSource: "https://build.nvidia.com/settings/api-keys",
    models: NVIDIA_FREE_MODEL_SPECS.map((model) => ({ ...model, input: null, output: null, cached: null })),
  },
  {
    // https://developers.openai.com/api/docs/quickstart — "Create an API Key" → https://platform.openai.com/api-keys; requests
    // to https://api.openai.com/v1/…; GET /v1/models lists the models (https://developers.openai.com/api/reference/resources/models/methods/list).
    preset: "openai", name: "OpenAI", baseUrl: "https://api.openai.com/v1", images: false, models: [],
    keysUrl: "https://platform.openai.com/api-keys", source: "https://developers.openai.com/api/docs/quickstart", checkedOn: CHECKED, listsModels: true,
  },
  {
    // xAI, the same official address as the server's own xAI provider (llm/index.ts): https://docs.x.ai/docs/tutorial (now
    // served at docs.grok.com) — base_url "https://api.x.ai/v1", keys at https://console.x.ai/team/default/api-keys; GET /v1/models
    // "List all models available to the authenticating API key, including … pricing"
    // (https://docs.x.ai/developers/rest-api-reference/inference/models).
    preset: "xai", name: "xAI (Grok)", baseUrl: "https://api.x.ai/v1", images: false, models: [],
    keysUrl: "https://console.x.ai/team/default/api-keys", source: "https://docs.x.ai/docs/tutorial", checkedOn: CHECKED, listsModels: true,
  },
  {
    // Muse (Meta) — Meta Model API publique, lue 2026-12-28 : https://dev.meta.ai/docs/coding-agents
    // (« Base URL: https://api.meta.ai/v1 », clé MODEL_API_KEY créée au tableau de bord dev.meta.ai,
    // modèles muse-wonder-1.0 / muse-spark-1.3, Chat Completions OpenAI-compatible avec streaming et outils).
    // Ce n'est PAS l'assistant personnel Muse ni un abonnement Muse : API payée au token, clé propre.
    // Prix lus le même jour : Wonder $4/$20/caché $0.20, Spark 1.3 $1.25/$4.25/caché $0.15 par million.
    preset: "meta", name: "Muse (Meta)", baseUrl: "https://api.meta.ai/v1", images: true,
    keysUrl: "https://dev.meta.ai", source: "https://dev.meta.ai/docs/coding-agents", checkedOn: "2026-12-28",
    listsModels: false, modelsUrl: "https://dev.meta.ai/docs/coding-agents", keyName: "MODEL_API_KEY",
    modelIds: ["muse-wonder-1.0", "muse-spark-1.3"],
    models: [
      { id: "muse-wonder-1.0", contextWindow: 1048576, input: 4, output: 20, cached: 0.2, images: true },
      { id: "muse-spark-1.3", contextWindow: 1048576, input: 1.25, output: 4.25, cached: 0.15, images: true },
    ],
  },
  {
    // https://docs.mistral.ai/inference/quickstarts/send-your-first-request — POST https://api.mistral.ai/v1/chat/completions,
    // "Authorization: Bearer"; keys: https://console.mistral.ai/api-keys
    // (https://docs.mistral.ai/getting-started/quickstarts/studio/activate-and-generate-api-key); GET /v1/models
    // (https://docs.mistral.ai/api/endpoint/models).
    preset: "mistral", name: "Mistral AI", baseUrl: "https://api.mistral.ai/v1", images: false, models: [],
    keysUrl: "https://console.mistral.ai/api-keys", source: "https://docs.mistral.ai/inference/quickstarts/send-your-first-request", checkedOn: CHECKED, listsModels: true,
  },
  {
    // https://console.groq.com/docs/openai — base_url "https://api.groq.com/openai/v1"; keys at /keys of the console
    // (https://console.groq.com/docs/quickstart); models listed at https://api.groq.com/openai/v1/models (https://console.groq.com/docs/models).
    preset: "groq", name: "Groq", baseUrl: "https://api.groq.com/openai/v1", images: false, models: [],
    keysUrl: "https://console.groq.com/keys", source: "https://console.groq.com/docs/openai", checkedOn: CHECKED, listsModels: true,
    // Free plan with per-model limits (https://community.groq.com/t/is-there-a-free-tier-and-what-are-its-limits/790, read 2026-12-09).
    free: true, freeSource: "https://console.groq.com/docs/rate-limits",
  },
  {
    // https://docs.together.ai/docs/openai-api-compatibility — base_url "https://api.together.ai/v1"; keys at
    // https://api.together.ai/settings/projects/~current/api-keys. No model-list endpoint confirmed on the pages read.
    preset: "together", name: "Together AI", baseUrl: "https://api.together.ai/v1", images: false, models: [],
    keysUrl: "https://api.together.ai/settings/projects/~current/api-keys", source: "https://docs.together.ai/docs/openai-api-compatibility", checkedOn: CHECKED,
    // Model names: the official « Available models » page (https://docs.together.ai/docs/serverless-models).
    listsModels: false, modelsUrl: "https://docs.together.ai/docs/serverless-models",
  },
  {
    // https://docs.fireworks.ai/tools-sdks/openai-compatibility — "https://api.fireworks.ai/inference/v1"; keys at
    // https://app.fireworks.ai/settings/users/api-keys (https://docs.fireworks.ai/getting-started/quickstart). Its model list
    // is an account-scoped API (https://docs.fireworks.ai/api-reference/list-models), not GET {base}/models: names typed by hand.
    preset: "fireworks", name: "Fireworks AI", baseUrl: "https://api.fireworks.ai/inference/v1", images: false, models: [],
    keysUrl: "https://app.fireworks.ai/settings/users/api-keys", source: "https://docs.fireworks.ai/tools-sdks/openai-compatibility", checkedOn: CHECKED,
    listsModels: false, modelsUrl: "https://fireworks.ai/models",
  },
  {
    // https://ai.google.dev/gemini-api/docs/openai (now https://aistudio.google.com/docs/openai) — base_url
    // "https://generativelanguage.googleapis.com/v1beta/openai/", key at https://aistudio.google.com/apikey, and "List models"
    // through the same address (…/v1beta/openai/models).
    preset: "gemini", name: "Google Gemini", baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai", images: false, models: [],
    keysUrl: "https://aistudio.google.com/apikey", source: "https://ai.google.dev/gemini-api/docs/openai", checkedOn: CHECKED, listsModels: true,
  },
  {
    // https://inference-docs.cerebras.ai/resources/openai — base_url "https://api.cerebras.ai/v1"; key from the Cloud Console's
    // « API Keys » (https://cloud.cerebras.ai, https://inference-docs.cerebras.ai/quickstart); GET https://api.cerebras.ai/v1/models
    // (https://inference-docs.cerebras.ai/api-reference/models).
    preset: "cerebras", name: "Cerebras", baseUrl: "https://api.cerebras.ai/v1", images: false, models: [],
    keysUrl: "https://cloud.cerebras.ai", source: "https://inference-docs.cerebras.ai/resources/openai", checkedOn: CHECKED, listsModels: true,
  },
  {
    // SambaNova (SambaCloud), read 2026-12-09 on https://docs.sambanova.ai/docs/en/get-started/api-keys-urls — base URL
    // "https://api.sambanova.ai/v1" (to be used with the OpenAI client), keys in "the API section of the SambaCloud portal"
    // (https://cloud.sambanova.ai/apis). No model-list endpoint on the pages read: names typed by hand, from the rate-limits page,
    // which also gives the free tier: "Applied when there is no payment method linked with your account"
    // (https://docs.sambanova.ai/docs/en/models/rate-limits).
    preset: "sambanova", name: "SambaNova", baseUrl: "https://api.sambanova.ai/v1", images: false, models: [],
    keysUrl: "https://cloud.sambanova.ai/apis", source: "https://docs.sambanova.ai/docs/en/get-started/api-keys-urls", checkedOn: "2026-12-09",
    listsModels: false, modelsUrl: "https://docs.sambanova.ai/docs/en/models/rate-limits",
    free: true, freeSource: "https://docs.sambanova.ai/docs/en/models/rate-limits",
  },
  {
    // Kimi (Moonshot AI): https://platform.moonshot.ai/docs/guide/start-using-kimi-api (now platform.kimi.ai) — base_url
    // "https://api.moonshot.ai/v1", keys at https://platform.kimi.ai/console/api-keys; GET https://api.moonshot.ai/v1/models
    // (https://platform.kimi.ai/docs/api/list-models).
    preset: "moonshot", name: "Kimi (Moonshot AI)", baseUrl: "https://api.moonshot.ai/v1", images: false, models: [],
    keysUrl: "https://platform.kimi.ai/console/api-keys", source: "https://platform.kimi.ai/docs/guide/start-using-kimi-api", checkedOn: CHECKED, listsModels: true,
  },
  {
    // Z.AI (GLM): https://docs.z.ai/guides/develop/openai/python — base_url "https://api.z.ai/api/paas/v4/", keys at
    // https://z.ai/manage-apikey/apikey-list; "Authorization: Bearer" (https://docs.z.ai/api-reference/introduction). No model
    // list endpoint documented there: names typed by hand.
    preset: "zai", name: "Z.AI (GLM)", baseUrl: "https://api.z.ai/api/paas/v4", images: false,
    keysUrl: "https://z.ai/manage-apikey/apikey-list", source: "https://docs.z.ai/guides/develop/openai/python", checkedOn: CHECKED,
    listsModels: false, modelsUrl: "https://docs.z.ai/api-reference/introduction",
    // Free models, read 2026-12-09 on the official price list (https://docs.z.ai/guides/overview/pricing): "GLM-4.7-Flash | Free |
    // Free | Free | Free", same for GLM-4.5-Flash. Context of GLM-4.7-Flash: 131072 (the model card already used for Cloudflare,
    // cloudflare-config.ts); GLM-4.5-Flash's is not on the pages read.
    models: [
      { id: "glm-4.7-flash", contextWindow: 131072, input: 0, output: 0, cached: 0 },
      { id: "glm-4.5-flash", contextWindow: null, input: 0, output: 0, cached: 0 },
    ],
    free: true, freeSource: "https://docs.z.ai/guides/overview/pricing",
  },
  {
    // Perplexity: https://docs.perplexity.ai/docs/sonar/openai-compatibility — "POST https://api.perplexity.ai/chat/completions"
    // with the OpenAI SDK (base address without /v1), key in PERPLEXITY_API_KEY; keys on the API Console's « API Keys » page
    // (https://console.perplexity.ai/project/keys, https://docs.perplexity.ai/docs/getting-started/quickstart). Sonar models
    // listed there: sonar, sonar-pro, sonar-reasoning-pro, sonar-deep-research. No model-list endpoint documented.
    preset: "perplexity", name: "Perplexity", baseUrl: "https://api.perplexity.ai", images: false, models: [],
    keysUrl: "https://console.perplexity.ai/project/keys", source: "https://docs.perplexity.ai/docs/sonar/openai-compatibility", checkedOn: ADDED,
    listsModels: false, modelsUrl: "https://docs.perplexity.ai/docs/sonar/openai-compatibility",
    modelIds: ["sonar", "sonar-pro", "sonar-reasoning-pro", "sonar-deep-research"], keyName: "PERPLEXITY_API_KEY",
  },
  {
    // Qwen — Alibaba Cloud Model Studio (DashScope), international (Singapore) region:
    // https://www.alibabacloud.com/help/en/model-studio/compatibility-of-openai-with-dashscope — the recommended address now
    // carries the workspace id (https://{WorkspaceId}.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1); "the existing
    // domains remain usable": https://dashscope-intl.aliyuncs.com/compatible-mode/v1 (no id needed, kept here). Keys are
    // bound to a region: https://modelstudio.console.alibabacloud.com/model/settings/api-key. Key in DASHSCOPE_API_KEY.
    preset: "qwen", name: "Qwen (Alibaba Model Studio)", baseUrl: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1", images: false, models: [],
    keysUrl: "https://modelstudio.console.alibabacloud.com/model/settings/api-key", source: "https://www.alibabacloud.com/help/en/model-studio/compatibility-of-openai-with-dashscope", checkedOn: ADDED,
    listsModels: false, modelsUrl: "https://www.alibabacloud.com/help/en/model-studio/models",
    modelIds: ["qwen-plus", "qwen-max", "qwen-flash"], keyName: "DASHSCOPE_API_KEY",
  },
  {
    // MiniMax (international): https://platform.minimax.io/docs/api-reference/text-openai-api — OPENAI_BASE_URL
    // "https://api.minimax.io/v1"; models listed there: MiniMax-M4, MiniMax-M3.1-Flash, MiniMax-M3. Keys: « API Keys > Create
    // new secret key » at https://platform.minimax.io/user-center/basic-information/interface-key
    // (https://platform.minimax.io/docs/guides/quickstart-preparation). No model-list endpoint documented.
    preset: "minimax", name: "MiniMax", baseUrl: "https://api.minimax.io/v1", images: false, models: [],
    keysUrl: "https://platform.minimax.io/user-center/basic-information/interface-key", source: "https://platform.minimax.io/docs/api-reference/text-openai-api", checkedOn: ADDED,
    listsModels: false, modelsUrl: "https://platform.minimax.io/docs/api-reference/text-openai-api",
    modelIds: ["MiniMax-M4", "MiniMax-M3.1-Flash", "MiniMax-M3"], keyName: "MINIMAX_API_KEY",
  },
  {
    // Ollama on the owner's machine: https://docs.ollama.com/api/openai-compatibility — base_url "http://localhost:11434/v1/";
    // "The client requires an API key value, but Ollama ignores it"; /v1/models supported.
    preset: "ollama", name: "Ollama (local)", baseUrl: "http://localhost:11434/v1", images: false, models: [],
    keysUrl: "https://docs.ollama.com/api/openai-compatibility", source: "https://docs.ollama.com/api/openai-compatibility", checkedOn: CHECKED, listsModels: true, local: true, free: true,
  },
  {
    // LM Studio on the owner's machine: https://lmstudio.ai/docs/app/api/endpoints/openai — base_url "http://localhost:1234/v1",
    // GET /v1/models and POST /v1/chat/completions listed; its examples send no key (any value is typed here).
    preset: "lmstudio", name: "LM Studio (local)", baseUrl: "http://localhost:1234/v1", images: false, models: [],
    keysUrl: "https://lmstudio.ai/docs/app/api/endpoints/openai", source: "https://lmstudio.ai/docs/app/api/endpoints/openai", checkedOn: CHECKED, listsModels: true, local: true, free: true,
  },
];

/** xAI's GET /v1/models prices: "USD cents per 100 million tokens" (docs above) → USD per million tokens. */
export const xaiPerMillion = (v: unknown): number | null => {
  const n = Number(v);
  return v === null || v === undefined || v === "" || !Number.isFinite(n) || n < 0 ? null : Math.round((n / 10_000) * 1e6) / 1e6;
};
