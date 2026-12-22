import { unseal } from "./auth.js";
import { q } from "./db.js";
import { freeServiceAccepted, registerFreeService, requireFreeService } from "./freeservice.js";
import { accessOf, hostedMode, hostedSettings, HostedStopError, operatorBlock, operatorPaid, suspended } from "./hosted.js";
import { byLocale, type LocaleTexts } from "./lang/index.js";
import { ProviderError, setFreeRoute, type LlmProvider, type TurnRequest, type TurnResult } from "./llm/index.js";
import { OpenAiCompatProvider } from "./llm/openai-compat.js";
import { guardedFetch } from "./net.js";
import { OPENROUTER_HEADERS, OPENROUTER_PRESET, openRouterBase, openRouterCatalog, openRouterError } from "./openrouter.js";
import type { RowBody } from "./shared.js";
import { users } from "./store.js";

/**
 * Launch with free accounts (owner's decision, docs/release/ETAT.md): a new account starts on the free plan and its bots
 * think on OpenRouter's free models, at no cost to anyone. Two keys can pay for nothing:
 *
 * 1. The SERVER's key (env OPENROUTER_API_KEY, the operator's OpenRouter account), for accounts on the free plan (every
 *    account when hosted mode is off) that have not connected their own OpenRouter. It is used ONLY with
 *    `openrouter/free` or a configured list of ":free" models (env FREE_MODELS). OpenRouter governs free capacity per
 *    account, "Making additional accounts or API keys will not affect your rate limits"
 *    (https://openrouter.ai/docs/api-reference/limits): every Sklubot account shares ONE pool — 20 requests a minute, 50
 *    a day until the operator's OpenRouter account has bought 10 credits once, then 1000 a day. So each account gets a
 *    daily share (env FREE_DAILY_REQUESTS_PER_ACCOUNT, default 30 model calls), and the whole server stops at the pool's
 *    `free_model_daily_requests.remaining` read from GET /api/v1/key (re-read every FREE_POOL_REFRESH_MS, 10 minutes,
 *    counted down between reads), before OpenRouter starts refusing.
 * 2. The account's OWN OpenRouter (« Se connecter avec OpenRouter », openrouteroauth.ts, or a pasted key): its own free
 *    limits and credits; nothing is counted here.
 *
 * Never a paid model: "To keep a request free, list only :free models in models, or use openrouter/free on its own,
 * which falls back only to other free models" (https://openrouter.ai/docs/guides/routing/model-variants/free.md). The
 * router "filters for models that support the features your request needs, such as … tool calling"
 * (https://openrouter.ai/docs/guides/routing/routers/free-router.md); a listed ":free" model the catalog does not show
 * with tools (GET /api/v1/models?supported_parameters=tools, openrouter.ts) is left out of tool turns. The `models`
 * fallback list is OpenRouter's documented parameter (https://openrouter.ai/docs/guides/routing/model-fallbacks.md).
 * A 429 is retried with exponential backoff, honouring Retry-After (https://openrouter.ai/docs/api-reference/limits.md
 * "Handling 429 errors"); when it persists, or the share or the pool is used up, the bot shows the « part gratuite »
 * card (reason "free", hosted.ts stopNotice) with the connect button — never a dead end, never a paid fallback.
 * Privacy: optional env FREE_DATA_COLLECTION ("allow" | "deny") and FREE_ZDR=1 add OpenRouter's documented
 * `provider.data_collection` / `provider.zdr` to the server-key requests
 * (https://openrouter.ai/docs/guides/routing/provider-selection.md); unset by default because free endpoints may
 * require allowing data collection (checked with scripts/release/openrouter-free-check.mjs, not assumed).
 */
export const FREE_ID = "orfree";
export const FREE_ROUTER = "openrouter/free";
const ID = /^[A-Za-z0-9._/@+-]{1,100}:free$/;

const serverKey = () => process.env.OPENROUTER_API_KEY?.trim() || null;
const intEnv = (name: string, dflt: number, min: number, max: number) => { const n = Number(process.env[name]); return Number.isFinite(n) && process.env[name]?.trim() ? Math.min(max, Math.max(min, Math.floor(n))) : dflt; };
export const dailyCap = () => intEnv("FREE_DAILY_REQUESTS_PER_ACCOUNT", 30, 0, 100_000);
const retries = () => intEnv("FREE_RETRIES", 2, 0, 5);
const backoffMs = () => intEnv("FREE_BACKOFF_MS", 2000, 0, 60_000);
const poolEveryMs = () => intEnv("FREE_POOL_REFRESH_MS", 600_000, 10_000, 86_400_000);

/** An explicit operator list takes precedence over catalog discovery. */
function configuredFreeIds(): string[] {
  const raw = (process.env.FREE_MODELS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  return [...new Set(raw.filter((id) => id === FREE_ROUTER || ID.test(id)))];
}
export function freeModelIds(): string[] {
  const configured = configuredFreeIds();
  return configured.length ? configured : [FREE_ROUTER];
}
export const isFreeId = (id: string) => id === FREE_ROUTER || ID.test(id);

// ── Which free ":free" models can use tools (the live catalog) ───────────────────────────────────────────────────
let toolFree: Set<string> | null = null;
/** The ":free" models the catalog shows reading images (`architecture.input_modalities` has "image", openrouter.ts). */
let visionFree: Set<string> | null = null;
let toolFreeAt = 0;
let pickerRefresh: Promise<void> | null = null;
let pickerAttemptAt = 0;
export async function refreshFreeToolModels(): Promise<void> {
  try { const cat = await openRouterCatalog(); toolFree = new Set(cat.models.filter((m) => m.free && ID.test(m.id)).map((m) => m.id)); visionFree = new Set(cat.models.filter((m) => m.free && m.images && ID.test(m.id)).map((m) => m.id)); toolFreeAt = Date.now(); }
  catch { /* not reachable: tool turns use the router meanwhile */ }
}
const toolCapable = (id: string) => id === FREE_ROUTER || !!toolFree?.has(id);
function pickerFreeIds(): string[] {
  const configured = configuredFreeIds();
  return configured.length ? configured : [FREE_ROUTER, ...(toolFree ?? [])];
}

/** Use the existing public catalog cache. Accounts without a free connection need no catalog request. */
export async function refreshFreePickerModels(userId: string): Promise<void> {
  if (configuredFreeIds().length || (!ownRow(userId) && !sharedAllowed(userId))) return;
  if (pickerRefresh) return pickerRefresh;
  const now = Date.now();
  if (now - toolFreeAt < 3_600_000 || now - pickerAttemptAt < 60_000) return;
  pickerAttemptAt = now;
  pickerRefresh = refreshFreeToolModels().finally(() => { pickerRefresh = null; });
  return pickerRefresh;
}

/** The model a call goes out with: always free; for a tool turn, one known to use tools (else the router). */
export function pickFreeModel(asked: string, tools: boolean): string {
  const list = pickerFreeIds();
  const m = list.includes(asked) ? asked : list[0];
  if (!tools || toolCapable(m)) return m;
  if (Date.now() - toolFreeAt > 3_600_000) void refreshFreeToolModels();
  return list.find(toolCapable) ?? FREE_ROUTER;
}

// ── The shared pool: per-account daily share, the pool's remaining ───────────────────────────────────────────────
q.run(`CREATE TABLE IF NOT EXISTS free_requests (user_id TEXT NOT NULL, day TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (user_id, day))`);
const today = () => new Date().toISOString().slice(0, 10); // OpenRouter's free limits are per day; the share starts again at 00:00 UTC
export const usedToday = (userId: string) => q.get<{ n: number }>("SELECT n FROM free_requests WHERE user_id = ? AND day = ?", userId, today())?.n ?? 0;
const pool: { remaining: number | null; limit: number | null; checkedAt: number } = { remaining: null, limit: null, checkedAt: 0 };

/** GET /api/v1/key with the server's key: `data.free_model_daily_requests` { used, limit, remaining }. Never throws. */
export async function refreshFreePool(): Promise<void> {
  const key = serverKey();
  pool.checkedAt = Date.now();
  if (!key) return;
  try {
    const res = await guardedFetch(`${openRouterBase()}/key`, { headers: { authorization: `Bearer ${key}`, ...OPENROUTER_HEADERS }, signal: AbortSignal.timeout(10_000) });
    const j = (await res.json().catch(() => null)) as { data?: { free_model_daily_requests?: { remaining?: unknown; limit?: unknown } } } | null;
    const d = j?.data?.free_model_daily_requests;
    if (res.ok && d && typeof d.remaining === "number") { pool.remaining = Math.max(0, d.remaining); pool.limit = typeof d.limit === "number" ? d.limit : null; }
  } catch { /* unknown for now: the per-account share still applies, and OpenRouter's 429 */ }
}
/** For tests: today's shares and the pool forgotten. */
export function resetFreeUsage() { q.run("DELETE FROM free_requests"); pool.remaining = null; pool.limit = null; pool.checkedAt = 0; }

/** One model call on the shared pool: counted, or refused with the card. */
async function takeShared(userId: string): Promise<void> {
  if (usedToday(userId) >= dailyCap()) throw new FreeQuotaError(userId, false, 86_400_000 - Date.now() % 86_400_000);
  if (Date.now() - pool.checkedAt > poolEveryMs()) await refreshFreePool();
  if (pool.remaining !== null && pool.remaining <= 0) throw new FreeQuotaError(userId, false, 86_400_000 - Date.now() % 86_400_000);
  q.run("INSERT INTO free_requests (user_id, day, n) VALUES (?, ?, 1) ON CONFLICT (user_id, day) DO UPDATE SET n = n + 1", userId, today());
  if (pool.remaining !== null) pool.remaining--;
}

/** The share or the pool is used up (or OpenRouter keeps answering 429): the bot shows the « part gratuite » card. */
export class FreeQuotaError extends Error {
  // isHostedStop() reads the name: the turn ends with hosted.ts stopNotice(…, "free"), never with a backup model.
  override readonly name = "HostedStopError";
  readonly reason = "free" as const;
  constructor(readonly userId: string, readonly own: boolean, readonly retryAfterMs?: number | null) { super(own ? "OpenRouter's free limit of this account is reached for now." : "This account's free share of today is used up."); }
}

// ── Who may use it ───────────────────────────────────────────────────────────────────────────────────────────────
const ownRow = (userId: string) => q.get<{ id: string; key_enc: string | null }>("SELECT id, key_enc FROM user_providers WHERE user_id = ? AND preset = 'openrouter' AND key_enc IS NOT NULL ORDER BY created_at LIMIT 1", userId);
const ownKey = (userId: string): string | null => { const r = ownRow(userId); return r?.key_enc ? unseal(r.key_enc) : null; };
/** The server's own key serves free models at all: a key, and a daily share above 0. */
export const sharedModelsOn = () => !!serverKey() && dailyCap() > 0;
/** The server's key may serve this account: free plan (or hosted mode off), a key, a share above 0. */
export function sharedAllowed(userId: string): boolean {
  if (!sharedModelsOn()) return false;
  if (!hostedMode()) return true;
  const a = accessOf(userId);
  return a.operator || (a.plan?.kind === "free" && a.sub?.status !== "suspended");
}
registerFreeService({ name: "OpenRouter", offeredTo: (userId) => !ownRow(userId) && sharedAllowed(userId) });

const sleep = (ms: number, signal?: AbortSignal) => new Promise<void>((resolve) => {
  const t = setTimeout(resolve, ms);
  signal?.addEventListener("abort", () => { clearTimeout(t); resolve(); }, { once: true });
});

/** The free models of one account, on its own key or on the server's shared one. */
class FreeProvider implements LlmProvider {
  readonly id = FREE_ID;
  readonly label: string;
  private inner: OpenAiCompatProvider;
  constructor(private userId: string, private own: boolean) {
    this.label = own ? "OpenRouter (gratuit, ton compte)" : "OpenRouter (gratuit)";
    this.inner = new OpenAiCompatProvider({
      id: FREE_ID, label: "OpenRouter", baseUrl: openRouterBase(), apiKeyEnv: "", models: freeModelIds(),
      apiKey: () => (this.own ? ownKey(this.userId) : serverKey()),
      fetch: (url, init) => guardedFetch(url, init), headers: OPENROUTER_HEADERS, reportsCost: true,
      extraBody: (req, hasTools) => {
        if (!isFreeId(req.model)) throw new Error("Refused: only free models may run here."); // never reached: pickFreeModel
        const out: Record<string, unknown> = {};
        if (req.model !== FREE_ROUTER) { const rest = freeModelIds().filter((x) => x !== FREE_ROUTER && x !== req.model && (!hasTools || toolCapable(x))); if (rest.length) out.models = [req.model, ...rest]; }
        const dc = process.env.FREE_DATA_COLLECTION?.trim();
        const provider: Record<string, unknown> = {};
        if (!this.own && (dc === "allow" || dc === "deny")) provider.data_collection = dc;
        if (!this.own && process.env.FREE_ZDR === "1") provider.zdr = true;
        if (Object.keys(provider).length) out.provider = provider;
        return out;
      },
      // The account's own key: its 402 (credit) is its own, told as for any OpenRouter key (openrouter.ts).
      ...(own ? { httpError: (status: number, detail: string, retryAfterMs: number | null) => openRouterError(userId, status, detail, retryAfterMs) } : {}),
    });
  }
  get models() { return pickerFreeIds(); }
  available() { return !!(this.own ? ownKey(this.userId) : serverKey()); }
  /**
   * A listed ":free" model reads images only when the catalog says so (unknown: no), so a text-only one gets each picture
   * read for it (llm/imagetext.ts) instead of an error. The router itself picks a model for the request's needs.
   */
  readsImages(model: string) { if (model === FREE_ROUTER) return true; if (!visionFree) void refreshFreeToolModels(); return !!visionFree?.has(model); }
  /** On the server's key, OpenRouter's free models are an external service the account agrees to first (freeservice.ts). */
  awaitsAgreement() { return !this.own && !freeServiceAccepted(this.userId, "OpenRouter"); }
  private probe(model: string) { return probeFree(this.userId, this.own, model); }
  async runTurn(req: TurnRequest): Promise<TurnResult> {
    if (hostedMode() && suspended(this.userId)) throw new HostedStopError("suspended", this.userId);
    if (!this.own) requireFreeService(this.userId, "OpenRouter");
    if (req.probe) return this.probe(req.model);
    if (ID.test(req.model)) await refreshFreePickerModels(this.userId);
    const model = pickFreeModel(req.model, req.tools.length > 0);
    let started = false;
    const call: TurnRequest = { ...req, model, onText: (d) => { started = true; req.onText?.(d); }, onToolStart: (id, name) => { started = true; req.onToolStart?.(id, name); } };
    for (let attempt = 0; ; attempt++) {
      if (!this.own) await takeShared(this.userId);
      try { const res = await this.inner.runTurn(call); return { ...res, usage: { ...res.usage, costUsd: res.usage.costUsd ?? 0, key: this.own ? "@own-openrouter" : "@server-free" } }; } // free: 0 $ even when not reported
      catch (err) {
        if (!(err instanceof ProviderError) || err.status !== 429 || req.signal?.aborted) throw err;
        if (req.freeRelay || started || attempt >= retries()) { if (!this.own) pool.checkedAt = 0; throw new FreeQuotaError(this.userId, this.own, err.retryAfterMs); }
        await sleep(Math.min(20_000, Math.max(backoffMs() * 3 ** attempt, err.retryAfterMs ?? 0)), req.signal);
      }
    }
  }
}

/** The health check without spending a free request: GET /api/v1/key answers whether the key works; then the share. */
async function probeFree(userId: string, own: boolean, model: string): Promise<TurnResult> {
  const key = own ? ownKey(userId) : serverKey();
  const res = await guardedFetch(`${openRouterBase()}/key`, { headers: { authorization: `Bearer ${key ?? ""}`, ...OPENROUTER_HEADERS }, signal: AbortSignal.timeout(10_000) });
  await res.body?.cancel().catch(() => {});
  if (!res.ok) throw new ProviderError(`OpenRouter API error ${res.status}`, { status: res.status, transient: res.status >= 500 || res.status === 429 });
  if (!own && !sharedFreeStatus(userId).available) throw new FreeQuotaError(userId, false);
  return { content: [{ type: "text", text: "OK" }], stopReason: "end", usage: { inputTokens: 0, outputTokens: 0, cachedTokens: 0, costUsd: 0 }, model };
}
const instances = new Map<string, FreeProvider>();
function freeProviderFor(userId: string): FreeProvider | null {
  const own = !!ownRow(userId);
  if (!own && !sharedAllowed(userId)) return null;
  const k = `${userId}|${own ? "own" : "shared"}|${openRouterBase()}`;
  let p = instances.get(k);
  if (!p) { if (instances.size > 5000) instances.clear(); instances.set(k, (p = new FreeProvider(userId, own))); }
  return p;
}

setFreeRoute({
  id: FREE_ID,
  provider: freeProviderFor,
  // Hosted mode: a model on the operator's keys that this account's plan cannot pay for right now gives way to the free one.
  replaces(userId, p) {
    if (p.id === FREE_ID || !hostedMode() || !operatorPaid(userId, p.id)) return false;
    const why = operatorBlock(userId);
    return why === "budget" || why === "byok";
  },
});

// ── What the person sees ─────────────────────────────────────────────────────────────────────────────────────────
const TEXT: LocaleTexts<{ shared: string; own: string }> = {
  fr: {
    shared: "Ta part gratuite du jour est utilisée. Reviens demain, ou connecte ton propre compte OpenRouter (gratuit) pour continuer.",
    own: "OpenRouter limite tes requêtes gratuites pour le moment (20 par minute, et 50 par jour tant que ton compte n'a pas acheté 10 crédits). Réessaie dans un moment, ou achète du crédit sur OpenRouter pour continuer.",
  },
  en: {
    shared: "Your free share for today is used up. Come back tomorrow, or connect your own OpenRouter account (free) to keep going.",
    own: "OpenRouter is limiting your free requests for now (20 a minute, and 50 a day until your account has bought 10 credits). Try again in a moment, or buy credit on OpenRouter to keep going.",
  },
  es: {
    shared: "Tu parte gratuita de hoy está agotada. Vuelve mañana, o conecta tu propia cuenta de OpenRouter (gratis) para seguir.",
    own: "OpenRouter está limitando tus solicitudes gratuitas por ahora (20 por minuto, y 50 al día mientras tu cuenta no haya comprado 10 créditos). Inténtalo de nuevo en un momento, o compra crédito en OpenRouter para seguir.",
  },
  de: {
    shared: "Dein kostenloser Anteil für heute ist aufgebraucht. Komm morgen wieder oder verbinde dein eigenes OpenRouter-Konto (kostenlos), um weiterzumachen.",
    own: "OpenRouter begrenzt gerade deine kostenlosen Anfragen (20 pro Minute und 50 pro Tag, solange dein Konto keine 10 Credits gekauft hat). Versuch es gleich noch einmal oder kaufe Guthaben bei OpenRouter, um weiterzumachen.",
  },
  it: {
    shared: "La tua parte gratuita di oggi è esaurita. Torna domani, oppure collega il tuo account OpenRouter (gratis) per continuare.",
    own: "OpenRouter sta limitando le tue richieste gratuite per ora (20 al minuto, e 50 al giorno finché il tuo account non ha comprato 10 crediti). Riprova tra un momento, oppure compra credito su OpenRouter per continuare.",
  },
  pt: {
    shared: "Sua parte gratuita de hoje acabou. Volte amanhã, ou conecte sua própria conta do OpenRouter (grátis) para continuar.",
    own: "O OpenRouter está limitando seus pedidos gratuitos por enquanto (20 por minuto, e 50 por dia enquanto sua conta não comprou 10 créditos). Tente de novo daqui a pouco, ou compre crédito no OpenRouter para continuar.",
  },
  zh: {
    shared: "你今天的免费额度已用完。明天再来，或连接你自己的 OpenRouter 账户（免费）继续使用。",
    own: "OpenRouter 目前正在限制你的免费请求（每分钟 20 次；在你的账户购买 10 个积分之前，每天 50 次）。稍后再试，或在 OpenRouter 购买额度以继续。",
  },
  ja: {
    shared: "今日の無料分を使い切りました。また明日来るか、自分の OpenRouter アカウント（無料）をつないで続けてください。",
    own: "OpenRouter が今あなたの無料リクエストを制限しています（1分あたり20回、アカウントで10クレジットを購入するまでは1日50回）。少ししてからもう一度試すか、OpenRouter でクレジットを購入して続けてください。",
  },
  ar: {
    shared: "استهلكت حصتك المجانية لهذا اليوم. عد غدًا، أو اربط حسابك الخاص على OpenRouter (مجانًا) لتتابع.",
    own: "يحدّ OpenRouter حاليًا من طلباتك المجانية (20 في الدقيقة، و50 في اليوم ما لم يشترِ حسابك 10 أرصدة). حاول مرة أخرى بعد قليل، أو اشترِ رصيدًا على OpenRouter لتتابع.",
  },
  hi: {
    shared: "आज का आपका फ़्री हिस्सा खत्म हो गया है। कल वापस आएँ, या आगे बढ़ने के लिए अपना OpenRouter अकाउंट (फ़्री) जोड़ें।",
    own: "OpenRouter अभी आपकी फ़्री रिक्वेस्ट सीमित कर रहा है (हर मिनट 20, और जब तक आपका अकाउंट 10 क्रेडिट नहीं खरीदता, हर दिन 50)। थोड़ी देर में फिर कोशिश करें, या आगे बढ़ने के लिए OpenRouter पर क्रेडिट खरीदें।",
  },
};

/** The card of hosted.ts stopNotice for reason "free": the shared share, or the account's own OpenRouter limit. */
export function freeStopNotice(userId: string): RowBody {
  const own = !!ownRow(userId);
  const t = byLocale(users.localeOf(userId), TEXT);
  return { kind: "notice", tone: "warn", text: own ? t.own : t.shared, action: { kind: "plan", reason: "free", ...(own ? { own: true } : {}), contactUrl: hostedSettings.get().contactUrl || undefined } };
}

/** Settings → Models: the account's share of the server's free pool (no key, no other account). */
export function sharedFreeStatus(userId: string): { eligible: boolean; available: boolean; accepted: boolean; usedToday: number; cap: number; poolRemaining: number | null } {
  const eligible = sharedAllowed(userId);
  const used = usedToday(userId), cap = dailyCap();
  return { eligible, accepted: freeServiceAccepted(userId, "OpenRouter"), available: eligible && used < cap && (pool.remaining === null || pool.remaining > 0), usedToday: used, cap, poolRemaining: pool.remaining };
}
export const FREE_LINKS = { credits: OPENROUTER_PRESET.creditsUrl, privacy: "https://openrouter.ai/settings/privacy" };
