import type { Hono } from "hono";
import { seal, unseal } from "./auth.js";
import { q } from "./db.js";
import { freeServiceAccepted, registerFreeService, requireFreeService } from "./freeservice.js";
import { RateWindow } from "./hardening.js";
import { localize } from "./lang/index.js";
import { ANONYMOUS_MODEL, FREE_LLM_PROVIDERS, isFreeLlmProviderId, NATIVE_FREE_LLM_ID, type FreeLlmProviderId } from "./llm/freellmapi-models.js";
import { OpenAiCompatProvider } from "./llm/openai-compat.js";
import { ProviderError, type LlmProvider, type TurnRequest } from "./llm/types.js";
import { guardedFetch } from "./net.js";
import { audit, type UserRecord } from "./store.js";

const DAILY_FREE_CALLS = 30;
// Kilo's anonymous free quota is shared by the server's IP. Leave room for retries and private tests on the same host.
const anonymousPool = new RateWindow(120, 60 * 60_000);

type Saved = { provider: FreeLlmProviderId; key_enc: string };
function savedFor(userId: string): Saved[] {
  return q.all<Saved>("SELECT provider, key_enc FROM freellmapi_keys WHERE user_id = ? ORDER BY provider", userId)
    .filter((row) => isFreeLlmProviderId(row.provider));
}

const KILO_BASE_URL = "https://ai-gateway.kilo.ai/api/v1";

function useAnonymousCall(userId: string) {
  const day = new Date().toISOString().slice(0, 10);
  const row = q.get<{ requests: number }>("SELECT requests FROM freellmapi_usage WHERE user_id = ? AND day = ?", userId, day);
  const dailyLimit = (row?.requests ?? 0) >= DAILY_FREE_CALLS;
  if (dailyLimit || anonymousPool.over("kilo")) {
    throw new ProviderError("FreeLLMAPI's free limit has been reached. Try again later or connect your own API key.", { status: 429, transient: false, retryAfterMs: dailyLimit ? 86_400_000 - Date.now() % 86_400_000 : 60_000 });
  }
  q.run("INSERT INTO freellmapi_usage (user_id, day, requests) VALUES (?, ?, 1) ON CONFLICT (user_id, day) DO UPDATE SET requests = requests + 1", userId, day);
}

const routeFor = (name: string) => Object.values(FREE_LLM_PROVIDERS).find((route) => route.model === name);
export const freeLlmRef = (model: string) => `${NATIVE_FREE_LLM_ID}:${model}`;

/**
 * The free models, called directly on each service's own documented OpenAI-compatible API (no local relay):
 *  - Kilo: "The gateway allows unauthenticated access for free models only", identified by IP, 200 requests per hour per IP;
 *    `kilo-auto/free` ("Free with limited capability. No credits required."), base https://ai-gateway.kilo.ai/api/v1.
 *    https://kilo.ai/docs/gateway/authentication , https://kilo.ai/docs/gateway/models-and-providers (read 2026-12-07)
 *  - OpenRouter (https://openrouter.ai/api/v1) and Google Gemini's OpenAI compatibility
 *    (https://generativelanguage.googleapis.com/v1beta/openai), each with the account's own key.
 * Every request goes through the outbound guard (net.ts guardedFetch), never follows a redirect, and is cut by the
 * usual model time limits (llm/timeouts.ts, applied to every provider handed out by llm/index.ts).
 */
type Fetch = (url: string, init: RequestInit) => Promise<Response>;
let outbound: Fetch = guardedFetch;
/** Tests: a fake upstream (null puts the guarded fetch back). */
export const _setFreeLlmFetch = (fn: Fetch | null) => { outbound = fn ?? guardedFetch; };
const directFetch: Fetch = (url, init) => outbound(url, { ...init, redirect: "error" });

/**
 * On where the operator says so: FREELLMAPI_ENABLED=1 (SKLUBOT_FREELLMAPI_ENABLED in the compose files). Off everywhere by
 * default, the production image included, so an account never finds a free model it did not ask for.
 */
export const freeLlmEnabled = () => process.env.FREELLMAPI_ENABLED === "1";
const KILO_FREE = "kilo-auto/free";
registerFreeService({ name: "Kilo", offeredTo: freeLlmEnabled });

export function freeLlmProviderFor(userId: string): (LlmProvider & { readsImages(model: string): boolean }) | null {
  if (!freeLlmEnabled()) return null;
  const own = () => savedFor(userId).map((row) => FREE_LLM_PROVIDERS[row.provider].model);
  return {
    id: NATIVE_FREE_LLM_ID,
    label: "FreeLLMAPI",
    available: () => true,
    // The first one answers a bot without a model: the account's own keys come before a service it has not agreed to.
    models: freeServiceAccepted(userId, "Kilo") ? [KILO_FREE, ...own()] : [...own(), KILO_FREE],
    awaitsAgreement: (id: string) => id === KILO_FREE && !freeServiceAccepted(userId, "Kilo"),
    async runTurn(req: TurnRequest) {
      const { model } = req;
      const anonymous = model === KILO_FREE;
      if (anonymous) requireFreeService(userId, "Kilo");
      if (anonymous && req.probe) return { content: [], stopReason: "end", usage: { inputTokens: 0, outputTokens: 0, cachedTokens: 0, costUsd: 0 }, model };
      const route = routeFor(model);
      const saved = anonymous ? [] : savedFor(userId).filter((row) => FREE_LLM_PROVIDERS[row.provider] === route);
      const apiKey = saved[0] ? unseal(saved[0].key_enc) : null;
      if (!anonymous && (!route || !apiKey)) throw new ProviderError("Connect your own provider key in Settings → Models to use this FreeLLMAPI model.", { status: 403, transient: false });
      if (req.signal?.aborted) throw req.signal.reason;
      if (anonymous) useAnonymousCall(userId);
      const client = new OpenAiCompatProvider({
        id: NATIVE_FREE_LLM_ID, label: anonymous ? "Kilo" : route!.name, baseUrl: anonymous ? KILO_BASE_URL : route!.origin,
        apiKey: () => apiKey, apiKeyEnv: "", models: [model], images: route?.images ?? false, fetch: directFetch,
        // One free answer stays short (speed and quota): held here, so a caller asking for more cannot lift it.
        maxOutputTokens: 8192,
      });
      const result = await client.runTurn(req);
      return { ...result, model, usage: { ...result.usage, ...(anonymous || route === FREE_LLM_PROVIDERS.openrouter ? { costUsd: 0 } : {}) } };
    },
    readsImages: (id: string) => routeFor(id)?.images ?? false,
  };
}

const FR = {
  "FreeLLMAPI is unavailable. Try again shortly.": "FreeLLMAPI est momentanément indisponible. Réessaie dans un instant.",
  "Choose a provider and enter an API key.": "Choisis un fournisseur et saisis une clé API.",
  "This provider refused the key.": "Le fournisseur a refusé la clé.",
  "The provider could not verify the key. Try again shortly.": "Le fournisseur n’a pas pu vérifier la clé. Réessaie dans un instant.",
  "Too many tries. Wait a little and try again.": "Trop d’essais. Attends un peu avant de réessayer.",
};

export function registerFreeLlmRoutes(api: Hono<any>, verify = guardedFetch) {
  const checks = new RateWindow(8, 60_000);
  function status(userId: string) {
    const connected = new Set(savedFor(userId).map((row) => row.provider));
    return {
      available: freeLlmEnabled(), accepted: freeServiceAccepted(userId, "Kilo"), freeRef: freeLlmRef(KILO_FREE), dailyLimit: DAILY_FREE_CALLS,
      providers: Object.entries(FREE_LLM_PROVIDERS).map(([id, route]) => ({ id, name: route.name, link: route.link, ref: freeLlmRef(route.model), connected: connected.has(id as FreeLlmProviderId) })),
    };
  }
  api.get("/freellmapi", (c) => c.json(status((c.get("user") as UserRecord).id)));
  api.put("/freellmapi/:provider", async (c) => {
    const user = c.get("user") as UserRecord;
    const error = (text: keyof typeof FR, code: 400 | 429 | 502 | 503) => c.json({ error: localize(user.locale, text, FR) }, code);
    const id = c.req.param("provider");
    const data = await c.req.json().catch(() => null);
    const key = typeof data?.key === "string" ? data.key.trim() : "";
    if (!isFreeLlmProviderId(id) || !/^[\x21-\x7e]{8,512}$/.test(key)) return error("Choose a provider and enter an API key.", 400);
    if (!freeLlmEnabled()) return error("FreeLLMAPI is unavailable. Try again shortly.", 503);
    if (checks.over(user.id)) return error("Too many tries. Wait a little and try again.", 429);
    try {
      const headers: Record<string, string> = id === "google" ? { "x-goog-api-key": key } : { authorization: `Bearer ${key}` };
      const res = await verify(FREE_LLM_PROVIDERS[id].verify, { headers, redirect: "error", signal: AbortSignal.timeout(10_000) });
      await res.body?.cancel().catch(() => {});
      if ([400, 401, 403].includes(res.status)) return error("This provider refused the key.", 400);
      if (!res.ok) return error("The provider could not verify the key. Try again shortly.", 502);
    } catch { return error("The provider could not verify the key. Try again shortly.", 502); }
    q.run("INSERT INTO freellmapi_keys (user_id, provider, key_enc) VALUES (?, ?, ?) ON CONFLICT (user_id, provider) DO UPDATE SET key_enc = excluded.key_enc", user.id, id, seal(key));
    audit(user.id, "apps", `FreeLLMAPI: ${id} connected`);
    return c.json(status(user.id));
  });
  api.delete("/freellmapi/:provider", async (c) => {
    const user = c.get("user") as UserRecord;
    const id = c.req.param("provider");
    if (isFreeLlmProviderId(id) && q.run("DELETE FROM freellmapi_keys WHERE user_id = ? AND provider = ?", user.id, id).changes) {
        audit(user.id, "apps", `FreeLLMAPI: ${id} disconnected`);
    }
    return c.json(status(user.id));
  });
}
