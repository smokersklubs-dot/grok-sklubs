import { createHash } from "node:crypto";
import type { MiddlewareHandler } from "hono";
import { MAX_UPLOAD_BODY, PART_BYTES } from "./uploadlimits.js";
import { bodyLimit } from "hono/body-limit";
import { PORTABLE_IMPORT_BODY_LIMIT } from "./clientshared/portablearchives.js";
import { refusalText, refusalVars } from "./apierrors.js";

/**
 * Protections that apply to every request of the web server (review findings M3, M6, M7).
 */

// ── M7: request body sizes ───────────────────────────────────────────────────
const MB = 1024 * 1024;
const PORTABLE_PREVIEW_PATH = /^\/api\/bots\/[^/]+\/portable-import\/preview$/;
/**
 * The largest body each kind of request may send. Every route reads its body whole (JSON, a form), so without a limit one
 * request could fill the server's memory. The larger ones match what those routes already accept (they still check
 * their own, smaller, limits): uploads in 8 MB parts or 96 MB legacy requests (+ form overhead), project import (a .env and a 5 MB zip as base64),
 * vault import 5 MB, the credential relay 20 MB (egress.ts MAX_BODY), the tool endpoint of subscription bots (a file
 * written through it). Everything else is JSON: 1 MB.
 */
export const BODY_LIMITS: { test: RegExp; max: number }[] = [
  { test: /^\/api\/bots\/[^/]+\/uploads$/, max: MAX_UPLOAD_BODY },
  { test: /^\/api\/bots\/[^/]+\/uploads\/[0-9a-f-]{36}$/, max: PART_BYTES },
  { test: /^\/api\/import\/project\/(preview|commit)$/, max: 8 * MB },
  { test: PORTABLE_PREVIEW_PATH, max: PORTABLE_IMPORT_BODY_LIMIT },
  { test: /^\/api\/vault\/import$/, max: 5 * MB },
  { test: /^\/egress\//, max: 21 * MB },
  { test: /^\/mcp\//, max: 21 * MB },
  { test: /^\/api\/hooks\//, max: 256 * 1024 },
  { test: /^\/api\/board\/(tasks|ideas)\/[^/]+\/files$/, max: 16 * MB }, // L163 board attachments (15 MB each, checked again in workboard.ts)
  // The Bot API (botapi.ts): a message or an objective (20,000 characters), an MCP request.
  { test: /^\/api\/v1\//, max: 256 * 1024 },
  // The video studio's cover image of an export (studiomultiexport.ts checks 8 MB again).
  { test: /^\/api\/bots\/[^/]+\/studio-mp4\/[0-9a-f-]{36}\/cover$/, max: 8 * MB },
];
export const DEFAULT_BODY_LIMIT = 1 * MB;
export const bodyLimitFor = (path: string) => BODY_LIMITS.find((l) => l.test.test(path))?.max ?? DEFAULT_BODY_LIMIT;

const limiters = new Map<number, MiddlewareHandler>();
const limiter = (max: number) => {
  let l = limiters.get(max);
  if (!l) limiters.set(max, (l = bodyLimit({ maxSize: max, onError: (c) => c.json({ error: refusalVars(c, "Request too large ({max} MB at most).", { max: Math.round(max / MB) || "<1" }) }, 413) })));
  return l;
};
/** Hono middleware: refuses a body over the limit of its route with 413, before any handler reads it. */
export const limitBodies: MiddlewareHandler = async (c, next) => {
  if (c.req.method === "GET" || c.req.method === "HEAD") return next();
  // These endpoints count every byte as they read, after authenticating the owner.
  // Avoid buffering chunked uploads here and again in the file handler.
  const max = bodyLimitFor(c.req.path);
  if ((max === MAX_UPLOAD_BODY || max === PART_BYTES && /\/uploads\//.test(c.req.path) || PORTABLE_PREVIEW_PATH.test(c.req.path)) && c.req.method === "POST") {
    if (Number(c.req.header("content-length")) > max) return c.json({ error: refusalText(c, "Upload or import request too large.") }, 413);
    return next();
  }
  return limiter(max)(c, next);
};

// ── Mission § 7: JSON nested too deeply ──────────────────────────────────────
/**
 * JSON.parse reads a body like `[[[[…]]]]` 200,000 deep, but the first handler that walks it (String(), a copy, a
 * check) runs out of stack: a 500 and a huge stack trace in the log. No request of the app nests more than a few
 * levels, so a JSON body deeper than MAX_JSON_DEPTH is refused with a clear 400 before any handler reads it.
 */
export const MAX_JSON_DEPTH = 100;
/** True when the JSON text nests objects or arrays deeper than `limit` (brackets inside strings do not count). */
export function jsonTooDeep(text: string, limit = MAX_JSON_DEPTH): boolean {
  let depth = 0;
  let inString = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    if (inString) { if (ch === 92) i++; else if (ch === 34) inString = false; continue; }
    if (ch === 34) inString = true;
    else if (ch === 91 || ch === 123) { if (++depth > limit) return true; }
    else if (ch === 93 || ch === 125) depth--;
  }
  return false;
}
/** The whole body as text when it is at most `max` bytes, else null (never more than `max` bytes are held). */
export async function readBodyWithinLimit(req: Pick<Request, "body">, max: number): Promise<string | null> {
  const reader = req.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > max) { void reader.cancel().catch(() => {}); return null; }
      chunks.push(value);
    }
  } catch { return null; }
  return Buffer.concat(chunks).toString("utf8");
}
/** Hono middleware (on the API, before every route): a JSON body nested too deeply is a 400. Bodies up to the default limit are read from a copy, so a route that streams its own body still can. */
export const limitJsonDepth: MiddlewareHandler = async (c, next) => {
  if (c.req.method === "GET" || c.req.method === "HEAD" || !/json/i.test(c.req.header("content-type") ?? "")) return next();
  const length = Number(c.req.header("content-length"));
  if (Number.isFinite(length) && length > DEFAULT_BODY_LIMIT) return next();
  const text = await readBodyWithinLimit(c.req.raw.clone(), DEFAULT_BODY_LIMIT);
  if (text !== null && jsonTooDeep(text)) return c.json({ error: refusalVars(c, "This request is nested too deeply ({max} levels at most).", { max: MAX_JSON_DEPTH }), code: "bad_request" }, 400);
  return next();
};

// ── M3: security headers ─────────────────────────────────────────────────────
/** sha256 hashes of the inline <script> blocks of the built index page (the theme and language set before the app loads). */
export function inlineScriptHashes(html: string): string[] {
  const out: string[] = [];
  for (const m of html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)) out.push(`'sha256-${createHash("sha256").update(m[1], "utf8").digest("base64")}'`);
  return out;
}

/**
 * The app's Content-Security-Policy. Scripts: our own files and the inline start-up script of index.html (by hash).
 * Styles: 'unsafe-inline' stays, as React and the 3D/terminal views set style attributes; styles cannot run code.
 * Pictures: ours, data: and blob: only — a picture of another site in a message becomes a link (web/src/lib/markdown.ts).
 * Connections: this server (EventSource, fetch) and wss: (live screens, voice). PDF previews are shown from a blob: in an
 * iframe. Nothing may frame the app, no plugin content, no <base>.
 */
export function appCsp(scriptHashes: string[] = [], o: { turnstile?: boolean; pages?: string } = {}): string {
  // Cloudflare Turnstile on the sign-up form (publicsignup.ts), only when it is configured: its script and its frame come
  // from https://challenges.cloudflare.com (https://developers.cloudflare.com/turnstile/reference/content-security-policy/).
  const cf = o.turnstile ? " https://challenges.cloudflare.com" : "";
  return [
    "default-src 'self'",
    `script-src 'self' ${scriptHashes.join(" ")}`.trim() + cf,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "media-src 'self' data: blob:",
    "font-src 'self' data:",
    "connect-src 'self' wss:",
    "worker-src 'self' blob:",
    `frame-src 'self' blob:${cf}${o.pages ? ` ${o.pages}` : ""}`, // S2: the pages' own origin (PAGES_ORIGIN, pagesorigin.ts)
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "frame-ancestors 'none'",
  ].join("; ");
}

/**
 * Adds the security headers to every response that has not set its own (published pages, the privacy page and the
 * sign-in pages keep their stricter or different policies).
 */
export function securityHeaders(csp: string, publicUrl = process.env.PUBLIC_URL ?? ""): MiddlewareHandler {
  // HSTS only when the install is served over HTTPS (PUBLIC_URL). One year, no includeSubDomains (other names under the
  // same domain may not all be HTTPS) and no preload (a choice for the owner). RFC 6797 §6.1; browsers ignore it over HTTP.
  const hsts = /^https:\/\//i.test(publicUrl) && !LOCAL.test(publicUrl.replace(/\/$/, "")) ? "max-age=31536000" : null;
  return async (c, next) => {
    await next();
    const h = c.res.headers;
    if (!h.has("content-security-policy")) h.set("content-security-policy", csp);
    if (!h.has("x-content-type-options")) h.set("x-content-type-options", "nosniff");
    if (!h.has("referrer-policy")) h.set("referrer-policy", "same-origin");
    if (!h.has("x-frame-options")) h.set("x-frame-options", "DENY");
    if (hsts && !h.has("strict-transport-security")) h.set("strict-transport-security", hsts);
  };
}

// ── M6: a fresh public install without a setup code ──────────────────────────
const LOCAL = /^https?:\/\/(localhost|127\.\d+\.\d+\.\d+|\[::1\])(:\d+)?$/i;
/**
 * Whether the server must refuse to start: no account exists yet, no SETUP_CODE is set, and PUBLIC_URL is not this
 * machine — the first stranger to open the address would become the owner. An install that already has accounts always
 * starts (production keeps working); so does any local one (development, tests).
 */
export function openSetupProblem(o: { users: number; setupCode: string; publicUrl: string }): string | null {
  if (o.users > 0 || o.setupCode.trim() || LOCAL.test(o.publicUrl.replace(/\/$/, ""))) return null;
  return `No account exists yet and SETUP_CODE is empty, while PUBLIC_URL (${o.publicUrl}) is reachable by others: the first visitor would become the owner of this server. Set SETUP_CODE (e.g. openssl rand -hex 8) and restart, then give that code when creating the first account.`;
}

// ── L7: a simple fixed-window rate limit ─────────────────────────────────────
/**
 * Counts hits per key in fixed windows; true when this hit is over `limit` in the current window. The table is bounded
 * (oldest keys dropped first), so a flood of made-up keys cannot grow it without end.
 */
export class RateWindow {
  private hits = new Map<string, { n: number; until: number }>();
  constructor(readonly limit: number, readonly windowMs: number, readonly maxKeys = 10_000) {}
  over(key: string, at = Date.now()): boolean {
    const cur = this.hits.get(key);
    const next = cur && cur.until > at ? { n: cur.n + 1, until: cur.until } : { n: 1, until: at + this.windowMs };
    this.hits.delete(key);
    this.hits.set(key, next);
    while (this.hits.size > this.maxKeys) this.hits.delete(this.hits.keys().next().value!);
    return next.n > this.limit;
  }
}
/** Webhooks (/api/hooks/:token): per client address (guessing tokens), and per hook (each call starts a bot turn). */
export const hookLimits = { perAddress: new RateWindow(60, 60_000), perHook: new RateWindow(20, 60_000) };

/**
 * The app's HTML pages: `no-cache` (each visit checks for a new version) and `no-transform`, so a proxy in front of the
 * install does not rewrite them. Cloudflare honours it and then does not inject its analytics beacon, which our CSP
 * would block (a console error on every page): https://developers.cloudflare.com/web-analytics/get-started/ ("If you
 * have a Cache-Control header set to public, no-transform, Cloudflare proxy will not be able to modify the original
 * payload") and RFC 9111 §5.2.2.6 (no-transform). A route that already chose its own Cache-Control keeps it: the public
 * pages (hostedroutes.ts, privacy, account deletion) say no-transform themselves.
 */
export function htmlNoTransform(): MiddlewareHandler {
  return async (c, next) => {
    await next();
    if (/^text\/html\b/i.test(c.res.headers.get("content-type") ?? "") && !c.res.headers.has("cache-control")) {
      c.header("cache-control", "no-cache, no-transform");
    }
  };
}

/**
 * The web app's /assets files carry a hash of their content in their name (Vite): a year, never asked again (RFC 8246
 * immutable). Only a file that exists: the page shown for a missing one must not be kept.
 */
export function hashedAssets(): MiddlewareHandler {
  return async (c, next) => { await next(); if (c.res.ok) c.header("cache-control", "public, max-age=31536000, immutable"); };
}
