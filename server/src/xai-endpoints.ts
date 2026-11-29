/** xAI's US endpoint serves text inference, not image/video APIs.
 * https://docs.x.ai/developers/advanced-api-usage/regions (checked 2026-11-29).
 * Keep an explicitly configured gateway. Never silently move a US-only configuration to global processing.
 */
export function xaiMediaBaseUrl(kind: "image" | "video"): string {
  const explicit = kind === "image" ? process.env.IMAGE_BASE_URL : process.env.VIDEO_BASE_URL;
  return (explicit || process.env.XAI_BASE_URL || "https://api.x.ai/v1").replace(/\/+$/, "");
}

export function assertXaiMediaEndpoint(baseUrl: string, kind: "image" | "video"): void {
  const host = new URL(baseUrl).hostname.toLowerCase();
  if (host !== "us.api.x.ai") return;
  const variable = kind === "image" ? "IMAGE_BASE_URL" : "VIDEO_BASE_URL";
  throw new Error(`The xAI US endpoint does not support ${kind} generation. Configure ${variable}=https://api.x.ai/v1 only if global media processing is acceptable; XAI_BASE_URL may remain on the US endpoint for chat.`);
}
