import { randomUUID } from "node:crypto";

/**
 * Higgsfield — asynchronous image generation API (docs.higgsfield.ai), used only when the operator
 * configures it (IMAGE_PROVIDERS includes "higgsfield", see images.ts). Only what the public docs show:
 *
 *  - POST {base}/{model path} with `Authorization: Key <key-id>:<key-secret>`, JSON `{ prompt }` and an
 *    `Idempotency-Key`; answers `{ status: "queued", request_id, status_url, cancel_url }`.
 *    Quickstart: https://docs.higgsfield.ai/docs/quickstart
 *  - GET {base}/requests/{request_id}/status until a terminal state: `completed` carries
 *    `images: [{ url }]`; `failed` / `nsfw` / `canceled` are terminal failures (credits refunded).
 *
 * Credentials come from server environment only (HIGGSFIELD_API_KEY_ID + HIGGSFIELD_API_KEY_SECRET,
 * HF_* spellings accepted, or a single HF_KEY="id:secret") and are created in the Higgsfield Console.
 * The model is an endpoint PATH on the operator's account (HIGGSFIELD_IMAGE_MODEL), e.g. the documented
 * SOUL path "higgsfield-ai/soul/v2/standard"; which paths a given account may call is the account's —
 * an unavailable path answers 404/503 cleanly and the combiner moves on.
 */
export const HIGGSFIELD_BASE = () => (process.env.HIGGSFIELD_BASE_URL?.trim() || "https://api.higgsfield.ai").replace(/\/$/, "");

/** The combined "key-id:key-secret" header value, or "" when not fully configured. Never logged. */
export function higgsfieldKey(): string {
  const combined = process.env.HF_KEY?.trim() || process.env.HIGGSFIELD_API_KEY?.trim() || "";
  if (combined.includes(":")) return combined;
  const id = process.env.HIGGSFIELD_API_KEY_ID?.trim() || process.env.HF_API_KEY_ID?.trim() || "";
  const secret = process.env.HIGGSFIELD_API_KEY_SECRET?.trim() || process.env.HF_API_KEY_SECRET?.trim() || "";
  return id && secret ? `${id}:${secret}` : "";
}

/** The endpoint path to POST to (relative to the base), or "" when unset. */
export const higgsfieldModel = () => (process.env.HIGGSFIELD_IMAGE_MODEL?.trim() || "").replace(/^\/+/, "");

const timed = (signal: AbortSignal | undefined, ms: number) => (signal ? AbortSignal.any([signal, AbortSignal.timeout(ms)]) : AbortSignal.timeout(ms));
const short = async (res: Response) => (await res.text().catch(() => "")).slice(0, 300);
function wait(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new Error("aborted"));
    const t = setTimeout(() => { signal?.removeEventListener("abort", stop); resolve(); }, ms);
    const stop = () => { clearTimeout(t); reject(new Error("aborted")); };
    signal?.addEventListener("abort", stop, { once: true });
  });
}

export interface HiggsfieldResult { urls: string[]; costUsd: number | null }

/**
 * Starts one generation and waits for its result address. The poll URL is built from the returned
 * request id on the configured base (never a response-supplied address), the idempotency key makes a
 * lost-response retry safe, and auth/validation answers fail at once while network/5xx hiccups poll on
 * until the deadline (HIGGSFIELD_TIMEOUT_MS, default 5 min).
 */
export async function higgsfieldRun(f: { key: string; baseUrl: string; model: string; prompt: string; signal?: AbortSignal }): Promise<HiggsfieldResult> {
  const base = f.baseUrl.replace(/\/$/, "");
  const auth = { authorization: `Key ${f.key}` };
  const model = f.model.replace(/^\/+/, "");
  if (!model) throw new Error("Higgsfield model path is not configured");
  const start = await fetch(`${base}/${model}`, {
    method: "POST",
    headers: { ...auth, "content-type": "application/json", "idempotency-key": randomUUID() },
    body: JSON.stringify({ prompt: f.prompt.slice(0, 4000) }),
    signal: timed(f.signal, 60_000),
  });
  if (!start.ok) throw new Error(`Higgsfield answered ${start.status}: ${await short(start)}`);
  const s = (await start.json()) as { request_id?: unknown };
  const id = typeof s.request_id === "string" ? s.request_id : "";
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(id)) throw new Error("Higgsfield returned no usable request id");
  const limitMs = Number(process.env.HIGGSFIELD_TIMEOUT_MS) || 300_000;
  const began = Date.now();
  while (Date.now() - began < limitMs) {
    await wait(3_000, f.signal);
    let res: Response;
    try {
      res = await fetch(`${base}/requests/${id}/status`, { headers: auth, signal: timed(f.signal, 30_000) });
    } catch { continue; } // a network hiccup: ask again at the next tick
    if (res.status === 429 || res.status >= 500) continue; // transient: ask again
    if (!res.ok) throw new Error(`Higgsfield status answered ${res.status}: ${await short(res)}`);
    const j = (await res.json()) as { status?: unknown; error?: unknown; images?: { url?: unknown }[] };
    const status = typeof j.status === "string" ? j.status : "";
    if (status === "completed") {
      const url = j.images?.[0]?.url;
      if (typeof url !== "string" || !url) throw new Error("Higgsfield completed without an image address");
      return { urls: [url], costUsd: null };
    }
    if (status === "failed" || status === "nsfw" || status === "canceled") {
      const why = typeof j.error === "string" ? j.error.slice(0, 200) : status;
      throw new Error(`Higgsfield generation ${status}: ${why}`);
    }
    // queued / in_progress / unknown: keep polling until the deadline.
  }
  throw new Error("Higgsfield generation timed out");
}
