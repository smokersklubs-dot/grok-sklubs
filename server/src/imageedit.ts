import { guardedFetch } from "./net.js"; import { ANSWER_BYTES, firstBytes, firstJson, firstText } from "./textdecode.js";
import { labelAiImage } from "./aimedia.js";
import type { ImageService } from "./images.js";

/**
 * MED03 — editing a picture (generative retouch, inpainting) through the image service the account already has
 * (images.ts / mediakeys.ts imageServiceFor). Documented interfaces only:
 *  - OpenAI `POST /v1/images/edits`, JSON body: `images` (1 to 16 objects `{ image_url }`: an HTTPS address or a base64
 *    data URL, 20 MB each), optional `mask` (`{ image_url }`, the transparent area is what changes), `prompt`, `model`, `n`;
 *    the answer's `data[].b64_json` (GPT image models never answer a URL).
 *    https://developers.openai.com/api/reference/resources/images (read 29/11/2026). `gpt-image-1` was shut down on
 *    23/10/2026 per that page: when the configured model is that one, `model` is left out so the documented default runs.
 *  - xAI `POST /v1/images/edits`, JSON (not multipart): `model` (grok-imagine-image-2.0), `prompt`, `image` `{ url, type:
 *    "image_url" }` (public URL or base64 data URI) OR `images` (several, referred to as <IMAGE_0>, <IMAGE_1>… in the
 *    prompt; mutually exclusive with `image`), `response_format` "b64_json"; answer `data[].b64_json` / `data[].url`.
 *    xAI documents NO mask field: a mask is refused cleanly before anything is sent (nothing billed).
 *    https://docs.x.ai/developers/model-capabilities/images/editing
 *    https://docs.x.ai/developers/rest-api-reference/inference/images (read 29/11/2026)
 *  - Any other address (a gateway the operator or the account typed): no edit, unless IMAGE_EDIT_API=openai|xai says
 *    which of the two it speaks. The docs give no maximum for xAI's `images`: Sklubot caps it at XAI_EDIT_REFS_MAX.
 */
export class EditRefused extends Error {}
export const OPENAI_EDIT_IMAGES_MAX = 16;
export const XAI_EDIT_REFS_MAX = 4;
export type EditApi = "openai" | "xai";
export interface Picture { mime: string; data: Buffer }
export interface EditRequest { prompt: string; image: Picture; mask?: Picture; references?: Picture[] }

export function editApiOf(svc: Pick<ImageService, "baseUrl">): EditApi | null {
  let host = "";
  try { host = new URL(svc.baseUrl).hostname.toLowerCase(); } catch { return null; }
  if (host === "api.x.ai" || host === "us.api.x.ai") return "xai";
  if (host === "api.openai.com") return "openai";
  const forced = (process.env.IMAGE_EDIT_API ?? "").trim().toLowerCase();
  return forced === "openai" || forced === "xai" ? forced : null;
}

const dataUrl = (p: Picture) => `data:${p.mime};base64,${p.data.toString("base64")}`;
const sniff = (b: Buffer) => (b[0] === 0xff && b[1] === 0xd8 ? "image/jpeg" : b.subarray(0, 4).toString("latin1") === "RIFF" ? "image/webp" : "image/png");

/** The edit's body for that API (exported for the cost card and the tests). Throws EditRefused for what the API lacks. */
export function editBody(api: EditApi, svc: Pick<ImageService, "model">, r: EditRequest): Record<string, unknown> {
  const refs = r.references ?? [];
  if (api === "xai") {
    if (r.mask) throw new EditRefused("xAI's image edit has no mask: describe the area to change in the prompt instead (for example « only the sky »), or use an OpenAI image key.");
    if (refs.length > XAI_EDIT_REFS_MAX) throw new EditRefused(`At most ${XAI_EDIT_REFS_MAX} reference pictures with xAI.`);
    const model = /^grok-imagine-image/.test(svc.model) ? svc.model : process.env.IMAGE_EDIT_MODEL || "grok-imagine-image-2.0";
    const one = (p: Picture) => ({ url: dataUrl(p), type: "image_url" });
    return { model, prompt: r.prompt, ...(refs.length ? { images: [r.image, ...refs].map(one) } : { image: one(r.image) }), response_format: "b64_json" };
  }
  if (1 + refs.length > OPENAI_EDIT_IMAGES_MAX) throw new EditRefused(`At most ${OPENAI_EDIT_IMAGES_MAX - 1} reference pictures with OpenAI.`);
  const model = process.env.IMAGE_EDIT_MODEL || (svc.model && svc.model !== "gpt-image-1" ? svc.model : "");
  return { ...(model ? { model } : {}), prompt: r.prompt, images: [r.image, ...refs].map((p) => ({ image_url: dataUrl(p) })), ...(r.mask ? { mask: { image_url: dataUrl(r.mask) } } : {}), n: 1 };
}

export async function editImage(r: EditRequest, svc: ImageService, signal?: AbortSignal): Promise<{ bytes: Buffer; mime: string; api: EditApi }> {
  const api = editApiOf(svc);
  if (!api) throw new EditRefused("The picture service set up here cannot edit pictures.");
  const body = editBody(api, svc, r);
  const res = await (svc.ownKey ? guardedFetch : fetch)(`${svc.baseUrl.replace(/\/$/, "")}/images/edits`, {
    method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${svc.apiKey}` }, body: JSON.stringify(body),
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(180_000)]) : AbortSignal.timeout(180_000),
  });
  if (!res.ok) throw new Error(`the image service answered ${res.status}: ${(await firstText(res).catch(() => "")).slice(0, 300)}`);
  const first = ((await firstJson(res, ANSWER_BYTES)) as { data?: { b64_json?: string | null; url?: string | null }[] }).data?.[0];
  let bytes: Buffer | null = null;
  if (first?.b64_json) bytes = Buffer.from(first.b64_json, "base64");
  else if (first?.url) {
    const got = await guardedFetch(first.url, { signal: AbortSignal.timeout(60_000) }); // an address from the answer: never the local network
    if (!got.ok) throw new Error(`could not download the edited image (${got.status})`);
    bytes = await firstBytes(got, ANSWER_BYTES + 1);
  }
  if (bytes && bytes.length > ANSWER_BYTES) throw new Error("the edited image is too large to keep");
  if (!bytes?.length) throw new Error("the image service returned no image");
  const mime = sniff(bytes);
  return { bytes: await labelAiImage(bytes, mime), mime, api }; // « généré par IA » (aimedia.ts)
}
