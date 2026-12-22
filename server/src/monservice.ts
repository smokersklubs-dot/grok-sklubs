import { unseal } from "./auth.js";
import { apiProviders, cleanBaseUrl, cleanModels } from "./apimodels.js";
import { q } from "./db.js";
import { listProviders, MON_SERVICE, setMonServiceSource } from "./llm/index.js";
import { assertPublicUrl, BlockedAddressError, fetchProblem, guardedFetch } from "./net.js"; import { firstJson, firstText } from "./textdecode.js";
import type { ApiProviderModel } from "./shared.js";

/**
 * « Mon service »: a slot for the owner's own AI service, any endpoint speaking the OpenAI-compatible chat-completions
 * format (llm/openai-compat.ts, the same OpenAiCompatProvider as every other API provider). Its model references are
 * "monservice:<model>" (llm/index.ts MON_SERVICE).
 *
 * Two ways to set it up:
 *  - Settings → Models → « Mon service » (monserviceroutes.ts): the account's own base URL, key and models. It is kept as
 *    one `user_providers` row of preset "monservice" (apimodels.ts), so its key is sealed like every provider key
 *    (auth.ts seal, rotated with them by datakeyrotate.ts), never sent back to the browser (hasKey only), and every
 *    request to its address goes through the outbound guard (net.ts guardedFetch: https only, no private address unless
 *    ALLOW_PRIVATE_FETCH). Only that account's bots and pickers see it.
 *  - The server-wide fallback in .env: MONSERVICE_BASE_URL, MONSERVICE_API_KEY, MONSERVICE_MODELS (comma list), for every
 *    account that has no slot of its own (llm/index.ts). Off unless the three are set.
 * Nothing is set up: no model "monservice:…" is listed or resolved anywhere, so no bot can use it.
 *
 * Interfaces used, OpenAI-compatible and documented:
 *  - GET {base}/models, the model list (`data[].id`): https://platform.openai.com/docs/api-reference/models/list
 *  - POST {base}/chat/completions with `max_tokens: 1`, when the service has no model list (404 / 405):
 *    https://platform.openai.com/docs/api-reference/chat/create
 */
export const MON_SERVICE_PRESET = "monservice";
export const MON_SERVICE_NAME = "Mon service";
const MAX_MODELS = 30;

interface SlotRow { id: string; base_url: string; key_enc: string | null }
const slotRow = (userId: string) => q.get<SlotRow>("SELECT id, base_url, key_enc FROM user_providers WHERE user_id = ? AND preset = ? ORDER BY created_at LIMIT 1", userId, MON_SERVICE_PRESET);

/** What the browser may see of the account's slot: never the key. */
export interface MonServiceView { baseUrl: string; hasKey: boolean; models: string[] }
export function monServiceView(userId: string): MonServiceView | null {
  const r = slotRow(userId);
  const p = r ? apiProviders.get(userId, r.id) : null;
  return p ? { baseUrl: p.baseUrl, hasKey: p.hasKey, models: p.models.map((m) => m.id) } : null;
}
/** Whether the server's own « Mon service » (.env) is set up. */
export const serverMonService = () => !!listProviders().find((p) => p.id === MON_SERVICE)?.available();

/** Model names typed by the owner (or read from the service): the same rules as every provider's models. */
export const cleanModelNames = (raw: unknown): ApiProviderModel[] => cleanModels(Array.isArray(raw) ? raw.slice(0, MAX_MODELS) : []);

export class MonServiceError extends Error {}

/** The base URL, checked: https (http only with ALLOW_PRIVATE_FETCH), no credentials or query, not a private address. */
export async function checkedBase(raw: unknown): Promise<string> {
  const base = cleanBaseUrl(raw);
  if (!base) throw new MonServiceError("Give the service's https address (for example https://api.example.com/v1).");
  try { await assertPublicUrl(base); } catch (err) {
    if (err instanceof BlockedAddressError) throw new MonServiceError("That address is on a private or local network, which this server does not reach.");
    throw new MonServiceError("That address could not be found.");
  }
  return base;
}

/** Saves (creates or changes) the account's slot. `key`: a new key, undefined keeps the saved one. */
export async function saveMonService(userId: string, f: { baseUrl?: unknown; key?: string; models?: unknown }): Promise<MonServiceView> {
  const cur = slotRow(userId);
  const baseUrl = f.baseUrl !== undefined || !cur ? await checkedBase(f.baseUrl) : undefined;
  const models = f.models !== undefined ? cleanModelNames(f.models) : undefined;
  if (!cur) {
    if (!f.key) throw new MonServiceError("Paste the service's API key first.");
    apiProviders.create(userId, { name: MON_SERVICE_NAME, baseUrl: baseUrl!, key: f.key, models: models ?? [], preset: MON_SERVICE_PRESET, images: false });
  } else {
    // A new address never keeps the old key (apimodels.ts update): the key was given for the old address.
    apiProviders.update(userId, cur.id, { ...(baseUrl !== undefined ? { baseUrl } : {}), ...(f.key ? { key: f.key } : {}), ...(models ? { models } : {}) });
  }
  return monServiceView(userId)!;
}

export function removeMonService(userId: string): boolean {
  const r = slotRow(userId);
  return r ? apiProviders.remove(userId, r.id) : false;
}

/**
 * The address and key to try: what is typed in the form, else what is saved. The saved key only ever goes to the saved
 * address (a key is never sent to an address it was not given for).
 */
async function target(userId: string, typedBase: unknown, typedKey: string | null): Promise<{ base: string; key: string }> {
  const cur = slotRow(userId);
  const base = typedBase !== undefined && typedBase !== null && String(typedBase).trim() ? await checkedBase(typedBase) : cur?.base_url;
  if (!base) throw new MonServiceError("Give the service's https address (for example https://api.example.com/v1).");
  let key = typedKey;
  if (!key && cur?.key_enc && cur.base_url === base) { try { key = unseal(cur.key_enc); } catch { key = null; } }
  if (!key) throw new MonServiceError(cur?.key_enc ? "Paste the key again for this new address." : "Paste the service's API key first.");
  return { base, key };
}

/** A failed answer in words: its status and, when the service says why in the OpenAI error format, its own message. */
async function answerProblem(res: Response, key: string): Promise<{ status: number; message: string }> {
  const text = await firstText(res).catch(() => "");
  let message = "";
  try { const j = JSON.parse(text) as { error?: { message?: unknown } | string; message?: unknown }; message = String((typeof j.error === "string" ? j.error : j.error?.message) ?? j.message ?? ""); } catch { /* not JSON: no text from the remote page */ }
  message = message.replace(/[\u0000-\u001f]+/g, " ").split(key).join("***").trim().slice(0, 200);
  return { status: res.status, message };
}
export interface Probe { ok: boolean; status?: number; message?: string; problem?: string; models?: ApiProviderModel[] }
const failed = (err: unknown): Probe => ({ ok: false, problem: err instanceof MonServiceError ? err.message : fetchProblem(err) ?? String((err as Error)?.message ?? err).slice(0, 200) });

/** GET {base}/models (no tokens used). */
export async function listMonServiceModels(userId: string, typedBase: unknown, typedKey: string | null): Promise<Probe> {
  try {
    const { base, key } = await target(userId, typedBase, typedKey);
    const res = await guardedFetch(`${base}/models`, { headers: { authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(15_000) });
    if (!res.ok) return { ok: false, ...(await answerProblem(res, key)) };
    const j = (await firstJson(res).catch(() => null)) as { data?: { id?: unknown }[] } | null;
    if (!Array.isArray(j?.data)) return { ok: false, problem: "The service sent no model list: type the model names." };
    return { ok: true, models: cleanModelNames(j!.data.map((m) => ({ id: m?.id }))) };
  } catch (err) { return failed(err); }
}

/**
 * « Tester la connexion »: GET {base}/models; when the service has no model list (404 / 405), one chat completion of at
 * most 1 output token on `model` (or the first saved model).
 */
export async function testMonService(userId: string, typedBase: unknown, typedKey: string | null, model: string | null): Promise<Probe> {
  try {
    const { base, key } = await target(userId, typedBase, typedKey);
    const res = await guardedFetch(`${base}/models`, { headers: { authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(15_000) });
    if (res.ok) { await res.body?.cancel().catch(() => {}); return { ok: true }; }
    const first = model || monServiceView(userId)?.models[0] || null;
    if ((res.status === 404 || res.status === 405) && first) {
      await res.body?.cancel().catch(() => {});
      const r = await guardedFetch(`${base}/chat/completions`, {
        method: "POST", headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
        body: JSON.stringify({ model: first, messages: [{ role: "user", content: "ping" }], max_tokens: 1, stream: false }), signal: AbortSignal.timeout(30_000),
      });
      if (r.ok) { await r.body?.cancel().catch(() => {}); return { ok: true }; }
      return { ok: false, ...(await answerProblem(r, key)) };
    }
    return { ok: false, ...(await answerProblem(res, key)) };
  } catch (err) { return failed(err); }
}

// The account's own slot answers "monservice:…" for that account (llm/index.ts), as the same provider object its row has.
setMonServiceSource((userId) => {
  const r = slotRow(userId);
  return r ? apiProviders.providersOf(userId).find((p) => p.id === r.id) ?? null : null;
});
