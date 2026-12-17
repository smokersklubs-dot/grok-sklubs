/**
 * Pictures through the user's own Higgsfield APP (the connector of catalog.ts: https://mcp.higgsfield.ai/mcp, signed in with
 * their Higgsfield account), not through an API key. The connector already does the OAuth sign-in and its renewal
 * (connectors.ts); this file only drives two of the app's tools, as its own documentation describes them:
 *
 *  - `generate_image` { params: { model, prompt, aspect_ratio, resolution, use_case } } answers a text that lists the
 *    submitted job ids ("- <uuid> …"). When the account holds an unlimited allowance it submits NOTHING and answers
 *    `unlim_choice` (a question for the user): that is reported, never answered on the user's behalf (it decides which
 *    balance pays).
 *  - `jobs_wait` { jobs: [{ index, job_id }], timeout_seconds ≤ 15 } answers JSON `{ jobs: [{ status, result_url, error }],
 *    all_terminal }`; `completed` carries the picture's address, `failed` / `nsfw` / `ip_detected` end the job.
 *
 * It spends the user's own Higgsfield credits (about half a credit for a 1k picture on nano_banana_3 when it was measured),
 * so it is used only when the operator lists "higgsfield-app" in IMAGE_PROVIDERS and the user's app is signed in.
 */
export const HIGGSFIELD_APP_MODEL = () => process.env.HIGGSFIELD_APP_IMAGE_MODEL?.trim() || "nano_banana_3";

export type AppCall = (tool: string, args: Record<string, unknown>, signal?: AbortSignal) => Promise<{ text: string; isError: boolean }>;
export interface HiggsfieldAppResult { urls: string[]; costUsd: number | null }

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const wait = (ms: number, signal?: AbortSignal) => new Promise<void>((resolve, reject) => {
  if (signal?.aborted) return reject(new Error("aborted"));
  const t = setTimeout(() => { signal?.removeEventListener("abort", stop); resolve(); }, ms);
  const stop = () => { clearTimeout(t); reject(new Error("aborted")); };
  signal?.addEventListener("abort", stop, { once: true });
});
const clip = (s: string, n = 200) => s.replace(/\s+/g, " ").slice(0, n);

/** Starts one picture and waits for its address. Nothing is retried after a submission whose outcome is unknown. */
export async function higgsfieldAppImage(call: AppCall, f: { prompt: string; signal?: AbortSignal; model?: string; waitMs?: number; pollMs?: number }): Promise<HiggsfieldAppResult> {
  const params = { model: f.model ?? HIGGSFIELD_APP_MODEL(), prompt: f.prompt.slice(0, 4000), aspect_ratio: "1:1", resolution: "1k", use_case: "other" };
  const sent = await call("generate_image", { params }, f.signal);
  if (sent.isError) throw new Error(`Higgsfield app refused the picture: ${clip(sent.text)}`);
  if (/unlim_choice/i.test(sent.text)) throw new Error("Higgsfield app asks which balance pays (unlimited allowance or credits): answer it once in the Higgsfield app; nothing was generated or charged");
  const id = sent.text.match(UUID)?.[0];
  if (!id) throw new Error(`Higgsfield app returned no job id: ${clip(sent.text)}`);
  const limit = f.waitMs ?? (Number(process.env.HIGGSFIELD_TIMEOUT_MS) || 300_000);
  const began = Date.now();
  while (Date.now() - began < limit) {
    await wait(f.pollMs ?? 2_000, f.signal);
    let res;
    try { res = await call("jobs_wait", { jobs: [{ index: 0, job_id: id }], timeout_seconds: 15 }, f.signal); }
    catch (err) { if (f.signal?.aborted) throw err; continue; } // a hiccup: ask again until the deadline
    if (res.isError) continue;
    let job: { status?: unknown; result_url?: unknown; error?: unknown } | undefined;
    try { job = (JSON.parse(res.text) as { jobs?: typeof job[] }).jobs?.[0]; } catch { /* not JSON: keep asking */ }
    const status = typeof job?.status === "string" ? job.status : "";
    if (status === "completed") {
      const url = job?.result_url;
      if (typeof url !== "string" || !/^https:\/\//.test(url)) throw new Error("Higgsfield app completed without a picture address");
      return { urls: [url], costUsd: null };
    }
    if (status === "failed" || status === "nsfw" || status === "ip_detected" || status === "canceled") {
      throw new Error(`Higgsfield app generation ${status}: ${typeof job?.error === "string" ? clip(job.error) : status}`);
    }
  }
  throw new Error("Higgsfield app generation timed out");
}

/** The user's signed-in Higgsfield app when it offers the two tools used here. */
export function higgsfieldAppFor(list: { id: string; name: string; url: string; status: string; tools: { name: string }[] }[]): string | null {
  const k = list.find((c) => {
    try { if (new URL(c.url).hostname === "mcp.higgsfield.ai") return c.status === "ready"; } catch { /* not a URL */ }
    return c.name.trim().toLowerCase() === "higgsfield" && c.status === "ready";
  });
  if (!k) return null;
  const names = new Set(k.tools.map((t) => t.name));
  return names.has("generate_image") && names.has("jobs_wait") ? k.id : null;
}
