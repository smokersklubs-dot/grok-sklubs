/**
 * Social Studio — the HTTP every network module goes through.
 *
 * By default guardedFetch (net.ts): public addresses only, so a Mastodon instance, or a WordPress site
 * typed by the owner can never make the server call its own network. Each call has a timeout; what happened is told
 * precisely, because publishing depends on it:
 *  - no answer at all, or the connection cut after the request left → AmbiguousError: the post may exist; the publisher
 *    reconciles (asks the network) before any new try, never retries blindly;
 *  - the address could not even be reached (DNS, refused) → ProviderError retryable: nothing was sent;
 *  - an answer → returned as is; `ok()` turns a refusal into a ProviderError (429 / 5xx retryable, 4xx not).
 * Tests replace the transport with `setSocialTransport` (recorded fixtures, no network).
 */
import { guardedFetch } from "./net.js"; import { ANSWER_BYTES, firstBytes, firstText } from "./textdecode.js";
import { AmbiguousError, ProviderError, type Http, type HttpReq, type HttpRes } from "./social-types.js";

export const DEFAULT_TIMEOUT_MS = 30_000;
const NOT_SENT = /ENOTFOUND|EAI_AGAIN|ECONNREFUSED|EHOSTUNREACH|ENETUNREACH|not allowed|private address|blocked/i;

type Transport = (url: string, init: RequestInit) => Promise<Response>;
let transport: Transport = (url, init) => guardedFetch(url, init);
/** Tests: a fake transport (recorded fixtures). Returns the previous one. */
export function setSocialTransport(t: Transport): Transport { const prev = transport; transport = t; return prev; }

function bodyOf(req: HttpReq, headers: Headers): BodyInit | undefined {
  if (req.json !== undefined) { headers.set("content-type", "application/json"); return JSON.stringify(req.json); }
  if (req.form) { headers.set("content-type", "application/x-www-form-urlencoded"); return new URLSearchParams(req.form).toString(); }
  if (req.multipart) {
    const fd = new FormData();
    for (const p of req.multipart) {
      if (typeof p.value === "string" && !p.filename) fd.append(p.name, p.value);
      else fd.append(p.name, new Blob([typeof p.value === "string" ? p.value : new Uint8Array(p.value)], { type: p.type ?? "application/octet-stream" }), p.filename ?? "file");
    }
    return fd;
  }
  if (req.body !== undefined) return typeof req.body === "string" ? req.body : new Uint8Array(req.body);
  return undefined;
}

export const socialHttp: Http = async (req) => {
  const headers = new Headers(req.headers ?? {});
  if (!headers.has("user-agent")) headers.set("user-agent", "SklubotSocialStudio/1.0");
  const body = bodyOf(req, headers);
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), req.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  let res: Response;
  try {
    res = await transport(req.url, { method: req.method, headers, body, signal: ctl.signal, redirect: "follow" });
  } catch (e) {
    const msg = e instanceof Error ? `${e.message} ${String((e as { cause?: unknown }).cause ?? "")}` : String(e);
    if (NOT_SENT.test(msg)) throw new ProviderError(`Unreachable: ${msg.trim()}`, 0, true, "unreachable");
    throw new AmbiguousError(ctl.signal.aborted ? "No answer before the timeout." : `Connection lost: ${msg.trim()}`);
  } finally { clearTimeout(timer); }
  const text = await firstText(res, ANSWER_BYTES).catch(() => "");
  let json: unknown = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = null; }
  const out: Record<string, string> = {};
  res.headers.forEach((v, k) => { out[k.toLowerCase()] = v; });
  return { status: res.status, headers: out, json, text };
};

/** The network's own words for a refusal, short (never a token: these bodies do not echo credentials). */
export function problem(res: HttpRes): string {
  const j = res.json as Record<string, any> | null;
  const m = j?.error?.message ?? j?.error_description ?? j?.message ?? j?.detail ?? j?.errors?.[0]?.message ?? j?.title ?? (typeof j?.error === "string" ? j.error : "") ?? "";
  return String(m || res.text || `HTTP ${res.status}`).slice(0, 300);
}

/** Throws a ProviderError unless 2xx. `write`: a 5xx on a write may have been applied → AmbiguousError. */
export function ok(res: HttpRes, what: string, write = false): HttpRes {
  if (res.status >= 200 && res.status < 300) return res;
  if (write && res.status >= 500) throw new AmbiguousError(`${what}: HTTP ${res.status} after sending (${problem(res)}).`);
  const retryable = res.status === 429 || res.status >= 500;
  const code = res.status === 401 ? "auth" : res.status === 403 ? "permission" : res.status === 429 ? "rate_limit" : "provider";
  throw new ProviderError(`${what}: ${problem(res)}`, res.status, retryable, code);
}

/** Downloads a media file for networks that take bytes (X, LinkedIn, Bluesky, Mastodon, YouTube…). */
let localMedia: (url: string) => { bytes: Buffer; type: string } | null = () => null;
/** Our own media links (social-media.ts) are read from disk, not fetched back through the network. */
export const setLocalMediaLoader = (fn: typeof localMedia) => { localMedia = fn; };
export async function fetchBytes(url: string, maxBytes: number): Promise<{ bytes: Buffer; type: string }> {
  const local = localMedia(url);
  if (local) {
    if (local.bytes.length > maxBytes) throw new ProviderError(`Media is ${local.bytes.length} bytes, more than ${maxBytes}.`, 413, false, "media");
    return local;
  }
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 120_000);
  try {
    const res = await transport(url, { method: "GET", signal: ctl.signal });
    if (!res.ok) throw new ProviderError(`Media download: HTTP ${res.status}`, res.status, res.status >= 500, "media");
    const buf = await firstBytes(res, maxBytes + 1);
    if (buf.length > maxBytes) throw new ProviderError(`Media is more than ${maxBytes} bytes.`, 413, false, "media");
    return { bytes: buf, type: res.headers.get("content-type") ?? "application/octet-stream" };
  } finally { clearTimeout(timer); }
}

export const bearer = (token: string) => ({ authorization: `Bearer ${token}` });
export const qs = (o: Record<string, string | number | undefined>) =>
  new URLSearchParams(Object.entries(o).filter(([, v]) => v !== undefined).map(([k, v]) => [k, String(v)])).toString();
