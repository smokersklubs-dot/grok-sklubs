/**
 * MED08 / MED09 — the xAI video options that VideoRequest did not carry (our own code, documented fields only):
 *  - `resolution`: "480p" | "720p" | "1080p" (POST /v1/videos/generations,
 *    https://docs.x.ai/developers/rest-api-reference/inference/videos, read 29/11/2026);
 *  - `reference_images`: an array of `{ url }` (public URL or base64 data URL, JPEG / PNG / WebP), referred to in the
 *    prompt as <IMAGE_0>, <IMAGE_1>… — after the start picture when `image` is set too. At most 14 on
 *    grok-imagine-video-1.5 and 7 on grok-imagine-video; with references the resolution goes up to 720p.
 *    https://docs.x.ai/developers/model-capabilities/video/reference-to-video (read 29/11/2026).
 * The checks run before anything is sent (nothing billed). xAI publishes one price per second (no breakdown by
 * resolution: https://docs.x.ai/developers/models), so the estimate is the same; the real cost comes back in
 * usage.cost_in_usd_ticks. Gemini Omni Flash documents no resolution field: it is not sent there.
 */
export const VIDEO_RESOLUTIONS = ["480p", "720p", "1080p"] as const;
export type VideoResolution = (typeof VIDEO_RESOLUTIONS)[number];
export const isVideoResolution = (v: unknown): v is VideoResolution => (VIDEO_RESOLUTIONS as readonly string[]).includes(String(v));
export const videoRefsMax = (model: string) => (/^grok-imagine-video-1\.5/.test(model) ? 14 : 7);

export function xaiVideoExtras(model: string, r: { resolution?: VideoResolution; references?: { mime: string; data: Buffer }[] }): Record<string, unknown> {
  const refs = r.references ?? [];
  const out: Record<string, unknown> = {};
  if (refs.length > videoRefsMax(model)) throw new Error(`${model} takes at most ${videoRefsMax(model)} reference pictures.`);
  if (refs.length && r.resolution === "1080p") throw new Error("With reference pictures, xAI makes videos up to 720p: choose 480p or 720p.");
  if (r.resolution && isVideoResolution(r.resolution)) out.resolution = r.resolution;
  if (refs.length) out.reference_images = refs.map((p) => ({ url: `data:${p.mime};base64,${p.data.toString("base64")}` }));
  return out;
}
