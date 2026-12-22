import { guardedFetch } from "./net.js"; import { KIE_BASE, kieDownload, kieKey, kieRun } from "./kie.js"; import { HIGGSFIELD_BASE, higgsfieldKey, higgsfieldModel, higgsfieldRun } from "./higgsfield.js"; import { labelAiImage } from "./aimedia.js"; import { ANSWER_BYTES, firstBytes, firstJson, firstText } from "./textdecode.js";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

/**
 * Picture generation through any service that speaks the common "images/generations" request
 * (POST {base}/images/generations with a model and a prompt, answering with base64 data or a link).
 * Configure it with IMAGE_API_KEY / IMAGE_BASE_URL / IMAGE_MODEL, or let it reuse the OpenAI or xAI key.
 */
export interface ImageService {
  baseUrl: string; apiKey: string; model: string; /** The account's own key (mediakeys.ts). */ ownKey?: boolean;
  /** How it is called: "api" (images/generations, the default), "kie" (kie.ts), "openrouter" (POST {base}/images), "codex" (local Codex CLI on the operator's ChatGPT subscription, SKLUBOT_CODEX_IMAGE=1) or "higgsfield" (higgsfield.ts, IMAGE_PROVIDERS=higgsfield + API key id/secret + model path). */
  kind?: "api" | "kie" | "openrouter" | "codex" | "higgsfield" | "higgsfield-app";
  /** "higgsfield-app" only: the user's signed-in Higgsfield app (higgsfield-app.ts), called through connectors.ts. */
  connectorId?: string;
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
const IMAGE_KINDS = [...DEFAULT_IMAGE_ORDER, "codex", "higgsfield"] as const;
/** True when the operator listed "higgsfield-app" in IMAGE_PROVIDERS: each account's own signed-in Higgsfield app may then make pictures (mediakeys.ts). */
export const higgsfieldAppListed = () => (process.env.IMAGE_PROVIDERS ?? "").split(/[\s,;]+/).some((x) => x.trim().toLowerCase() === "higgsfield-app");
type ImageKind = (typeof IMAGE_KINDS)[number];
function serverImage(kind: ImageKind): ImageService | null {
  const e = process.env;
  if (kind === "kie") return kieKey() && e.KIE_IMAGE_MODEL?.trim() ? { kind, label: "kie.ai", baseUrl: KIE_BASE(), apiKey: kieKey(), model: e.KIE_IMAGE_MODEL.trim() } : null;
  if (kind === "openrouter") { const key = e.OPENROUTER_MEDIA_API_KEY?.trim() || e.OPENROUTER_API_KEY?.trim(); return key && e.OPENROUTER_IMAGE_MODEL?.trim() ? { kind, label: "OpenRouter", baseUrl: (e.OPENROUTER_BASE_URL || "https://openrouter.ai/api/v1").replace(/\/$/, ""), apiKey: key, model: e.OPENROUTER_IMAGE_MODEL.trim() } : null; }
  if (kind === "codex") return e.SKLUBOT_CODEX_IMAGE === "1" ? { kind, label: "Codex (abonnement ChatGPT)", baseUrl: "", apiKey: "", model: e.CODEX_IMAGE_MODEL?.trim() || "codex-subscription" } : null;
  if (kind === "higgsfield") { const key = higgsfieldKey(); const model = higgsfieldModel(); return key && model ? { kind, label: "Higgsfield", baseUrl: HIGGSFIELD_BASE(), apiKey: key, model } : null; }
  return apiImageService();
}
/**
 * The media combiner (docs/COMBINEUR-MEDIAS.md): every picture service of the server, cheapest first by default
 * (kie.ai, OpenRouter, then the OpenAI-compatible one), or in the order of IMAGE_PROVIDERS (e.g. "openrouter,api").
 * kie.ai and OpenRouter run only when their model is set (KIE_IMAGE_MODEL, OPENROUTER_IMAGE_MODEL).
 */
export function imageServices(): ImageService[] {
  const list = (process.env.IMAGE_PROVIDERS ?? "").split(/[\s,;]+/).map((x) => x.trim().toLowerCase()).filter(Boolean);
  const known = list.filter((x): x is ImageKind => (IMAGE_KINDS as readonly string[]).includes(x));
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
  if (svc.kind === "codex") {
    const got = await codexGenerate(prompt, signal);
    return { bytes: await labelAiImage(got.bytes, got.mime), mime: got.mime, costUsd: null };
  }
  if (svc.kind === "kie") {
    const got = await kieRun({ key: svc.apiKey, model: svc.model, input: { prompt }, signal });
    const bytes = await kieDownload(got.urls[0], MAX_IMAGE_BYTES, signal);
    return { bytes: await labelAiImage(bytes, sniff(bytes)), mime: sniff(bytes), costUsd: got.costUsd };
  }
  if (svc.kind === "higgsfield-app") {
    if (!svc.connectorId) throw new Error("Higgsfield app is not signed in");
    const { connectors } = await import("./connectors.js"); const { higgsfieldAppImage } = await import("./higgsfield-app.js");
    const id = svc.connectorId;
    const got = await higgsfieldAppImage(async (tool, args, sig) => { const r = await connectors.call(id, tool, args, undefined, sig); return { text: r.text, isError: r.isError }; }, { prompt, signal, model: svc.model });
    const img = await guardedFetch(got.urls[0], { signal: AbortSignal.timeout(60_000) });
    if (!img.ok) throw new Error(`could not download the generated image (${img.status})`);
    const bytes = await firstBytes(img, MAX_IMAGE_BYTES + 1);
    if (!bytes.length || bytes.length > MAX_IMAGE_BYTES) throw new Error("Higgsfield image is empty or too large");
    return { bytes: await labelAiImage(bytes, sniff(bytes)), mime: sniff(bytes), costUsd: got.costUsd };
  }
  if (svc.kind === "higgsfield") {
    const got = await higgsfieldRun({ key: svc.apiKey, baseUrl: svc.baseUrl, model: svc.model, prompt, signal });
    const img = await guardedFetch(got.urls[0], { signal: AbortSignal.timeout(60_000) });
    if (!img.ok) throw new Error(`could not download the generated image (${img.status})`);
    const bytes = await firstBytes(img, MAX_IMAGE_BYTES + 1);
    if (!bytes.length || bytes.length > MAX_IMAGE_BYTES) throw new Error("Higgsfield image is empty or too large");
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
  if (!res.ok) throw new Error(`the image service answered ${res.status}: ${(await firstText(res).catch(() => "")).slice(0, 300)}`);
  const j = (await firstJson(res, ANSWER_BYTES)) as { data?: { b64_json?: string; url?: string }[]; usage?: { cost?: number } };
  const costUsd = typeof j.usage?.cost === "number" ? j.usage.cost : null;
  const first = j.data?.[0];
  if (first?.b64_json) { const mime = sniff(Buffer.from(first.b64_json.slice(0, 16), "base64")); return { bytes: await labelAiImage(Buffer.from(first.b64_json, "base64"), mime), mime, costUsd }; } // L30: "generated by AI" (aimedia.ts)
  if (first?.url) {
    // The link comes from the service's answer: fetched like any outside address, never into the local network.
    const img = await guardedFetch(first.url, { signal: AbortSignal.timeout(60_000) });
    if (!img.ok) throw new Error(`could not download the generated image (${img.status})`);
    const bytes = await firstBytes(img, ANSWER_BYTES + 1);
    if (bytes.length > ANSWER_BYTES) throw new Error("the generated image is too large to keep");
    return { bytes: await labelAiImage(bytes, sniff(bytes)), mime: sniff(bytes), costUsd };
  }
  throw new Error("the image service returned no image");
}

/**
 * Picture generation through the local Codex CLI on the operator's own ChatGPT subscription
 * (self-hosted installs only: the CLI must be installed and logged in on this machine).
 * Runs `codex exec` in a throwaway workspace; the prompt travels on stdin, argv carries no user
 * text. Enabled only with SKLUBOT_CODEX_IMAGE=1 (serverImage). No per-image USD cost (subscription).
 */
async function codexGenerate(prompt: string, signal?: AbortSignal): Promise<{ bytes: Buffer; mime: string }> {
  const dir = await mkdtemp(path.join(tmpdir(), "sklubot-codex-img-"));
  try {
    const instruction = `Generate ONE image with your built-in image generation tool and save the resulting file in the current directory as generated.png. Do not create any other file.\n\nSubject: ${prompt.slice(0, 1500)}`;
    const bin = process.env.CODEX_BIN?.trim() || "codex";
    const timeout = timed(signal, 300_000);
    await new Promise<void>((resolve, reject) => {
      const child = spawn(bin, ["exec", "--skip-git-repo-check", "-s", "workspace-write", "-C", dir, "-"], {
        stdio: ["pipe", "pipe", "pipe"],
        shell: process.platform === "win32",
      });
      let out = "";
      child.stdout.on("data", (d) => { out = (out + String(d)).slice(-4000); });
      child.stderr.on("data", (d) => { out = (out + String(d)).slice(-4000); });
      const kill = () => { try { child.kill("SIGKILL"); } catch { /* already gone */ } };
      timeout.addEventListener("abort", kill, { once: true });
      child.on("error", (e) => reject(new Error(`codex unavailable: ${e.message}`)));
      child.on("close", (code) => {
        timeout.removeEventListener("abort", kill);
        if (code === 0) resolve();
        else reject(new Error(`codex exited ${code}: ${out.slice(-300)}`));
      });
      child.stdin.end(instruction);
    });
    const names = await readdir(dir);
    const pick = names.includes("generated.png") ? "generated.png" : names.filter((n) => /\.(png|jpe?g|webp)$/i.test(n)).sort().at(-1);
    if (!pick) throw new Error("codex produced no image file");
    const bytes = await readFile(path.join(dir, pick));
    if (!bytes.length || bytes.length > MAX_IMAGE_BYTES) throw new Error("codex image is empty or too large");
    return { bytes, mime: sniff(bytes.subarray(0, 16)) };
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

function sniff(head: Buffer): string {
  if (head[0] === 0xff && head[1] === 0xd8) return "image/jpeg";
  if (head.subarray(0, 4).toString("latin1") === "RIFF") return "image/webp";
  return "image/png";
}
