import { apiProviders } from "./apimodels.js";
import { FREE_ID, FREE_ROUTER, isFreeId } from "./freemodels.js";
import { freeServiceAccepted } from "./freeservice.js";
import { isHostedStop } from "./hosted.js";
import { tr } from "./i18n.js";
import { NATIVE_FREE_LLM_ID } from "./llm/freellmapi-models.js";
import { MON_SERVICE, QWEN_PRIVATE_ID, modelAvailable, modelLabel, resolveModel } from "./llm/index.js";
import { ProviderError } from "./llm/types.js";
import { monServiceView } from "./monservice.js";
import { isOpenRouterUrl } from "./openrouter.js";
import { rows, type BotRecord } from "./store.js";
import { CLOUDFLARE_FREE_MODEL, CLOUDFLARE_FREE_PRESET, CLOUDFLARE_WORKERS_URL } from "./cloudflare-config.js";
import { NVIDIA_BUILD_URL, NVIDIA_FREE_MODELS, NVIDIA_FREE_PRESET } from "./nvidia-build-config.js";
import type { Locale } from "./shared.js";

export const KILO_FREE_REF = `${NATIVE_FREE_LLM_ID}:kilo-auto/free`;

type FreeFamily = "kilo" | "openrouter" | "cloudflare" | "nvidia";
export function freeModelFamily(ref: string, userId: string): FreeFamily | null {
  const sep = ref.indexOf(":");
  if (sep < 0) return null;
  const providerId = ref.slice(0, sep), model = ref.slice(sep + 1);
  if (providerId === FREE_ID && isFreeId(model)) return "openrouter";
  if (ref === KILO_FREE_REF) return "kilo";
  if (providerId === NATIVE_FREE_LLM_ID && model === FREE_ROUTER) return "openrouter";
  const own = providerId === MON_SERVICE ? monServiceView(userId) : providerId.startsWith("up-") ? apiProviders.get(userId, providerId) : null;
  const base = own?.hasKey ? own.baseUrl : providerId === MON_SERVICE ? process.env.MONSERVICE_BASE_URL ?? "" : "";
  if (own && "preset" in own && own.preset === CLOUDFLARE_FREE_PRESET && CLOUDFLARE_WORKERS_URL.test(base)
    && model === CLOUDFLARE_FREE_MODEL && own.models.some((m) => m.id === model)) return "cloudflare";
  if (own && "preset" in own && own.preset === NVIDIA_FREE_PRESET && base === NVIDIA_BUILD_URL
    && NVIDIA_FREE_MODELS.includes(model) && own.models.some((m) => m.id === model)) return "nvidia";
  return isOpenRouterUrl(base) && isFreeId(model) ? "openrouter" : null;
}

function resolvedFamily(ref: string, userId: string): FreeFamily | null {
  const direct = freeModelFamily(ref, userId);
  if (direct) return direct;
  try {
    const { provider, model } = resolveModel(ref, userId);
    return freeModelFamily(`${provider.id}:${model}`, userId);
  } catch { return null; }
}

/** The external free services this account has agreed to, each by its name (freeservice.ts): never an unasked backup before that. */
const freeServiceRefs = (userId: string): string[] => [...(freeServiceAccepted(userId, "Kilo") ? [KILO_FREE_REF] : []), ...(freeServiceAccepted(userId, "OpenRouter") ? [`${FREE_ID}:${FREE_ROUTER}`] : [])];

/** Try the connected NVIDIA trial models, then the existing free providers. NVIDIA sets limits per model. */
export function automaticFreeBackups(ref: string, userId: string): string[] | null {
  const family = resolvedFamily(ref, userId);
  if (!family) return null;
  const providers = apiProviders.list(userId);
  const cloudflare = family === "cloudflare" ? undefined : providers
    .filter((provider) => provider.preset === CLOUDFLARE_FREE_PRESET)
    .map((provider) => `${provider.id}:${CLOUDFLARE_FREE_MODEL}`)
    .find((next) => freeModelFamily(next, userId) === "cloudflare" && modelAvailable(next, userId));
  const nvidia = providers.filter((provider) => provider.preset === NVIDIA_FREE_PRESET && provider.hasKey && provider.baseUrl === NVIDIA_BUILD_URL);
  const selectedNvidiaModel = family === "nvidia" ? resolveModel(ref, userId).model : undefined;
  const nvidiaBackups = NVIDIA_FREE_MODELS.filter((model) => model !== selectedNvidiaModel).flatMap((model) => {
    const next = nvidia.map((provider) => `${provider.id}:${model}`)
      .find((candidate) => freeModelFamily(candidate, userId) === "nvidia" && modelAvailable(candidate, userId));
    return next ? [next] : [];
  });
  const otherBackups = [...freeServiceRefs(userId), cloudflare]
    .filter((next): next is string => !!next && freeModelFamily(next, userId) !== family && modelAvailable(next, userId));
  return [...nvidiaBackups, ...otherBackups];
}

/**
 * « Modèle de secours automatique » without any backup chosen (none on the bot, none for the account, none on the server):
 * the external free services this account has agreed to, when the free relay is on (Settings → Models). Empty when there
 * is none, and always behind the owner's private model, which was picked for staying on the server: the turn then ends
 * with the failure card.
 */
export function defaultFreeBackups(userId: string, behind = ""): string[] {
  return behind.startsWith(`${QWEN_PRIVATE_ID}:`) ? [] : freeServiceRefs(userId).filter((ref) => modelAvailable(ref, userId));
}

type FreeCooldown = { until: number; cause: "quota" | "unavailable" };
const cooldowns = new Map<string, FreeCooldown>();
function quotaKey(userId: string, family: FreeFamily, ref: string): string {
  if (family !== "nvidia") return `${userId}:${family}`;
  return `${userId}:nvidia:${resolveModel(ref, userId).model}`;
}

export function pauseFreeRoute(ref: string, userId: string, ms: number | null | undefined, now = Date.now(), cause: FreeCooldown["cause"] = "quota") {
  const family = resolvedFamily(ref, userId);
  if (!family) return;
  const key = quotaKey(userId, family, ref);
  const until = now + Math.max(1000, Math.min(86_400_000, ms ?? 60_000));
  if ((cooldowns.get(key)?.until ?? 0) <= until) cooldowns.set(key, { until, cause });
  if (cooldowns.size > 5000) {
    for (const [id, wait] of cooldowns) if (wait.until <= now) cooldowns.delete(id);
    while (cooldowns.size > 5000) cooldowns.delete(cooldowns.keys().next().value!);
  }
}

export function freeRouteCooldown(ref: string, userId: string, now = Date.now()): FreeCooldown["cause"] | null {
  const family = resolvedFamily(ref, userId);
  if (!family) return null;
  const key = quotaKey(userId, family, ref), wait = cooldowns.get(key);
  if (!wait) return null;
  if (wait.until > now) return wait.cause;
  cooldowns.delete(key);
  return null;
}

export const freeRouteCooling = (ref: string, userId: string, now = Date.now()) => freeRouteCooldown(ref, userId, now) !== null;

export function freeQuotaDelay(err: unknown): number | null {
  if (isHostedStop(err) && err.reason === "free") return (err as { retryAfterMs?: number }).retryAfterMs ?? 60_000;
  if (err instanceof ProviderError && (err.code === "out_of_credit" || err.status === 429)) return err.retryAfterMs ?? 60_000;
  return null;
}

/** A live failure shared by turns on this route, rather than a problem specific to the current prompt. */
export function freeUnavailableDelay(err: unknown): number | null {
  if (!(err instanceof ProviderError) || err.code === "content_filter" || err.code === "context_length") return null;
  if (err.status === 401 || err.status === 403 || err.status === 404) return 120_000;
  if (err.code === "timeout" || err.status === 408 || (err.status ?? 0) >= 500 || (err.transient && err.status == null)) return err.retryAfterMs ?? 30_000;
  return null;
}

export function freeRelayNotice(bot: BotRecord, thread: number, locale: Locale, from: string, next: string) {
  rows.append(bot, { kind: "notice", tone: "info", text: tr(locale, "The quota for {model} is used up. I am continuing with {next}.", {
    model: modelLabel(from, bot.userId), next: modelLabel(next, bot.userId),
  }) }, thread);
}
