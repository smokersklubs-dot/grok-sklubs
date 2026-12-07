/**
 * F9 — the stock libraries, behind one small adapter each. Everything that depends on a provider's API (addresses,
 * parameters, the shape of the answer, the licence, the hosts of its pictures and files) is HERE and nowhere else, so
 * it can be checked against the official documentation and corrected in one place.
 *
 * Checked against the official documentation on 2026-12-07:
 *   - Pexels videos: https://www.pexels.com/api/documentation/ — `GET https://api.pexels.com/v1/videos/search`
 *     (query, orientation landscape|portrait|square, per_page ≤ 80), one video `GET …/v1/videos/videos/:id`, key in a raw
 *     « Authorization: <key> » header; « show a prominent link to Pexels » and credit the creator; 200 requests/hour.
 *     Licence https://www.pexels.com/license/.
 *   - Pixabay videos: https://pixabay.com/api/docs/ — `GET https://pixabay.com/api/videos/` with `key`, `q` (≤ 100
 *     characters) or `id`, `per_page` 3–200, `safesearch`; « requests must be cached for 24 hours », « show your users
 *     where the images and videos are from », no permanent hotlinking (files are downloaded to the server); 100
 *     requests per 60 s. Licence https://pixabay.com/service/license-summary/.
 * The tests (server/test/studio-stock.test.ts) use a fake server with these shapes.
 *
 * Rules kept for every provider: keys come from the owner (or the administrator) and travel only in the request to
 * the provider, never in a log, an error or an answer to the browser; Pixabay searches are cached 24 hours as its terms require (other providers' are not cached);
 * only the clip the owner picks is downloaded; its author, page, licence and date are recorded.
 */
import { createHash } from "node:crypto";
import { guardedFetch } from "./net.js";

export interface StockHit {
  provider: "pexels" | "pixabay";
  id: string;
  /** A still of the clip on the provider's picture host (shown through the server, studiostockroutes.ts). */
  thumb: string;
  width: number;
  height: number;
  seconds: number;
  author: string;
  authorUrl?: string;
  page: string;
}
export interface StockFile { url: string; width: number; height: number }
export interface StockAdapter {
  id: "pexels" | "pixabay";
  label: string;
  licence: string;
  licenceUrl: string;
  /** Where the owner makes a free key (shown on the card that explains how to add one). */
  signup: string;
  /** Hosts its stills and its video files may come from. */
  thumbHosts: string[];
  fileHosts: string[];
  search(key: string, query: string, aspect: "vertical" | "wide" | "square", signal: AbortSignal): Promise<StockHit[]>;
  /** One clip again, by its id (the server never trusts a file address or a credit sent by the browser). */
  item(key: string, id: string, signal: AbortSignal): Promise<{ hit: StockHit; file: StockFile } | null>;
}

type Fetch = (url: string, init: RequestInit) => Promise<Response>;
let fetcher: Fetch = (url, init) => guardedFetch(url, init);
/** Tests only: answer the providers' requests with a fake server. */
export function setStockFetchForTests(f: Fetch | null) { fetcher = f ?? ((url, init) => guardedFetch(url, init)); }

export class StockError extends Error {
  constructor(readonly code: "key" | "limit" | "down", message: string) { super(message); }
}
const PER_SEARCH = 6, MAX_SIDE = 1920;
const num = (v: unknown) => typeof v === "number" && Number.isFinite(v) ? v : 0;
const str = (v: unknown, max = 300) => typeof v === "string" ? v.slice(0, max) : "";
const httpsOn = (v: unknown, hosts: string[]) => {
  try { const u = new URL(String(v)); return u.protocol === "https:" && hosts.includes(u.hostname) ? u.toString() : ""; } catch { return ""; }
};
const httpsUrl = (v: unknown) => { try { const u = new URL(String(v)); return u.protocol === "https:" ? u.toString() : ""; } catch { return ""; } };

async function getJson(url: string, headers: Record<string, string>, signal: AbortSignal): Promise<any> {
  let res: Response;
  try { res = await fetcher(url, { headers: { accept: "application/json", ...headers }, redirect: "error", signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]) }); }
  catch { throw new StockError("down", "unreachable"); }
  // The key is never repeated in an error: only the status says what went wrong.
  if (res.status === 401 || res.status === 403) { await res.body?.cancel(); throw new StockError("key", "key refused"); }
  if (res.status === 429) { await res.body?.cancel(); throw new StockError("limit", "rate limited"); }
  if (!res.ok) { await res.body?.cancel(); throw new StockError("down", "status " + res.status); }
  const text = await res.text();
  if (text.length > 2_000_000) throw new StockError("down", "answer too large");
  try { return JSON.parse(text); } catch { throw new StockError("down", "not JSON"); }
}

/** The largest file of the list no wider or taller than MAX_SIDE (else the smallest one). */
function bestFile(files: StockFile[]): StockFile | null {
  const ok = files.filter(f => f.url && f.width > 0 && f.height > 0);
  const fit = ok.filter(f => Math.max(f.width, f.height) <= MAX_SIDE).sort((a, b) => b.width * b.height - a.width * a.height);
  return fit[0] ?? ok.sort((a, b) => a.width * a.height - b.width * b.height)[0] ?? null;
}

// ── Pexels ─────────────────────────────────────────────────────────────────────────────────────────────────────────
// Answer: `videos[]` with id, width, height, url, image, duration, user{name,url}, video_files[{file_type,width,height,link}].
// The /videos/ base is announced as deprecated by Pexels in favour of /v1/videos/.
const PEXELS_API = "https://api.pexels.com/v1/videos";
const pexelsHit = (v: any, thumbHosts: string[]): StockHit | null => {
  const id = String(num(v?.id) || "");
  const thumb = httpsOn(v?.image, thumbHosts);
  const page = httpsUrl(v?.url);
  if (!id || !thumb || !page) return null;
  return { provider: "pexels", id, thumb, width: num(v.width), height: num(v.height), seconds: num(v.duration),
    author: str(v?.user?.name, 120) || "Pexels", ...(httpsUrl(v?.user?.url) ? { authorUrl: httpsUrl(v.user.url) } : {}), page };
};
export const pexels: StockAdapter = {
  id: "pexels", label: "Pexels", licence: "Licence Pexels", licenceUrl: "https://www.pexels.com/license/",
  signup: "https://www.pexels.com/api/",
  thumbHosts: ["images.pexels.com"], fileHosts: ["videos.pexels.com", "player.vimeo.com"],
  async search(key, query, aspect, signal) {
    const orientation = aspect === "vertical" ? "portrait" : aspect === "wide" ? "landscape" : "square";
    const data = await getJson(`${PEXELS_API}/search?${new URLSearchParams({ query, orientation, per_page: String(PER_SEARCH) })}`, { authorization: key }, signal);
    return (Array.isArray(data?.videos) ? data.videos : []).map((v: unknown) => pexelsHit(v, this.thumbHosts)).filter(Boolean).slice(0, PER_SEARCH) as StockHit[];
  },
  async item(key, id, signal) {
    if (!/^\d{1,15}$/.test(id)) return null;
    const v = await getJson(`${PEXELS_API}/videos/${id}`, { authorization: key }, signal);
    const hit = pexelsHit(v, this.thumbHosts);
    const file = bestFile((Array.isArray(v?.video_files) ? v.video_files : [])
      .filter((f: any) => f?.file_type === "video/mp4")
      .map((f: any) => ({ url: httpsOn(f?.link, this.fileHosts), width: num(f?.width), height: num(f?.height) })));
    return hit && file ? { hit, file } : null;
  },
};

// ── Pixabay ────────────────────────────────────────────────────────────────────────────────────────────────────────
// Answer: `hits[]` with id, pageURL, duration, user, user_id, videos{large,medium,small,tiny:{url,width,height,thumbnail}}).
const PIXABAY_API = "https://pixabay.com/api/videos/";
const pixabayHit = (v: any, thumbHosts: string[]): StockHit | null => {
  const id = String(num(v?.id) || "");
  const sizes = v?.videos ?? {};
  const shown = sizes.medium ?? sizes.small ?? sizes.large ?? sizes.tiny ?? {};
  const thumb = httpsOn(shown.thumbnail ?? sizes.tiny?.thumbnail, thumbHosts);
  const page = httpsUrl(v?.pageURL);
  if (!id || !thumb || !page) return null;
  const user = str(v?.user, 120), userId = num(v?.user_id);
  return { provider: "pixabay", id, thumb, width: num(shown.width), height: num(shown.height), seconds: num(v?.duration),
    author: user || "Pixabay", ...(user && userId ? { authorUrl: `https://pixabay.com/users/${encodeURIComponent(user)}-${userId}/` } : {}), page };
};
// Pixabay's terms: « requests must be cached for 24 hours ». In memory only, keyed by a hash (the key never stays readable).
const dayCache = new Map<string, { at: number; data: unknown }>();
async function cachedDay(url: string, load: () => Promise<any>): Promise<any> {
  const id = createHash("sha256").update(url).digest("hex"), now = Date.now();
  const hit = dayCache.get(id);
  if (hit && now - hit.at < 86_400_000) return hit.data;
  const data = await load();
  if (dayCache.size >= 500) dayCache.delete(dayCache.keys().next().value!);
  dayCache.set(id, { at: now, data });
  return data;
}
export const pixabay: StockAdapter = {
  id: "pixabay", label: "Pixabay", licence: "Licence de contenu Pixabay", licenceUrl: "https://pixabay.com/service/license-summary/",
  signup: "https://pixabay.com/api/docs/",
  thumbHosts: ["cdn.pixabay.com", "i.vimeocdn.com"], fileHosts: ["cdn.pixabay.com", "player.vimeo.com"],
  async search(key, query, aspect, signal) {
    const url = `${PIXABAY_API}?${new URLSearchParams({ key, q: query.slice(0, 100), per_page: "20", safesearch: "true" })}`;
    const data = await cachedDay(url, () => getJson(url, {}, signal));
    const hits = (Array.isArray(data?.hits) ? data.hits : []).map((v: unknown) => pixabayHit(v, this.thumbHosts)).filter(Boolean) as StockHit[];
    // No orientation parameter: the clips of the film's shape come first.
    const shape = (h: StockHit) => h.width && h.height ? (aspect === "vertical" ? h.height > h.width : aspect === "wide" ? h.width > h.height : Math.abs(h.width - h.height) < h.width * 0.2) : false;
    return [...hits.filter(shape), ...hits.filter(h => !shape(h))].slice(0, PER_SEARCH);
  },
  async item(key, id, signal) {
    if (!/^\d{1,15}$/.test(id)) return null;
    const data = await getJson(`${PIXABAY_API}?${new URLSearchParams({ key, id })}`, {}, signal);
    const v = Array.isArray(data?.hits) ? data.hits[0] : null;
    const hit = pixabayHit(v, this.thumbHosts);
    const sizes = v?.videos ?? {};
    const file = bestFile(["large", "medium", "small", "tiny"].map(k => ({ url: httpsOn(sizes[k]?.url, this.fileHosts), width: num(sizes[k]?.width), height: num(sizes[k]?.height) })));
    return hit && file ? { hit, file } : null;
  },
};

export const stockAdapters: Record<"pexels" | "pixabay", StockAdapter> = { pexels, pixabay };

/** Downloads one chosen file (at most `max` bytes) from the provider's file hosts. */
export async function downloadStockFile(adapter: StockAdapter, file: StockFile, signal: AbortSignal, max = 150_000_000): Promise<Buffer> {
  if (!httpsOn(file.url, adapter.fileHosts)) throw new StockError("down", "file host");
  let res: Response;
  try { res = await fetcher(file.url, { signal: AbortSignal.any([signal, AbortSignal.timeout(180_000)]) }); }
  catch { throw new StockError("down", "unreachable"); }
  if (!res.ok || !res.body) { await res.body?.cancel(); throw new StockError("down", "status " + res.status); }
  const declared = Number(res.headers.get("content-length") || 0);
  if (declared > max) { await res.body.cancel(); throw new StockError("down", "too large"); }
  const parts: Buffer[] = [];
  let size = 0;
  for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.length;
    if (size > max) throw new StockError("down", "too large");
    parts.push(Buffer.from(chunk));
  }
  return Buffer.concat(parts);
}

/** A still for the search results, fetched for the browser (the app's pages only show pictures of their own server). */
export async function fetchStockThumb(adapter: StockAdapter, url: string, signal: AbortSignal): Promise<{ bytes: Buffer; type: string } | null> {
  if (!httpsOn(url, adapter.thumbHosts)) return null;
  let res: Response;
  try { res = await fetcher(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]) }); } catch { return null; }
  const type = res.headers.get("content-type") ?? "";
  if (!res.ok || !/^image\/(jpeg|png|webp)/.test(type)) { await res.body?.cancel(); return null; }
  const bytes = Buffer.from(await res.arrayBuffer());
  return bytes.length <= 1_500_000 ? { bytes, type: type.split(";")[0] } : null;
}
