import { execFile } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { guardedFetch } from "./net.js"; import { firstBytes } from "./textdecode.js";
import { labelAiVideo } from "./aivideo.js";
import { KIE_BASE, KieSkip, kieDownload, kieKey, kieRun } from "./kie.js";

/**
 * Short video generation through a video API, chosen with environment variables (keys come from the
 * environment only). Every provider here was checked against its vendor's own documentation:
 *
 * - xAI — POST {base}/videos/generations returns a request_id; GET {base}/videos/{request_id} reports
 *   status "pending" | "done" | "failed", progress 0-100, video.url (temporary) and usage.cost_in_usd_ticks
 *   (1 USD = 10,000,000,000 ticks). Body: model, prompt, duration (1-15 s), aspect_ratio, resolution, image.url
 *   (a public URL or a base64 data URL).
 *   https://docs.x.ai/developers/model-capabilities/video/generation
 *   https://docs.x.ai/developers/rest-api-reference/inference/videos
 *   https://docs.x.ai/developers/model-capabilities/video/image-to-video
 * - Google Gemini API (Gemini Omni Flash) — POST {base}/v1beta/interactions with the x-goog-api-key header and
 *   { model, input, response_format: { type: "video", aspect_ratio "16:9"|"9:16", duration "3s".."15s", delivery: "uri" } };
 *   the video comes back in steps[type=model_output].content[type=video] as base64 `data` or a `uri`; with a uri,
 *   GET {base}/v1beta/files/{id} until state is ACTIVE (or FAILED), then download the uri. Reference images are
 *   { type: "image", data, mime_type } parts of `input`. The documented responses carry no price.
 *   https://aistudio.google.com/docs/omni (and https://aistudio.google.com/docs/video)
 *
 * OpenAI's Videos API (Sora) is not offered: its guide says it was shut down on 24 September 2026
 * (https://developers.openai.com/api/docs/guides/video-generation). Veo 3.1 preview in the Gemini API was shut down
 * on 22 October 2026 (https://aistudio.google.com/docs/video), hence Gemini Omni Flash.
 *
 * Settings: VIDEO_PROVIDER = xai | gemini | off (default: whichever has a key, xAI first); XAI_API_KEY or
 * VIDEO_XAI_API_KEY, XAI_VIDEO_MODEL (grok-imagine-video-1.5); GEMINI_API_KEY, GEMINI_VIDEO_MODEL
 * (gemini-omni-1.2-flash). DEMO_MODE=1 with VIDEO_PROVIDER=demo makes a test clip locally (needs ffmpeg).
 */
export type VideoProviderId = "xai" | "gemini" | "kie" | "openrouter" | "demo";
export interface VideoService { id: VideoProviderId; label: string; model: string; baseUrl: string; apiKey: string; /** The account's own key (mediakeys.ts): never the operator's, never metered on a hosted plan. */ ownKey?: boolean }

/**
 * The media combiner (docs/COMBINEUR-MEDIAS.md): every video API the server has, cheapest first by default
 * (kie.ai, OpenRouter, xAI, Gemini), or in the order of VIDEO_PROVIDERS (e.g. "openrouter,kie,xai"). kie.ai and
 * OpenRouter run only when their model is set (KIE_VIDEO_MODEL, OPENROUTER_VIDEO_MODEL): a key alone never starts
 * spending on a new service.
 */
const DEFAULT_VIDEO_ORDER: VideoProviderId[] = ["kie", "openrouter", "xai", "gemini"];
function serverVideo(id: VideoProviderId): VideoService | null {
  const e = process.env;
  if (id === "xai") { const key = e.VIDEO_XAI_API_KEY || e.XAI_API_KEY; return key ? { id, label: "xAI", model: e.XAI_VIDEO_MODEL || "grok-imagine-video-1.5", baseUrl: (e.XAI_BASE_URL || "https://api.x.ai/v1").replace(/\/$/, ""), apiKey: key } : null; }
  if (id === "gemini") return e.GEMINI_API_KEY ? { id, label: "Google Gemini", model: e.GEMINI_VIDEO_MODEL || "gemini-omni-1.2-flash", baseUrl: (e.GEMINI_BASE_URL || "https://generativelanguage.googleapis.com").replace(/\/$/, ""), apiKey: e.GEMINI_API_KEY } : null;
  if (id === "kie") return kieKey() && e.KIE_VIDEO_MODEL?.trim() ? { id, label: "kie.ai", model: e.KIE_VIDEO_MODEL.trim(), baseUrl: KIE_BASE(), apiKey: kieKey() } : null;
  if (id === "openrouter") { const key = e.OPENROUTER_MEDIA_API_KEY?.trim() || e.OPENROUTER_API_KEY?.trim(); return key && e.OPENROUTER_VIDEO_MODEL?.trim() ? { id, label: "OpenRouter", model: e.OPENROUTER_VIDEO_MODEL.trim(), baseUrl: (e.OPENROUTER_BASE_URL || "https://openrouter.ai/api/v1").replace(/\/$/, ""), apiKey: key } : null; }
  return null;
}
/** The order the server's video APIs are tried in (VIDEO_PROVIDERS, else cheapest first). Unknown names are ignored. */
export function videoOrder(): VideoProviderId[] {
  const list = (process.env.VIDEO_PROVIDERS ?? "").split(/[\s,;]+/).map((x) => x.trim().toLowerCase()).filter(Boolean);
  const known = list.filter((x): x is VideoProviderId => (DEFAULT_VIDEO_ORDER as string[]).includes(x));
  return known.length ? [...new Set(known)] : DEFAULT_VIDEO_ORDER;
}

export function videoService(): VideoService | null {
  return videoServices()[0] ?? null;
}

export interface VideoRequest {
  prompt: string;
  /** Seconds; each provider's own range applies. */
  duration?: number;
  aspect?: "16:9" | "9:16" | "1:1";
  /** A picture from the bot's library to start from. */
  image?: { mime: string; data: Buffer };
  /** MED08: "480p" | "720p" | "1080p" where the provider documents it (videorefs.ts). */
  resolution?: VideoResolution;
  /** MED09: style / content reference pictures (<IMAGE_n> in the prompt; after the start picture when there is one). */
  references?: { mime: string; data: Buffer }[];
  signal?: AbortSignal;
  /** Called while the job runs: a percentage when the service reports one. */
  onProgress?: (pct: number | null) => void;
}
export interface VideoResult { bytes: Buffer; mime: string; model: string; provider: VideoProviderId; costUsd: number | null }

const MAX_BYTES = 200_000_000;

/** Waits, but gives up at once when the turn is stopped. */
function wait(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new Error("aborted"));
    const timer = setTimeout(() => { signal?.removeEventListener("abort", stop); resolve(); }, ms);
    const stop = () => { clearTimeout(timer); reject(new Error("aborted")); };
    signal?.addEventListener("abort", stop, { once: true });
  });
}
/** Polite polling: every 5 s for the first minute, then every 10 s. */
const pollDelay = (startedAt: number) => Number(process.env.VIDEO_POLL_MS) || (Date.now() - startedAt < 60_000 ? 5000 : 10_000);
const POLL_LIMIT_MS = 20 * 60_000;
const short = async (res: Response) => (await res.text().catch(() => "")).slice(0, 300);

async function download(url: string, signal: AbortSignal | undefined, headers: Record<string, string> = {}): Promise<Buffer> {
  // The address comes from the service's answer: fetched like any outside address, never into the local network.
  const res = await guardedFetch(url, { headers, signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(300_000)]) : AbortSignal.timeout(300_000) });
  if (!res.ok) throw new Error(`could not download the video (${res.status})`);
  const size = Number(res.headers.get("content-length") ?? 0);
  if (size > MAX_BYTES) throw new Error("the video is too large to keep");
  const bytes = await firstBytes(res, MAX_BYTES + 1);
  if (bytes.length > MAX_BYTES) throw new Error("the video is too large to keep");
  return bytes;
}

async function viaXai(svc: VideoService, r: VideoRequest): Promise<VideoResult> {
  const auth = { authorization: `Bearer ${svc.apiKey}` };
  const body: Record<string, unknown> = { model: svc.model, prompt: r.prompt };
  if (r.duration) body.duration = Math.min(15, Math.max(1, Math.round(r.duration)));
  if (r.aspect) body.aspect_ratio = r.aspect;
  if (r.image) body.image = { url: `data:${r.image.mime};base64,${r.image.data.toString("base64")}` };
  Object.assign(body, xaiVideoExtras(svc.model, r)); // MED08 resolution, MED09 reference_images (videorefs.ts)
  const start = await fetch(`${svc.baseUrl}/videos/generations`, { method: "POST", headers: { ...auth, "content-type": "application/json" }, body: JSON.stringify(body), signal: r.signal ? AbortSignal.any([r.signal, AbortSignal.timeout(60_000)]) : AbortSignal.timeout(60_000) });
  if (!start.ok) throw new Error(`xAI answered ${start.status}: ${await short(start)}`);
  const id = ((await start.json()) as { request_id?: string }).request_id;
  if (!id) throw new Error("xAI did not return a request id");
  const began = Date.now();
  r.onProgress?.(0);
  while (Date.now() - began < POLL_LIMIT_MS) {
    await wait(pollDelay(began), r.signal);
    const res = await fetch(`${svc.baseUrl}/videos/${encodeURIComponent(id)}`, { headers: auth, signal: r.signal ? AbortSignal.any([r.signal, AbortSignal.timeout(30_000)]) : AbortSignal.timeout(30_000) });
    if (res.status >= 500 || res.status === 429) continue; // a hiccup: ask again at the next tick
    if (!res.ok) throw new Error(`xAI answered ${res.status}: ${await short(res)}`);
    const j = (await res.json()) as { status?: string; progress?: number | null; video?: { url?: string }; error?: { message?: string }; model?: string; usage?: { cost_in_usd_ticks?: number } };
    if (j.status === "failed") throw new Error(`xAI could not make the video: ${j.error?.message ?? "no detail"}`);
    if (j.status === "done") {
      if (!j.video?.url) throw new Error("xAI finished but sent no video address");
      r.onProgress?.(100);
      const ticks = j.usage?.cost_in_usd_ticks;
      return { bytes: await download(j.video.url, r.signal), mime: "video/mp4", model: j.model ?? svc.model, provider: "xai", costUsd: typeof ticks === "number" ? ticks / 10_000_000_000 : null };
    }
    r.onProgress?.(typeof j.progress === "number" ? j.progress : null);
  }
  throw new Error("the video took too long; xAI may still finish it, but I stopped waiting");
}

async function viaGemini(svc: VideoService, r: VideoRequest): Promise<VideoResult> {
  const key = { "x-goog-api-key": svc.apiKey };
  const format: Record<string, unknown> = { type: "video", delivery: "uri" };
  if (r.aspect === "16:9" || r.aspect === "9:16") format.aspect_ratio = r.aspect;
  if (r.duration) format.duration = `${Math.min(15, Math.max(3, Math.round(r.duration)))}s`;
  const pictures = [...(r.image ? [r.image] : []), ...(r.references ?? [])]; // MED09: references are image parts too (docs above)
  const input = pictures.length ? [...pictures.map((p) => ({ type: "image", data: p.data.toString("base64"), mime_type: p.mime })), { type: "text", text: r.prompt }] : r.prompt;
  r.onProgress?.(null);
  // The documented call answers once the video is made, so it may take minutes.
  const res = await fetch(`${svc.baseUrl}/v1beta/interactions`, { method: "POST", headers: { ...key, "content-type": "application/json" }, body: JSON.stringify({ model: svc.model, input, response_format: format }), signal: r.signal ? AbortSignal.any([r.signal, AbortSignal.timeout(POLL_LIMIT_MS)]) : AbortSignal.timeout(POLL_LIMIT_MS) });
  if (!res.ok) throw new Error(`Gemini answered ${res.status}: ${await short(res)}`);
  const j = (await res.json()) as { status?: string; model?: string; steps?: { type?: string; content?: { type?: string; mime_type?: string; data?: string; uri?: string }[] }[] };
  const video = (j.steps ?? []).filter((s) => s.type === "model_output").flatMap((s) => s.content ?? []).find((c) => c.type === "video");
  if (!video) throw new Error(`Gemini returned no video (status ${j.status ?? "unknown"})`);
  const mime = video.mime_type || "video/mp4";
  if (video.data) return { bytes: Buffer.from(video.data, "base64"), mime, model: j.model ?? svc.model, provider: "gemini", costUsd: null };
  if (!video.uri) throw new Error("Gemini returned an empty video");
  const fileId = /files\/([A-Za-z0-9_-]+)/.exec(video.uri)?.[1];
  if (fileId) {
    const began = Date.now();
    for (;;) {
      const f = await fetch(`${svc.baseUrl}/v1beta/files/${fileId}`, { headers: key, signal: r.signal ? AbortSignal.any([r.signal, AbortSignal.timeout(30_000)]) : AbortSignal.timeout(30_000) });
      const state = f.ok ? ((await f.json()) as { state?: string }).state : undefined;
      if (state === "ACTIVE") break;
      if (state === "FAILED") throw new Error("Gemini could not finish the video");
      if (Date.now() - began > POLL_LIMIT_MS) throw new Error("the video took too long to be ready");
      await wait(pollDelay(began), r.signal);
    }
  }
  // The key goes only to the API's own address, never to wherever a link points.
  const sameHost = new URL(video.uri, svc.baseUrl).host === new URL(svc.baseUrl).host;
  return { bytes: await download(new URL(video.uri, svc.baseUrl).toString(), r.signal, sameHost ? key : {}), mime, model: j.model ?? svc.model, provider: "gemini", costUsd: null };
}

/** kie.ai (kie.ts): text-to-video only here; a start or reference picture goes to the next service. */
async function viaKie(svc: VideoService, r: VideoRequest): Promise<VideoResult> {
  if (r.image || r.references?.length) throw new KieSkip("kie.ai takes pictures only by web address here, so this video goes to the next service");
  const input: Record<string, unknown> = { prompt: r.prompt, generate_audio: true };
  if (r.aspect) input.aspect_ratio = r.aspect;
  if (r.resolution) input.resolution = r.resolution;
  if (r.duration) input.duration = Math.min(15, Math.max(1, Math.round(r.duration)));
  const got = await kieRun({ key: svc.apiKey, model: svc.model, input, signal: r.signal, onProgress: r.onProgress });
  return { bytes: await kieDownload(got.urls[0], MAX_BYTES, r.signal), mime: "video/mp4", model: svc.model, provider: "kie", costUsd: got.costUsd };
}

/**
 * OpenRouter's video API — https://openrouter.ai/docs/guides/overview/multimodal/video-generation.md :
 * POST {base}/videos { model, prompt, duration, resolution, aspect_ratio, frame_images, input_references } → 202
 * { id, polling_url, status }; GET {base}/videos/{id} → status pending | in_progress | completed | failed, `error`,
 * `usage.cost` (USD); GET {base}/videos/{id}/content?index=0 with the same Bearer key downloads the clip.
 */
async function viaOpenRouter(svc: VideoService, r: VideoRequest): Promise<VideoResult> {
  const auth = { authorization: `Bearer ${svc.apiKey}` };
  const body: Record<string, unknown> = { model: svc.model, prompt: r.prompt };
  if (r.duration) body.duration = Math.min(15, Math.max(1, Math.round(r.duration)));
  if (r.aspect) body.aspect_ratio = r.aspect;
  if (r.resolution) body.resolution = r.resolution;
  const dataUrl = (p: { mime: string; data: Buffer }) => ({ type: "image_url", image_url: { url: `data:${p.mime};base64,${p.data.toString("base64")}` } });
  if (r.image) body.frame_images = [{ ...dataUrl(r.image), frame_type: "first_frame" }];
  else if (r.references?.length) body.input_references = r.references.map(dataUrl);
  const start = await fetch(`${svc.baseUrl}/videos`, { method: "POST", headers: { ...auth, "content-type": "application/json" }, body: JSON.stringify(body), signal: r.signal ? AbortSignal.any([r.signal, AbortSignal.timeout(60_000)]) : AbortSignal.timeout(60_000) });
  if (!start.ok) throw new Error(`OpenRouter answered ${start.status}: ${await short(start)}`);
  const id = ((await start.json()) as { id?: string }).id;
  if (!id) throw new Error("OpenRouter did not return a job id");
  const began = Date.now();
  r.onProgress?.(0);
  while (Date.now() - began < POLL_LIMIT_MS) {
    await wait(pollDelay(began), r.signal);
    const res = await fetch(`${svc.baseUrl}/videos/${encodeURIComponent(id)}`, { headers: auth, signal: r.signal ? AbortSignal.any([r.signal, AbortSignal.timeout(30_000)]) : AbortSignal.timeout(30_000) });
    if (res.status >= 500 || res.status === 429) continue;
    if (!res.ok) throw new Error(`OpenRouter answered ${res.status}: ${await short(res)}`);
    const j = (await res.json()) as { status?: string; error?: unknown; usage?: { cost?: number } };
    if (j.status === "failed" || j.status === "cancelled" || j.status === "expired") throw new Error(`OpenRouter could not make the video: ${typeof j.error === "string" ? j.error : (j.error as { message?: string })?.message ?? j.status}`);
    if (j.status === "completed") {
      r.onProgress?.(100);
      // The key goes only to OpenRouter's own address (the documented content route).
      const bytes = await download(`${svc.baseUrl}/videos/${encodeURIComponent(id)}/content?index=0`, r.signal, auth);
      return { bytes, mime: "video/mp4", model: svc.model, provider: "openrouter", costUsd: typeof j.usage?.cost === "number" ? j.usage.cost : null };
    }
    r.onProgress?.(null);
  }
  throw new Error("the video took too long; OpenRouter may still finish it, but I stopped waiting");
}

/** Demo mode only: a few seconds of a test pattern made locally with ffmpeg. Costs nothing. */
async function viaDemo(r: VideoRequest): Promise<VideoResult> {
  const dir = mkdtempSync(path.join(tmpdir(), "sklubot-video-"));
  try {
    for (const pct of [10, 35, 60, 85]) { r.onProgress?.(pct); await wait(400, r.signal); }
    const [w, h] = r.aspect === "9:16" ? [360, 640] : r.aspect === "1:1" ? [480, 480] : [640, 360];
    const seconds = Math.min(6, Math.max(2, Math.round(r.duration ?? 4)));
    const out = path.join(dir, "demo.mp4");
    await new Promise<void>((resolve, reject) => execFile("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", `testsrc2=size=${w}x${h}:rate=24:duration=${seconds}`, "-pix_fmt", "yuv420p", "-movflags", "+faststart", "-y", out], { timeout: 60_000 }, (err) => (err ? reject(new Error("the demo video needs ffmpeg on the server")) : resolve())));
    r.onProgress?.(100);
    return { bytes: readFileSync(out), mime: "video/mp4", model: "demo-video", provider: "demo", costUsd: null };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

/**
 * Wave 7 (spec 08 A3) and the media combiner: every configured video API, in the order the provider chain tries them.
 * VIDEO_PROVIDER still picks a single one (xai | gemini | kie | openrouter | demo | off). Prices: kie.ai, OpenRouter
 * and xAI report the real cost after the call; before it, a ceiling is reserved (mediacost.ts) unless VIDEO_PRICE_USD.
 */
export function videoServices(): VideoService[] {
  const e = process.env;
  const want = (e.VIDEO_PROVIDER ?? "").trim().toLowerCase();
  if (want === "off" || want === "none") return [];
  if (want === "demo") return e.DEMO_MODE === "1" ? [{ id: "demo", label: "Demo", model: "demo-video", baseUrl: "", apiKey: "" }] : [];
  if ((DEFAULT_VIDEO_ORDER as string[]).includes(want)) { const one = serverVideo(want as VideoProviderId); return one ? [one] : []; }
  return videoOrder().map(serverVideo).filter((v): v is VideoService => !!v);
}
export const videoPriceEstimate = (): number | null => { const v = Number(process.env.VIDEO_PRICE_USD); return Number.isFinite(v) && v > 0 ? v : null; };

export async function generateVideo(r: VideoRequest, via?: VideoService): Promise<VideoResult> {
  const svc = via ?? videoService();
  if (!svc) throw new Error("no video service is configured on this server");
  const v = svc.id === "xai" ? await viaXai(svc, r) : svc.id === "gemini" ? await viaGemini(svc, r) : svc.id === "kie" ? await viaKie(svc, r) : svc.id === "openrouter" ? await viaOpenRouter(svc, r) : await viaDemo(r);
  // L30: the IPTC "generated by AI" marker in the MP4's metadata (aivideo.ts); other formats come back unchanged.
  return { ...v, bytes: labelAiVideo(v.bytes, v.mime) };
}

// MED08 / MED09 (kept at the end so the hunks stay apart from other changes to the imports above).
import { xaiVideoExtras, type VideoResolution } from "./videorefs.js"; export { videoRefsMax } from "./videorefs.js";
