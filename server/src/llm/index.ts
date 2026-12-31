import { AnthropicProvider } from "./anthropic.js";
import { DemoProvider } from "./demo.js";
import { OpenAiCompatProvider } from "./openai-compat.js";
import type { LlmProvider } from "./types.js";
import { withTimeouts } from "./timeouts.js";
import { readsImages, setReaderSource, withImageReading } from "./imagetext.js";
import { withMasking } from "../secretmask.js";
import { NATIVE_FREE_LLM_ID } from "./freellmapi-models.js";

export * from "./types.js";

/** The provider id of « Mon service » (monservice.ts): model references "monservice:<model>". */
export const MON_SERVICE = "monservice";
/** The provider id of « Qwen (serveur privé) » (qwen-private.ts): the owner's self-hosted Qwen, 0 per message. */
export const QWEN_PRIVATE_ID = "qwenprive";

const list = (env: string | undefined, fallback: string[]) =>
  env ? env.split(",").map((s) => s.trim()).filter(Boolean) : fallback;

const providers: LlmProvider[] = [
  new AnthropicProvider(),
  new OpenAiCompatProvider({
    id: "xai", label: "xAI", baseUrl: process.env.XAI_BASE_URL ?? "https://api.x.ai/v1", apiKeyEnv: "XAI_API_KEY",
    models: list(process.env.XAI_MODELS, ["grok-4.7"]), sendsEffort: false,
  }),
  // « Muse (Meta) » : les modèles Muse de Meta via la Meta Model API publique (dev.meta.ai, lue 2026-12-28 :
  // https://dev.meta.ai/docs/coding-agents — base https://api.meta.ai/v1, Chat Completions OpenAI-compatible,
  // Authorization: Bearer $MODEL_API_KEY). Ce n'est PAS l'assistant personnel Muse ni un abonnement Muse :
  // c'est une API payée au token avec la clé de l'instance (MODEL_API_KEY), absente = fournisseur invisible.
  new OpenAiCompatProvider({
    id: "meta", label: "Muse (Meta)", baseUrl: process.env.META_BASE_URL ?? "https://api.meta.ai/v1", apiKeyEnv: "MODEL_API_KEY",
    models: list(process.env.META_MODELS, ["muse-wonder-1.0", "muse-spark-1.3"]), sendsEffort: true,
    maxTokensField: "max_completion_tokens",
  }),
  new OpenAiCompatProvider({
    id: "openai", label: "OpenAI-compatible", baseUrl: process.env.OPENAI_BASE_URL ?? "https://api.openai.com/v1", apiKeyEnv: "OPENAI_API_KEY",
    models: list(process.env.OPENAI_MODELS, ["gpt-5"]), sendsEffort: false,
  }),
  // « Mon service » (monservice.ts): the owner's own OpenAI-compatible service, server-wide from .env. Off (and listed
  // nowhere) unless MONSERVICE_BASE_URL, MONSERVICE_API_KEY and MONSERVICE_MODELS are all set.
  new OpenAiCompatProvider({
    id: MON_SERVICE, label: "Mon service", baseUrl: (process.env.MONSERVICE_BASE_URL ?? "").trim().replace(/(?<!\/)\/+$/, ""), apiKeyEnv: "MONSERVICE_API_KEY",
    models: list(process.env.MONSERVICE_MODELS, []), sendsEffort: false,
    apiKey: () => { const k = process.env.MONSERVICE_API_KEY?.trim(); return k && /^https?:\/\//.test(process.env.MONSERVICE_BASE_URL ?? "") && list(process.env.MONSERVICE_MODELS, []).length ? k : null; },
  }),
  new DemoProvider(),
].map((p) => withTimeouts(p)); // every model call is cut when the provider goes silent (timeouts.ts)

/**
 * Adds a provider at the END of the list, after the built-in ones (qwen-private.ts: « Qwen (serveur privé) »). A provider
 * with `allowedFor` is only for the accounts it names and is never an implicit choice (server default, first usable
 * provider): it answers only a reference that names it.
 */
export function appendProvider(p: LlmProvider) {
  if (!providers.some((x) => x.id === p.id)) providers.push(withTimeouts(p));
}
const implicit = (p: LlmProvider) => !p.allowedFor;

/** Adds a provider at the front of the list (used by tests and by embedders with their own model). */
export function registerProvider(p: LlmProvider) {
  providers.unshift(withTimeouts(p));
}

export function listProviders(): LlmProvider[] {
  return providers;
}

/**
 * Providers a user set up themselves (Settings → Models → API providers; apimodels.ts). They are only ever looked up with
 * that user's id: one account never resolves, lists or pays for another's. Their ids start with "up-".
 */
let userProviderSource: (userId: string) => LlmProvider[] = () => [];
export const setUserProviderSource = (fn: (userId: string) => LlmProvider[]) => { userProviderSource = fn; };
export const userProvidersOf = (userId: string | null | undefined): LlmProvider[] => (userId ? userProviderSource(userId) : []);
export const isUserProviderRef = (ref: string | null | undefined) => !!ref && ref.startsWith("up-");
/**
 * « Mon service » set up by the account itself (Settings → Models; monservice.ts): it answers "monservice:…" for that
 * account before the server's own (.env), and is never looked up for another account.
 */
let monServiceSource: (userId: string) => LlmProvider | null = () => null;
export const setMonServiceSource = (fn: (userId: string) => LlmProvider | null) => { monServiceSource = fn; };
const ownMonService = (userId: string | null | undefined): LlmProvider | null => { const p = userId ? monServiceSource(userId) : null; return p?.available() && p.models.length ? p : null; };
/**
 * The free models (freemodels.ts): OpenRouter's Free Models Router for an account that may use it — the server's shared
 * key on the free plan, or the account's own OpenRouter. `replaces`: a provider this account may not pay for right now
 * (hosted mode: the operator's keys with no budget) gives way to the free one, so a free account's default model is
 * free. References "orfree:<model>"; never another account's key.
 */
export interface FreeRoute { id: string; provider(userId: string): LlmProvider | null; replaces(userId: string, p: LlmProvider): boolean }
let freeRoute: FreeRoute | null = null;
export const setFreeRoute = (r: FreeRoute | null) => { freeRoute = r; };
const freeFor = (userId: string | null | undefined): LlmProvider | null => (freeRoute && userId ? freeRoute.provider(userId) : null);
const isFreeRef = (ref: string | null | undefined) => !!freeRoute && !!ref && ref.startsWith(`${freeRoute.id}:`);
/**
 * Named model groups (modelgroups.ts): "group:<name>" is answered by the account's group provider, which resolves each
 * member for that same account. `freeDefault`: the group that answers where the account would fall back to the free models.
 */
export interface GroupRoute { id: string; provider(userId: string): LlmProvider | null; has(userId: string, name: string): boolean; freeDefault(userId: string): string | null }
let groupRoute: GroupRoute | null = null;
export const setGroupRoute = (r: GroupRoute | null) => { groupRoute = r; };
const isGroupRef = (ref: string | null | undefined) => !!groupRoute && !!ref && ref.startsWith(`${groupRoute.id}:`);

/** The server's providers as this account sees them in its pickers: its own « Mon service » in place of the server's. */
export function providersFor(userId: string | null | undefined): LlmProvider[] {
  const own = ownMonService(userId);
  const free = freeFor(userId);
  const group = groupRoute && userId ? groupRoute.provider(userId) : null;
  const list = [...providers, ...(free ? [free] : []), ...(group ? [group] : [])];
  if (!own) return list;
  const view: LlmProvider = { id: MON_SERVICE, label: own.label, models: own.models, available: () => own.available(), runTurn: (r) => own.runTurn(r) };
  return list.map((p) => (p.id === MON_SERVICE ? view : p));
}
/** A user's own provider named by a reference ("up-…:model"), when it belongs to that user and is usable. */
function userProviderFor(ref: string, userId: string | null | undefined): LlmProvider | null {
  if (ref.startsWith(`${MON_SERVICE}:`)) return ownMonService(userId);
  const sep = ref.indexOf(":");
  if (sep <= 0 || !isUserProviderRef(ref)) return null;
  const p = userProvidersOf(userId).find((x) => x.id === ref.slice(0, sep));
  return p?.available() ? p : null;
}

/**
 * Hosted mode (hosted.ts) narrows what an account may use: `allowed` says whether this account may use a server provider
 * at all (a "bring your own key" plan never may), and `wrap` hands out the provider tagged for metering and the budget's
 * hard stop at call time. Without hosted mode both are absent and nothing changes.
 */
export interface ProviderGate { allowed(userId: string, p: LlmProvider): boolean; wrap(userId: string, p: LlmProvider): LlmProvider; /** The error to give when the account has nothing it may use. */ none(userId: string): Error | null }
let gate: ProviderGate | null = null;
export const setProviderGate = (g: ProviderGate | null) => { gate = g; };
const permitted = (userId: string | null | undefined, p: LlmProvider) =>
  (!p.allowedFor || (!!userId && p.allowedFor(userId))) && (!gate || !userId || gate.allowed(userId, p));
/** Every provider handed out has its calls guarded against silence (timeouts.ts: the same object, guarded in place). */
const handOut = (userId: string | null | undefined, r: { provider: LlmProvider; model: string }) => {
  withTimeouts(r.provider);
  const p = gate && userId ? gate.wrap(userId, r.provider) : r.provider;
  // A model that does not read images gets each picture read for it by a model of this account (imagetext.ts).
  // Magpie audit item 4 (secretmask.ts): secrets are masked just before every call and put back in what comes back.
  return { provider: withMasking(withImageReading(p, r.model, userId, r.provider, r.provider.id !== QWEN_PRIVATE_ID), userId), model: r.model };
};

/** The models of this account that read images, best first (imagetext.ts): a chosen reader, the same provider, its own, the server's. */
setReaderSource({
  candidates(userId, current) {
    const refs = (process.env.IMAGE_READER_MODEL ?? "").split(",").map((s) => s.trim()).filter(Boolean);
    const own = userProvidersOf(userId).filter((p) => p.available());
    for (const p of [current, ...own, ...providers.filter((x) => x.available())])
      if (p.id !== "demo") for (const m of p.models) if (readsImages(p, m)) refs.push(`${p.id}:${m}`);
    return [...new Set(refs)].filter((ref) => modelAvailable(ref, userId));
  },
  resolve: (ref, userId) => (modelAvailable(ref, userId) ? resolveModel(ref, userId) : null),
});

/** A private reference must resolve to the exact registered alias, never to an implicit, free or paid provider. */
function exactPrivateRoute(ref: string, userId?: string | null): { provider: LlmProvider; model: string } | null {
  const model = ref.slice(QWEN_PRIVATE_ID.length + 1);
  const provider = providers.find(p => p.id === QWEN_PRIVATE_ID);
  return provider && provider.models.includes(model) && provider.available() && permitted(userId, provider) ? { provider, model } : null;
}

/** Model references are "provider:model". A bare model name resolves to whichever provider lists it. */
export function resolveModel(ref: string | null | undefined, userId?: string | null): { provider: LlmProvider; model: string } {
  if (ref?.startsWith(`${QWEN_PRIVATE_ID}:`)) {
    const route = exactPrivateRoute(ref, userId);
    if (!route) throw new Error("Private model is unavailable, unknown or not authorized. No alternative provider was called.");
    return handOut(userId, route);
  }
  // A group is never wrapped (metering, image reading): each of its members is, when the group resolves it.
  const group = groupRoute && userId ? groupRoute.provider(userId) : null;
  if (group && isGroupRef(ref) && groupRoute!.has(userId!, ref!.slice(ref!.indexOf(":") + 1))) return { provider: group, model: ref!.slice(ref!.indexOf(":") + 1) };
  const raw = resolveRaw(ref, userId);
  const dflt = group && freeRoute && raw.provider.id === freeRoute.id && !isFreeRef(ref) && !raw.provider.awaitsAgreement?.(raw.model) ? groupRoute!.freeDefault(userId!) : null;
  return dflt ? { provider: group!, model: dflt } : handOut(userId, raw);
}
function resolveRaw(ref: string | null | undefined, userId?: string | null): { provider: LlmProvider; model: string } {
  const free = freeFor(userId);
  if (free && isFreeRef(ref)) return { provider: free, model: ref!.slice(ref!.indexOf(":") + 1) };
  let base: { provider: LlmProvider; model: string };
  try { base = resolveBase(ref, userId); } catch (err) { if (free) return { provider: free, model: free.models[0] }; throw err; }
  if (!free || !userId || !freeRoute!.replaces(userId, base.provider)) return base;
  // While the free service waits for the account's agreement, a model the account connected itself answers.
  const own = free.awaitsAgreement?.(free.models[0]) ? ownFirst(userId) : undefined;
  return own && !own.awaitsAgreement?.(own.models[0]) ? { provider: own, model: own.models[0] } : { provider: free, model: free.models[0] };
}
/** The account's first usable model of its own; an external free service it has not agreed to comes last (freeservice.ts). */
function ownFirst(userId: string | null | undefined): LlmProvider | undefined {
  const own = userProvidersOf(userId).filter((p) => p.available() && p.models.length);
  return own.find((p) => !p.awaitsAgreement?.(p.models[0])) ?? own[0];
}
function resolveBase(ref: string | null | undefined, userId?: string | null): { provider: LlmProvider; model: string } {
  const usable = providers.filter((p) => p.available() && permitted(userId, p));
  const implicitUsable = usable.filter(implicit);
  if (ref) {
    const own = userProviderFor(ref, userId);
    if (own) return { provider: own, model: ref.slice(ref.indexOf(":") + 1) };
    const sep = ref.indexOf(":");
    if (sep > 0) {
      const p = providers.find((x) => x.id === ref.slice(0, sep));
      if (p?.available() && permitted(userId, p)) return { provider: p, model: ref.slice(sep + 1) };
    }
    const owner = implicitUsable.find((p) => p.models.includes(ref));
    if (owner) return { provider: owner, model: ref };
  }
  // No model on the server itself: a model the user set up is better than nothing.
  const first = implicitUsable[0] ?? ownFirst(userId);
  if (!first && gate && userId) { const e = gate.none(userId); if (e) throw e; }
  if (!first) throw new Error("No model provider is configured. Add ANTHROPIC_API_KEY (or XAI_API_KEY / OPENAI_API_KEY / MODEL_API_KEY for Muse (Meta)) to .env.");
  return { provider: first, model: first.models[0] };
}

/** How a model reference reads in the chat: a user's own provider by its name ("DeepSeek deepseek-flash"), else as is. */
export function modelLabel(ref: string, userId?: string | null): string {
  const p = isUserProviderRef(ref) ? userProvidersOf(userId).find((x) => x.id === ref.slice(0, ref.indexOf(":"))) : isFreeRef(ref) ? freeFor(userId) : isGroupRef(ref) && userId ? groupRoute!.provider(userId) : null;
  return p ? `${p.label} ${ref.slice(ref.indexOf(":") + 1)}` : ref;
}

export function defaultModelRef(): string {
  if (process.env.DEFAULT_MODEL) return process.env.DEFAULT_MODEL;
  const first = providers.find((p) => p.available() && implicit(p)) ?? providers[0];
  return `${first.id}:${first.models[0]}`;
}

/** Whether a reference names an external free service this account has not agreed to yet (freeservice.ts). */
export function awaitsAgreement(ref: string, userId?: string | null): boolean {
  const p = isFreeRef(ref) ? freeFor(userId) : isUserProviderRef(ref) ? userProviderFor(ref, userId) : null;
  return !!p?.awaitsAgreement?.(ref.slice(ref.indexOf(":") + 1));
}
/** Whether a reference names a model of a provider that is set up here (unlike resolveModel, never falls back). */
export function modelAvailable(ref: string, userId?: string | null): boolean {
  if (ref.startsWith(`${QWEN_PRIVATE_ID}:`)) return exactPrivateRoute(ref, userId) !== null;
  if (awaitsAgreement(ref, userId)) return false;
  if (isFreeRef(ref)) return !!freeFor(userId);
  if (isGroupRef(ref)) return !!userId && groupRoute!.has(userId, ref.slice(ref.indexOf(":") + 1));
  if (isUserProviderRef(ref)) {
    const own = userProviderFor(ref, userId);
    return !!own && (own.id !== NATIVE_FREE_LLM_ID || own.models.includes(ref.slice(ref.indexOf(":") + 1)));
  }
  if (userProviderFor(ref, userId)) return true; // the account's own « Mon service »
  const sep = ref.indexOf(":");
  if (sep > 0) {
    const p = providers.find((x) => x.id === ref.slice(0, sep));
    return !!p && p.available() && permitted(userId, p);
  }
  return providers.some((p) => p.available() && implicit(p) && permitted(userId, p) && p.models.includes(ref));
}
