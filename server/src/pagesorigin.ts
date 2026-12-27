import type { Context, MiddlewareHandler } from "hono";
import { config } from "./config.js";

/**
 * A separate origin for the pages bots publish (PAGES_ORIGIN, e.g. https://pages.example.com), next to the app
 * (PUBLIC_URL, e.g. https://bots.example.com). Optional; empty = everything on the app's origin, as before.
 *
 * Why: a page is bot-written HTML and JavaScript. Its CSP `sandbox` directive already gives it an opaque origin
 * (no cookie, no storage, no access to the app; https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/sandbox
 * and https://html.spec.whatwg.org/multipage/browsers.html#sandboxing). On another origin, a proxy that drops that
 * header, or a browser that ignores it, still gives the page nothing of the app: the browser's same-origin policy keeps
 * the two apart (https://developer.mozilla.org/en-US/docs/Web/Security/Same-origin_policy), and the session cookie,
 * which has no Domain attribute, is a "host-only" cookie that is never sent to another host
 * (RFC 6265 §5.3 step 6, https://www.rfc-editor.org/rfc/rfc6265#section-5.3). A public page can no longer show a fake
 * sign-in screen under the app's own address either.
 *
 * With it set:
 *  - page addresses (pages.url) use PAGES_ORIGIN;
 *  - on the app's host, /p/… redirects to the same path on PAGES_ORIGIN (a private page first checks its owner's
 *    session there, then sends them to its signed address on PAGES_ORIGIN);
 *  - on the pages host only /p/… and /runtime/… are served (pagesHostGuard): no app, no /api, no cookie set;
 *  - pages may be framed by the app's origin only (CSP frame-ancestors, which replaces X-Frame-Options:
 *    https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/frame-ancestors).
 * Read at each call (not once at start), so tests can switch it.
 */
/** A separate origin alone is not enough: cookies are scoped by hostname, not port.
 * Host-only session cookies (twofactor.ts) permit a different hostname. A trailing DNS dot does not create isolation.
 * Separate origins in local HTTP development remain supported; never downgrade an HTTPS app to an HTTP pages host.
 */
export function isolatedPagesOrigin(raw: string, appUrl: string): string {
  const cleaned=raw.trim().replace(/(?<!\/)\/+$/, "");
  if (!cleaned) return "";
  try {
    const u = new URL(cleaned), app = new URL(appUrl);
    const hostname = (host: string) => host.toLowerCase().replace(/\.+$/, "");
    if ((u.protocol !== "https:" && u.protocol !== "http:") || u.pathname !== "/" || u.search || u.hash || u.username || u.password ||
        (app.protocol === "https:" && u.protocol !== "https:") || !hostname(u.hostname) || !hostname(app.hostname) || hostname(u.hostname) === hostname(app.hostname)) return "";
    return u.origin;
  } catch { return ""; }
}
export function pagesOrigin(): string {
  return isolatedPagesOrigin(process.env.PAGES_ORIGIN ?? "", config.publicUrl);
}
/** A startup problem with PAGES_ORIGIN, or null (index.ts refuses to start on one). */
export function pagesOriginProblem(): string | null {
  const raw = (process.env.PAGES_ORIGIN ?? "").trim();
  if (!raw || pagesOrigin()) return null;
  // Configuration may mistakenly contain credentials. Never write the raw value to logs.
  return "PAGES_ORIGIN must use a separate hostname from PUBLIC_URL, without credentials, path, query or fragment (HTTPS if the app uses HTTPS).";
}
/** Where page addresses start: PAGES_ORIGIN when set, else the address given (the app's PUBLIC_URL). */
export const pagesBase = (base: string = config.publicUrl): string => (pagesOrigin() && base === config.publicUrl ? pagesOrigin() : base);
const hostOf = (origin: string) => new URL(origin).host.toLowerCase();
/** This request came to the pages host. */
export const onPagesHost = (c: Context): boolean => !!pagesOrigin() && (c.req.header("host") ?? "").toLowerCase() === hostOf(pagesOrigin());
/** CSP frame-ancestors of a page: the app's origin when pages have their own, else 'self' (as before). */
export const pageFrameAncestors = (): string => (pagesOrigin() ? new URL(config.publicUrl).origin : "'self'");
/** X-Frame-Options of a page: only without PAGES_ORIGIN (SAMEORIGIN would forbid the app's own frame across origins). */
export const pageFrameOptions = (): Record<string, string> => (pagesOrigin() ? {} : { "x-frame-options": "SAMEORIGIN" });
/** The same request on the pages host (query kept). */
export function toPagesHost(c: Context): string {
  const u = new URL(c.req.url);
  return `${pagesOrigin()}${u.pathname}${u.search}`;
}
/** The same request on the app host (a private page's owner is recognised there). */
export function toAppHost(c: Context): string {
  const u = new URL(c.req.url);
  return `${config.publicUrl}${u.pathname}${u.search}`;
}

/** On the pages host, only pages and Sklubot's own libraries: everything else is not found (index.ts, first). */
export const pagesHostGuard: MiddlewareHandler = async (c, next) => {
  if (!onPagesHost(c) || /^\/(p|runtime)\//.test(c.req.path)) return next();
  return c.text("Not found.", 404, { "cache-control": "no-store", "x-robots-tag": "noindex", "content-security-policy": "default-src 'none'; frame-ancestors 'none'" });
};
