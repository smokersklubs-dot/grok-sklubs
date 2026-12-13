import { guardedFetch } from "./net.js"; import { KIE_BASE, kieDownload, kieKey, kieRun } from "./kie.js"; import { labelAiImage } from "./aimedia.js";

/**
 * Picture generation through any service that speaks the common "images/generations" request
 * (POST {base}/images/generations with a model and a prompt, answering with base64 data or a link).
 * Configure it with IMAGE_API_KEY / IMAGE_BASE_URL / IMAGE_MODEL, or let it reuse the OpenAI or xAI key.
 */
export interface ImageService {
  baseUrl: string; apiKey: string; model: string; /** The account's own key (mediakeys.ts). */ ownKey?: boolean;
  /** How it is called: "api" (images/generations, the default), "kie" (kie.ts) or "openrouter" (POST {base}/images). */
  kind?: "api" | "kie" | "openrouter";
  /** Shown in the activity log when another service had to take over. */
  label?: string;
}

/** The OpenAI-compatible service of before (IMAGE_API_KEY, else the OpenAI or xAI key): the one that can also edit. */
function apiImageService(): ImageService | null {
  const e = process.env;
  if (e.IMAGE_API_KEY) return { kind: "api", label: "image API", baseUrl: e.IMAGE_BASE_URL ?? "https://api.openai.com/v1", apiKey: e.IMAGE_API_KEY, model: e.IMAGE_MODEL ?? "gpt-image-1" };
  if (e.OPENAI_API_KEY) return { kind: "api", label: "OpenAI", baseUrl: e.OPENAI_BASE_URL ?? "https://api.openai.com/v1", apiKey: e.OPENAI_API_KEY, model: e.IMAGE_MODEL ?? "gpt-image-1" };
  if (e.XAI_API_KEY) return { kind: "api", label: "xAI", baseUrl: e.XAI_BASE_URL ?? "https://api.x.ai/v1", apiKey: e.XAI_API_KEY, model: e.IMAGE_MODEL ?? "grok-2-image" };
  return null;
}
const DEFAULT_IMAGE_ORDER = ["kie", "openrouter", "api"] as const;
type ImageKind = (typeof DEFAULT_IMAGE_ORDER)[number];
function serverImage(kind: ImageKind): ImageService | null {
  const e = process.env;
  if (kind === "kie") return kieKey() && e.KIE_IMAGE_MODEL?.trim() ? { kind, label: "kie.ai", baseUrl: KIE_BASE(), apiKey: kieKey(), model: e.KIE_IMAGE_MODEL.trim() } : null;
  if (kind === "openrouter") { const key = e.OPENROUTER_MEDIA_API_KEY?.trim() || e.OPENROUTER_API_KEY?.trim(); return key && e.OPENROUTER_IMAGE_MODEL?.trim() ? { kind, label: "OpenRouter", baseUrl: (e.OPENROUTER_BASE_URL || "https://openrouter.ai/api/v1").replace(/\/$/, ""), apiKey: key, model: e.OPENROUTER_IMAGE_MODEL.trim() } : null; }
  return apiImageService();
}
/**
 * The media combiner (docs/COMBINEUR-MEDIAS.md): every picture service of the server, cheapest first by default
 * (kie.ai, OpenRouter, then the OpenAI-compatible one), or in the order of IMAGE_PROVIDERS (e.g. "openrouter,api").
 * kie.ai and OpenRouter run only when their model is set (KIE_IMAGE_MODEL, OPENROUTER_IMAGE_MODEL).
 */
export function imageServices(): ImageService[] {
  const list = (process.env.IMAGE_PROVIDERS ?? "").split(/[\s,;]+/).map((x) => x.trim().toLowerCase()).filter(Boolean);
  const known = list.filter((x): x is ImageKind => (DEFAULT_IMAGE_ORDER as readonly string[]).includes(x));
  return [...new Set(known.length ? known : DEFAULT_IMAGE_ORDER)].map(serverImage).filter((s): s is ImageService => !!s);
}
/** The first picture service (whether pictures can be made at all). */
export function imageService(): ImageService | null {
  return imageServices()[0] ?? null;
}
/** The server's service that can EDIT pictures (only the OpenAI-compatible one: imageedit.ts). */
export function imageEditService(): ImageService | null {
  return apiImageService();
}

export interface GeneratedImage { bytes: Buffer; mime: string; /** The real cost when the service reports it (USD). */ costUsd: number | null }

const timed = (signal: AbortSignal | undefined, ms: number) => (signal ? AbortSignal.any([signal, AbortSignal.timeout(ms)]) : AbortSignal.timeout(ms));
const MAX_IMAGE_BYTES = 50_000_000;

export async function generateImage(prompt: string, signal?: AbortSignal, via?: ImageService | null): Promise<GeneratedImage> {
  const svc = via ?? imageService();
  if (!svc) throw new Error("no image service is configured on this server");
  if (svc.kind === "kie") {
    const got = await kieRun({ key: svc.apiKey, model: svc.model, input: { prompt }, signal });
    const bytes = await kieDownload(got.urls[0], MAX_IMAGE_BYTES, signal);
    return { bytes: await labelAiImage(bytes, sniff(bytes)), mime: sniff(bytes), costUsd: got.costUsd };
  }
  // OpenRouter: POST {base}/images { model, prompt } → { data: [{ b64_json | url }], usage: { cost } }
  // (https://openrouter.ai/docs/guides/overview/multimodal/image-generation.md). Others: POST {base}/images/generations.
  const path = svc.kind === "openrouter" ? "/images" : "/images/generations";
  const body = svc.kind === "openrouter" ? { model: svc.model, prompt } : { model: svc.model, prompt, n: 1 };
  // An address the account typed itself (its own key, mediakeys.ts) is fetched like any outside address: never the local network.
  const res = await (svc.ownKey ? guardedFetch : fetch)(`${svc.baseUrl.replace(/\/$/, "")}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${svc.apiKey}` },
    body: JSON.stringify(body),
    signal: timed(signal, 180_000),
  });
  if (!res.ok) throw new Error(`the image service answered ${res.status}: ${(await res.text().catch(() => "")).slice(0, 300)}`);
  const j = (await res.json()) as { data?: { b64_json?: string; url?: string }[]; usage?: { cost?: number } };
  const costUsd = typeof j.usage?.cost === "number" ? j.usage.cost : null;
  const first = j.data?.[0];
  if (first?.b64_json) { const mime = sniff(Buffer.from(first.b64_json.slice(0, 16), "base64")); return { bytes: await labelAiImage(Buffer.from(first.b64_json, "base64"), mime), mime, costUsd }; } // L30: "generated by AI" (aimedia.ts)
  if (first?.url) {
    // The link comes from the service's answer: fetched like any outside address, never into the local network.
    const img = await guardedFetch(first.url, { signal: AbortSignal.timeout(60_000) });
    if (!img.ok) throw new Error(`could not download the generated image (${img.status})`);
    const bytes = Buffer.from(await img.arrayBuffer());
    return { bytes: await labelAiImage(bytes, sniff(bytes)), mime: sniff(bytes), costUsd };
  }
  throw new Error("the image service returned no image");
}

function sniff(head: Buffer): string {
  if (head[0] === 0xff && head[1] === 0xd8) return "image/jpeg";
  if (head.subarray(0, 4).toString("latin1") === "RIFF") return "image/webp";
  return "image/png";
}
