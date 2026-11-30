/**
 * Source pills in an answer (sweep reports Hermes / OpenClaw / CopilotKit: « sources visibles ») show each site's small
 * icon. The BROWSER never asks a third-party site for it (that would tell the site when the owner reads the chat): the
 * app asks GET /api/favicon?host=example.com, and the SERVER reads https://<host>/favicon.ico through the guarded fetch
 * (net.ts: private and local addresses refused, every redirect checked again), at most 64 KB within 4 s. Only a real
 * picture goes back — ICO, PNG, GIF, JPEG or WebP, recognised by its first bytes, never SVG (it can carry script) — with
 * `nosniff` and a CSP that allows nothing. No icon (404, too big, not a picture, a timeout): 204, and the pill shows a
 * neutral globe. Kept 1 day (no icon: 6 hours), 500 sites at most. Our own code.
 */
import { guardedFetch } from "./net.js";

export const FAVICON_BYTES = 64 * 1024;
const OK_TTL = 86_400_000, MISS_TTL = 6 * 3_600_000, MAX = 500, LIMIT_MS = 4_000;
export interface Favicon { type: string; bytes: Uint8Array }
const cache = new Map<string, { at: number; icon: Favicon | null }>();

/** A site's name as the pill shows it, or null for anything that is not a plain public host name (no IP, no port). */
export function faviconHost(raw: unknown): string | null {
  const h = String(raw ?? "").trim().toLowerCase().replace(/^www\./, "");
  if (h.length > 253 || !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(h)) return null;
  return h;
}

/** The picture type from the first bytes, or null (an SVG, a page, anything else is refused). */
export function sniffIcon(b: Uint8Array): string | null {
  if (b.length < 4) return null;
  if (b[0] === 0 && b[1] === 0 && (b[2] === 1 || b[2] === 2) && b[3] === 0) return "image/x-icon";
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return "image/gif";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length >= 12 && String.fromCharCode(...b.slice(0, 4)) === "RIFF" && String.fromCharCode(...b.slice(8, 12)) === "WEBP") return "image/webp";
  return null;
}

export async function favicon(host: string, fetchFn: typeof guardedFetch = guardedFetch, at = Date.now()): Promise<Favicon | null> {
  const hit = cache.get(host);
  if (hit && at - hit.at < (hit.icon ? OK_TTL : MISS_TTL)) return hit.icon;
  let icon: Favicon | null = null;
  try {
    const res = await fetchFn(`https://${host}/favicon.ico`, { headers: { accept: "image/*" }, signal: AbortSignal.timeout(LIMIT_MS) });
    if (res.ok && Number(res.headers.get("content-length") ?? 0) <= FAVICON_BYTES) {
      const reader = res.body?.getReader();
      const parts: Uint8Array[] = [];
      let got = 0, tooBig = false;
      while (reader) {
        const { done, value } = await reader.read();
        if (done) break;
        got += value.length;
        if (got > FAVICON_BYTES) { tooBig = true; void reader.cancel().catch(() => undefined); break; }
        parts.push(value);
      }
      if (!tooBig && got > 0) {
        const bytes = new Uint8Array(got);
        let o = 0; for (const p of parts) { bytes.set(p, o); o += p.length; }
        const type = sniffIcon(bytes);
        if (type) icon = { type, bytes };
      }
    } else void res.body?.cancel().catch(() => undefined);
  } catch { icon = null; }
  cache.set(host, { at, icon });
  while (cache.size > MAX) cache.delete(cache.keys().next().value!);
  return icon;
}

/** Tests only. */
export const clearFaviconCache = () => cache.clear();
