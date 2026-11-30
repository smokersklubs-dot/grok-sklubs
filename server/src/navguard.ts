import type { Context } from "hono";
import { tr } from "./i18n.js";

/**
 * S4 — no state-changing GET reachable from a page.
 *
 * A published page or an artifact runs in a sandbox with an opaque origin: its own requests carry no session cookie.
 * But a page allowed popups (`allow-popups`, legacy pages) can open a new window at an address of the app
 * (window.open("/api/…")); that is a top-level navigation, and the session cookie (SameSite=Lax) IS sent on a top-level
 * GET navigation (https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Set-Cookie#samesitesamesite-value).
 * The /api routes that need a session are only ever called by the app itself (fetch, or a link of the app on the same
 * origin); none is meant to be reached by following a link from another site (the OAuth and sign-in returns are public
 * routes, registered before the session check). So a signed-in request that the browser marks as a cross-site
 * navigation is refused, whatever its method: Fetch Metadata request headers, W3C
 * https://www.w3.org/TR/fetch-metadata/ (Sec-Fetch-Site "cross-site": the initiator is another site — an opaque
 * origin always is; Sec-Fetch-Mode "navigate"), as in the "resource isolation policy" of
 * https://web.dev/articles/fetch-metadata. Browsers that send no such header are unaffected (the SameSite cookie and the
 * Origin check of state-changing methods still apply).
 */
export function crossSiteNavigation(c: Context): boolean {
  return c.req.header("sec-fetch-site") === "cross-site" && c.req.header("sec-fetch-mode") === "navigate";
}
export const crossSiteRefused = (c: Context, locale?: string) => c.json({ error: tr(locale, "Open this from Sklubot itself.") }, 403, { "cache-control": "no-store" });
