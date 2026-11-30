import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Hono } from "hono";

/**
 * S3 — JavaScript libraries served by Sklubot itself, for pages and artifacts, instead of a CDN.
 *
 * The files live in server/runtime/<name>@<version>/ (copied once, unchanged, from the package published on the npm
 * registry; server/runtime/manifest.json gives each one's source tarball and its fingerprint, THIRD_PARTY_NOTICES.md its
 * licence). They are served at /runtime/<name>@<version>/<file>, on the app's host and on the pages host
 * (pagesorigin.ts), with a long cache (the address names an exact version, so it never changes), CORS * (a sandboxed
 * page has an opaque origin; with `integrity` the browser fetches in CORS mode:
 * https://developer.mozilla.org/en-US/docs/Web/Security/Subresource_Integrity) and nosniff.
 * A file whose fingerprint does not match the manifest is never served.
 *
 * Use in a page: <script src="/runtime/mermaid@12.3.0/mermaid.min.js"></script> (the diagrammes skill says so).
 */
const here = path.dirname(fileURLToPath(import.meta.url));
// server/src (tsx) or server/dist (built): the folder sits next to both, in server/runtime.
export const RUNTIME_DIR = [path.join(here, "..", "runtime"), path.join(here, "..", "..", "runtime")].find((d) => existsSync(path.join(d, "manifest.json"))) ?? path.join(here, "..", "runtime");
export interface RuntimeLib { file: string; integrity: string; licence: string; source: string }
export function runtimeManifest(): Record<string, RuntimeLib> {
  try { return JSON.parse(readFileSync(path.join(RUNTIME_DIR, "manifest.json"), "utf8")) as Record<string, RuntimeLib>; } catch { return {}; }
}
export const sri = (data: Buffer) => `sha384-${createHash("sha384").update(data).digest("base64")}`;
const cache = new Map<string, Buffer | null>();
/** The checked file of a library, or null. */
export function runtimeFile(lib: string, file: string): Buffer | null {
  const key = `${lib}/${file}`;
  if (cache.has(key)) return cache.get(key)!;
  const entry = runtimeManifest()[lib];
  let data: Buffer | null = null;
  if (entry && entry.file === file && /^[a-z0-9-]+@\d+\.\d+\.\d+$/.test(lib)) {
    try { const d = readFileSync(path.join(RUNTIME_DIR, lib, file)); data = sri(d) === entry.integrity ? d : null; } catch { data = null; }
  }
  cache.set(key, data);
  return data;
}
/** The address of a library in a page. */
export const runtimeUrl = (lib: string) => { const e = runtimeManifest()[lib]; return e ? `/runtime/${lib}/${e.file}` : null; };

export function registerRuntimeLibs(site: Hono<any>) {
  site.get("/runtime/:lib/:file", (c) => {
    const data = runtimeFile(c.req.param("lib"), c.req.param("file"));
    if (!data) return c.text("Not found.", 404, { "x-content-type-options": "nosniff" });
    return c.body(new Uint8Array(data), 200, {
      "content-type": "text/javascript; charset=utf-8", "cache-control": "public, max-age=31536000, immutable",
      "access-control-allow-origin": "*", "cross-origin-resource-policy": "cross-origin", "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; frame-ancestors 'none'",
    });
  });
}
