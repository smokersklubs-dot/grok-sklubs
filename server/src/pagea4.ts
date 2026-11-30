import { PAGE_FONTS, PAGE_IMAGES, STRICT_CDNS } from "./pagefiles.js";

/**
 * S3 — the policy of the A4 sheet (GET /api/pages/:token/a4, chatcomfortroutes.ts; a4Html in pageextras.ts puts the
 * page's own files inline). Same sandbox as before (opaque origin; allow-modals for the print dialog:
 * https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/iframe#allow-modals), but pictures, styles and
 * fonts no longer from just any https address: only data:/blob:, Wikimedia Commons pictures, Google Fonts and cdnjs —
 * the same outside sources a strict page may use (pagefiles.ts). Scripts: inline only; no network call at all.
 * CSP reference: https://www.w3.org/TR/CSP3/ (directives), https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy
 */
export const A4_CSP = [
  "sandbox allow-scripts allow-modals", "default-src 'none'",
  `img-src data: blob: ${PAGE_IMAGES.join(" ")}`,
  `style-src 'unsafe-inline' ${PAGE_FONTS[0]} ${STRICT_CDNS.join(" ")}`,
  `font-src data: ${PAGE_FONTS[1]} ${STRICT_CDNS.join(" ")}`,
  "script-src 'unsafe-inline'", "connect-src 'none'", "form-action 'none'", "base-uri 'none'", "frame-ancestors 'none'",
].join("; ");
