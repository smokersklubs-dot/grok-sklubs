import { readFileSync } from "node:fs";
import path from "node:path";
import type { Hono } from "hono";
import { licencesPage, PAGE_CSP } from "./hostedpages.js";

/** THIRD_PARTY_NOTICES.md at the root of the installation (Dockerfile.production copies it): src/ and dist/ sit as deep. */
const FILE = path.join(import.meta.dirname, "..", "..", "THIRD_PARTY_NOTICES.md");

/** /licences (French) and /licenses (English): the credits the licences of the voices, models and libraries ask for,
 * readable from the service itself, in the public pages' look. "no-transform": a proxy must not rewrite the text. */
export function registerLicences(site: Hono<any>) {
  for (const [p, loc] of [["/licences", "fr"], ["/licenses", "en"]] as const) site.get(p, async (c, next) => {
    let text: string;
    try { text = readFileSync(FILE, "utf8"); } catch { return next(); }
    return c.html(licencesPage(loc, text), 200, { "cache-control": "public, max-age=3600, no-transform", "x-content-type-options": "nosniff", "content-security-policy": PAGE_CSP });
  });
}
