/**
 * Gallery « masquage » (section=masquage): magpie audit items 2 and 5 on the real components with the fake API
 * (maskingGet / maskingPost below, answering what the server's routes answer).
 *   (no view)      Settings → Models: the ready-made providers (ProviderPresets.tsx inside ApiProvidersSection)
 *   view=form      the form of a preset without a model list (Z.AI): « Créer une clé », model names, source
 *   view=masking   Settings → « Masquage des secrets » (SecretMasking.tsx), with a tried text
 */
import { ApiProvidersSection } from "../components/SecretsFilesProviders";
import { SecretMaskingSection } from "../components/SecretMasking";
import type { FixtureOptions } from "./fixtures";

const NOW = Date.UTC(2026, 10, 30, 10, 0);
const preset = (preset: string, name: string, baseUrl: string, keysUrl: string, source: string, listsModels = true, extra: Record<string, unknown> = {}) =>
  ({ preset, name, baseUrl, images: false, models: [], keysUrl, source, checkedOn: "2026-11-30", listsModels, ...extra });

/** The presets as GET /api-providers sends them (server/src/modelpresets.ts), on a self-hosted server (local ones shown). */
function presets() {
  return {
    deepseek: { preset: "deepseek", name: "DeepSeek", baseUrl: "https://api.deepseek.com", images: false, keysUrl: "https://platform.deepseek.com/api_keys", listsModels: true, models: [{ id: "deepseek-flash", contextWindow: 1_000_000, input: 0.3, output: 1.2, cached: 0.006 }] },
    openrouter: { preset: "openrouter", name: "OpenRouter", baseUrl: "https://openrouter.ai/api/v1", images: true, models: [] },
    openai: preset("openai", "OpenAI", "https://api.openai.com/v1", "https://platform.openai.com/api-keys", "https://developers.openai.com/api/docs/quickstart"),
    xai: preset("xai", "xAI (Grok)", "https://api.x.ai/v1", "https://console.x.ai/team/default/api-keys", "https://docs.x.ai/docs/tutorial"),
    mistral: preset("mistral", "Mistral AI", "https://api.mistral.ai/v1", "https://console.mistral.ai/api-keys", "https://docs.mistral.ai/inference/quickstarts/send-your-first-request"),
    groq: preset("groq", "Groq", "https://api.groq.com/openai/v1", "https://console.groq.com/keys", "https://console.groq.com/docs/openai"),
    together: preset("together", "Together AI", "https://api.together.ai/v1", "https://api.together.ai/settings/projects/~current/api-keys", "https://docs.together.ai/docs/openai-api-compatibility", false, { modelsUrl: "https://docs.together.ai/docs/serverless-models" }),
    fireworks: preset("fireworks", "Fireworks AI", "https://api.fireworks.ai/inference/v1", "https://app.fireworks.ai/settings/users/api-keys", "https://docs.fireworks.ai/tools-sdks/openai-compatibility", false, { modelsUrl: "https://fireworks.ai/models" }),
    gemini: preset("gemini", "Google Gemini", "https://generativelanguage.googleapis.com/v1beta/openai", "https://aistudio.google.com/apikey", "https://ai.google.dev/gemini-api/docs/openai"),
    cerebras: preset("cerebras", "Cerebras", "https://api.cerebras.ai/v1", "https://cloud.cerebras.ai", "https://inference-docs.cerebras.ai/resources/openai"),
    moonshot: preset("moonshot", "Kimi (Moonshot AI)", "https://api.moonshot.ai/v1", "https://platform.kimi.ai/console/api-keys", "https://platform.kimi.ai/docs/guide/start-using-kimi-api"),
    zai: preset("zai", "Z.AI (GLM)", "https://api.z.ai/api/paas/v4", "https://z.ai/manage-apikey/apikey-list", "https://docs.z.ai/guides/develop/openai/python", false, { modelsUrl: "https://docs.z.ai/api-reference/introduction" }),
    ollama: preset("ollama", "Ollama (local)", "http://localhost:11434/v1", "https://docs.ollama.com/api/openai-compatibility", "https://docs.ollama.com/api/openai-compatibility", true, { local: true }),
    lmstudio: preset("lmstudio", "LM Studio (local)", "http://localhost:1234/v1", "https://lmstudio.ai/docs/app/api/endpoints/openai", "https://lmstudio.ai/docs/app/api/endpoints/openai", true, { local: true }),
  };
}

function maskingState(o: FixtureOptions, empty: boolean) {
  const fr = o.lang === "fr";
  const bot = o.long ? (fr ? "Assistant comptabilité et facturation des clients" : "Accounting and customer invoicing assistant") : "Compta";
  return {
    settings: { emails: false, blockKinds: empty ? [] : ["private-key"] },
    rules: empty ? [] : [{ id: "smr_1", action: "allow", kind: "key", hint: "sk-… 48", createdAt: NOW - 86_400_000 }, { id: "smr_2", action: "block", kind: "token", hint: "ghp_… 40", createdAt: NOW - 2 * 86_400_000 }],
    events: empty ? [] : [
      { id: 3, botId: "bot_a", kind: "key", action: "masked", count: 2, at: NOW - 600_000 },
      { id: 2, botId: "bot_b", kind: "vault", action: "masked", count: 1, at: NOW - 3_600_000 },
      { id: 1, botId: "bot_a", kind: "private-key", action: "blocked", count: 1, at: NOW - 26 * 3_600_000 },
    ],
    week: empty ? {} : { key: 2, vault: 1, "private-key": 1 },
    bots: { bot_a: bot, bot_b: "Jiren" },
  };
}

export function maskingGet(path: string, o: FixtureOptions & { empty: boolean }): unknown {
  if (path === "/api-providers" && new URLSearchParams(location.search).get("section") === "masquage") return { providers: o.empty ? [] : [{ id: "up-groq", name: "Groq", baseUrl: "https://api.groq.com/openai/v1", hasKey: true, models: [{ id: "llama-example", contextWindow: null, input: null, output: null, cached: null }], preset: "groq", images: false, createdAt: NOW, updatedAt: NOW }], presets: presets() };
  if (path === "/secret-masking") return maskingState(o, o.empty);
  return undefined;
}
export function maskingPost(path: string, body: Record<string, unknown>, o: FixtureOptions & { empty: boolean }): unknown {
  if (path === "/secret-masking/try") {
    const text = String(body.text ?? "");
    return { masked: text.replace(/sk-[A-Za-z0-9_-]{20,}/g, "«secret_1»"), found: /sk-[A-Za-z0-9_-]{20,}/.test(text) ? [{ kind: "key", hash: "0".repeat(32), placeholder: "«secret_1»", blocked: false, hint: "sk-proj-… 44" }] : [] };
  }
  if (path.startsWith("/secret-masking")) return maskingState(o, o.empty);
  return undefined;
}

export function GalleryMasking({ o, empty }: { o: FixtureOptions; empty: boolean }) {
  const view = new URLSearchParams(location.search).get("view");
  void empty;
  return (
    <div className="app-settings-content settings-pane gallery-masking" id="g-masquage" data-lang={o.lang}>
      {view === "masking" ? <SecretMaskingSection /> : <ApiProvidersSection onChanged={() => undefined} />}
    </div>
  );
}
