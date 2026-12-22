import { q } from "./db.js";
import { sharedFreeStatus } from "./freemodels.js";
import { isOperator } from "./hosted.js";
import type { KeyQuotaView, QuotaGauge } from "./modelgrouptypes.js";
import { guardedFetch } from "./net.js"; import { firstJson } from "./textdecode.js";
import { OPENROUTER_HEADERS, openRouterBase } from "./openrouter.js";
import { creditKindOf } from "./providercredit.js";
import { keyOrder } from "./providerkeys.js";

/**
 * Quota gauge per key in Settings → Models (audit magpie, À faire n° 3, line 36). Only the providers' own documented,
 * free reads are used — no token is spent:
 * - OpenRouter, GET {base}/key with that key: `data.limit` (the key's credit limit, null when unlimited),
 *   `data.limit_remaining` (null when unlimited) and `data.free_model_daily_requests` { used, limit, remaining }
 *   (https://openrouter.ai/docs/api-reference/limits, the same reads as providercredit.ts and freemodels.ts).
 * - DeepSeek, GET {base}/user/balance: `balance_infos[].total_balance` in USD (https://api-docs.deepseek.com/api/get-user-balance).
 * - The server's free share (freemodels.ts): this account's requests left today, and for an operator the shared pool.
 * Anything else has no documented read: its gauge says « inconnu », never 0 %. Readings are kept 5 minutes per key.
 * Isolation: only the account's own providers (user_providers by user id) and its own keys (providerkeys.ts keyOrder);
 * a key's value never leaves this module.
 */
const TTL_MS = 5 * 60_000;
const cache = new Map<string, { at: number; view: KeyQuotaView }>();
/** Tests: forget the readings. */
export const resetKeyQuota = () => cache.clear();

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() && Number.isFinite(Number(v)) ? Number(v) : null);
const json = async (res: Response) => (await firstJson(res).catch(() => null)) as any;

async function readOpenRouter(key: string): Promise<{ status: KeyQuotaView["status"]; gauges: QuotaGauge[] }> {
  const res = await guardedFetch(`${openRouterBase()}/key`, { headers: { authorization: `Bearer ${key}`, ...OPENROUTER_HEADERS }, signal: AbortSignal.timeout(15_000) });
  const j = await json(res);
  if (res.status === 401 || res.status === 403) return { status: "refused", gauges: [] };
  if (!res.ok || !j?.data) return { status: "unknown", gauges: [] };
  const d = j.data, f = d.free_model_daily_requests;
  const gauges: QuotaGauge[] = [{ kind: "credit_usd", left: num(d.limit_remaining), total: num(d.limit) }];
  if (f && typeof f === "object") gauges.push({ kind: "free_requests", left: num(f.remaining), total: num(f.limit) });
  return { status: "ok", gauges };
}

async function readDeepSeek(baseUrl: string, key: string): Promise<{ status: KeyQuotaView["status"]; gauges: QuotaGauge[] }> {
  const res = await guardedFetch(`${baseUrl.replace(/(?<!\/)\/+$/, "")}/user/balance`, { headers: { authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(15_000) });
  const j = await json(res);
  if (res.status === 401 || res.status === 403) return { status: "refused", gauges: [] };
  if (!res.ok || !Array.isArray(j?.balance_infos)) return { status: "unknown", gauges: [] };
  const usd = j.balance_infos.find((b: any) => b?.currency === "USD");
  return { status: "ok", gauges: [{ kind: "credit_usd", left: usd ? num(usd.total_balance) : null, total: null }] };
}

/** Every key of the account's own providers, with its gauges; then the server's free share it uses, if any. */
export async function keyQuotas(userId: string, fresh = false, t = Date.now()): Promise<KeyQuotaView[]> {
  const out: KeyQuotaView[] = [];
  const providers = q.all<{ id: string; name: string; base_url: string; preset: string; key_enc: string | null }>(
    "SELECT id, name, base_url, preset, key_enc FROM user_providers WHERE user_id = ? AND preset != 'monservice' ORDER BY created_at", userId);
  for (const p of providers) {
    const kind = creditKindOf(p.base_url, p.preset);
    for (const k of keyOrder({ id: p.id, userId, mainKeyEnc: p.key_enc }, undefined)) {
      const ck = `${userId}|${p.id}|${k.id}`;
      const hit = cache.get(ck);
      if (hit && !fresh && t - hit.at < TTL_MS) { out.push({ ...hit.view, keyName: k.name, providerName: p.name }); continue; }
      let r: { status: KeyQuotaView["status"]; gauges: QuotaGauge[] } = { status: "unknown", gauges: [] };
      try { if (kind === "openrouter") r = await readOpenRouter(k.value); else if (kind === "deepseek") r = await readDeepSeek(p.base_url, k.value); }
      catch { /* not reachable now: unknown */ }
      const view: KeyQuotaView = { providerId: p.id, providerName: p.name, keyId: k.id, keyName: k.name, status: r.status, gauges: r.gauges, checkedAt: t };
      cache.set(ck, { at: t, view });
      out.push(view);
    }
  }
  const shared = sharedFreeStatus(userId);
  if (shared.eligible) {
    const gauges: QuotaGauge[] = [{ kind: "free_share", left: Math.max(0, shared.cap - shared.usedToday), total: shared.cap }];
    if (isOperator(userId)) gauges.push({ kind: "free_requests", left: shared.poolRemaining, total: null });
    out.push({ providerId: "orfree", providerName: "OpenRouter", keyId: "server", keyName: "@server-free", status: "ok", gauges, checkedAt: t });
  }
  return out;
}
