import { guardedFetch } from "./net.js"; import { firstBytes } from "./textdecode.js";

/**
 * kie.ai — one asynchronous "market" API for many image and video models (the media combiner's cheapest first choice,
 * docs/COMBINEUR-MEDIAS.md). Only what kie.ai's own documentation shows:
 *
 *  - POST {base}/api/v1/jobs/createTask, `Authorization: Bearer <key>`, JSON `{ model, input: {...}, callBackUrl? }`;
 *    answers `{ code: 200, msg, data: { taskId } }`.
 *    https://docs.kie.ai/market/bytedance/seedance-1.5-pro (input: prompt, input_urls, aspect_ratio, resolution,
 *    duration, generate_audio) and https://docs.kie.ai/market/seedream/seedream (input: prompt, image_size…)
 *  - GET {base}/api/v1/jobs/recordInfo?taskId=… ; `data.state` waiting | queuing | generating | success | fail,
 *    `data.resultJson` a JSON STRING `{"resultUrls":[…]}`, `data.failMsg`, `data.progress`, `data.creditsConsumed`.
 *    Generated files are kept 14 days only, so Sklubot downloads them at once into the bot's library.
 *    https://docs.kie.ai/market/common/get-task-detail
 *  - Price: 1 credit ≈ 0.005 $ (https://kie.ai/pricing); KIE_USD_PER_CREDIT overrides it.
 *
 * Each model takes its own `input` fields: Sklubot sends only the common ones (prompt, and for videos aspect_ratio,
 * resolution, duration, generate_audio); a model that refuses them fails cleanly and the combiner moves on.
 * Pictures given to a model must be web addresses (input_urls): Sklubot does not publish the user's pictures, so a
 * request with a start picture skips kie.ai (KieSkip) and goes to the next service.
 */
export const KIE_BASE = () => (process.env.KIE_BASE_URL || "https://api.kie.ai").replace(/\/$/, "");
export const kieKey = () => process.env.KIE_API_KEY?.trim() || "";
export const kieUsdPerCredit = () => { const v = Number(process.env.KIE_USD_PER_CREDIT); return Number.isFinite(v) && v > 0 ? v : 0.005; };

/** A request kie.ai cannot take here (a start picture): nothing was sent, so nothing can have been charged. */
export class KieSkip extends Error { constructor(m: string) { super(m); this.name = "KieSkip"; } }

export interface KieResult { urls: string[]; costUsd: number | null }

const pollMs = (startedAt: number) => Number(process.env.KIE_POLL_MS) || (Date.now() - startedAt < 60_000 ? 4000 : 10_000);
const LIMIT_MS = 20 * 60_000;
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

/** Starts a task and waits for its result addresses. Throws with kie.ai's own reason on a failure. */
export async function kieRun(f: { key: string; model: string; input: Record<string, unknown>; signal?: AbortSignal; onProgress?: (pct: number | null) => void }): Promise<KieResult> {
  const base = KIE_BASE();
  const auth = { authorization: `Bearer ${f.key}` };
  const start = await fetch(`${base}/api/v1/jobs/createTask`, { method: "POST", headers: { ...auth, "content-type": "application/json" }, body: JSON.stringify({ model: f.model, input: f.input }), signal: timed(f.signal, 60_000) });
  if (!start.ok) throw new Error(`kie.ai answered ${start.status}: ${await short(start)}`);
  const s = (await start.json()) as { code?: number; msg?: string; data?: { taskId?: string } };
  if (s.code !== 200 || !s.data?.taskId) throw new Error(`kie.ai refused the task: ${s.msg ?? `code ${s.code}`}`);
  const id = s.data.taskId;
  const began = Date.now();
  f.onProgress?.(0);
  while (Date.now() - began < LIMIT_MS) {
    await wait(pollMs(began), f.signal);
    const res = await fetch(`${base}/api/v1/jobs/recordInfo?taskId=${encodeURIComponent(id)}`, { headers: auth, signal: timed(f.signal, 30_000) });
    if (res.status >= 500 || res.status === 429) continue; // a hiccup: ask again at the next tick
    if (!res.ok) throw new Error(`kie.ai answered ${res.status}: ${await short(res)}`);
    const j = (await res.json()) as { code?: number; msg?: string; data?: { state?: string; resultJson?: string; failMsg?: string; progress?: number; creditsConsumed?: number } };
    const d = j.data ?? {};
    if (d.state === "fail") throw new Error(`kie.ai could not make it: ${d.failMsg || j.msg || "no detail"}`);
    if (d.state === "success") {
      let urls: string[] = [];
      try { const r = JSON.parse(d.resultJson ?? "{}") as { resultUrls?: unknown }; urls = Array.isArray(r.resultUrls) ? r.resultUrls.filter((u): u is string => typeof u === "string") : []; } catch { /* checked below */ }
      if (!urls.length) throw new Error("kie.ai finished but sent no file address");
      f.onProgress?.(100);
      const credits = d.creditsConsumed;
      return { urls, costUsd: typeof credits === "number" && credits >= 0 ? Math.round(credits * kieUsdPerCredit() * 1e6) / 1e6 : null };
    }
    f.onProgress?.(typeof d.progress === "number" ? d.progress : null);
  }
  throw new Error("the task took too long; kie.ai may still finish it, but I stopped waiting");
}

/** Downloads a result file (an outside address from kie.ai's answer: never into the local network). */
export async function kieDownload(url: string, maxBytes: number, signal?: AbortSignal): Promise<Buffer> {
  const res = await guardedFetch(url, { signal: timed(signal, 300_000) });
  if (!res.ok) throw new Error(`could not download the file from kie.ai (${res.status})`);
  if (Number(res.headers.get("content-length") ?? 0) > maxBytes) throw new Error("the file is too large to keep");
  const bytes = await firstBytes(res, maxBytes + 1);
  if (bytes.length > maxBytes) throw new Error("the file is too large to keep");
  return bytes;
}
