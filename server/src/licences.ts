import { readFileSync } from "node:fs";
import path from "node:path";
import type { Hono } from "hono";

/** THIRD_PARTY_NOTICES.md at the root of the installation (Dockerfile.production copies it): src/ and dist/ sit as deep. */
const FILE = path.join(import.meta.dirname, "..", "..", "THIRD_PARTY_NOTICES.md");

/** /licences: the credits the licences of the voices, models and libraries ask for, readable from the service itself. */
export function registerLicences(site: Hono<any>) {
  for (const p of ["/licences", "/licenses"]) site.get(p, async (c, next) => {
    let text: string;
    try { text = readFileSync(FILE, "utf8"); } catch { return next(); }
    return c.text(text, 200, { "cache-control": "public, max-age=3600", "x-content-type-options": "nosniff" });
  });
}
