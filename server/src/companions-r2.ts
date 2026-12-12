/**
 * Companion animated loops (`/companions/anim/<px>/<id>-<mood>.webp`):
 * bundled loops are served from disk first (the web build); any other loop comes from the
 * private R2 vault, which holds the verified FIN03 archive zips (one archive per companion,
 * `companionArchives.ts`) — the requested WebP is extracted from its zip on the server.
 * Anything unavailable answers 404 and the clients fall back to the still portrait
 * (`companion.tsx` / mobile `Character.tsx` onError). The R2 fallback is off unless
 * CLOUDFLARE_ACCOUNT_ID + CLOUDFLARE_API_TOKEN are set (config.ts).
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { inflateRawSync } from "node:zlib";
import type { Context, Hono } from "hono";
import { config, ROOT } from "./config.js";
import { COMPANION_ARCHIVE_KEYS } from "./companionArchives.js";
import { isCompanionId } from "./companions.js";
import { COMPANION_MOODS, type CompanionMood } from "./clientshared/companionAnimation.js";

export interface CompanionAnimDeps {
  bucket: string;
  account: string;
  token: string;
  /** Roots holding `companions/anim/<px>/<file>` (the web build first, then web/public in dev). */
  localRoots: readonly string[];
  /** Overrides the R2 zip download (tests). */
  fetchZip?: (key: string) => Promise<Buffer | null>;
  archiveKeys?: Readonly<Record<string, string>>;
}

/** `<px>` + `<id>-<mood>.webp` → the companion and loop, both from the closed catalogues (no traversal). */
export function parseCompanionAnim(px: string, file: string): { id: string; mood: CompanionMood; px: "96" | "256" } | null {
  if (px !== "96" && px !== "256") return null;
  if (!file.endsWith(".webp") || file.includes("/") || file.includes("\\")) return null;
  const base = file.slice(0, -".webp".length);
  for (const mood of COMPANION_MOODS) {
    if (!base.endsWith("-" + mood)) continue;
    const id = base.slice(0, base.length - mood.length - 1);
    return isCompanionId(id) ? { id, mood, px: px as "96" | "256" } : null;
  }
  return null;
}

const MAX_ENTRY_BYTES = 32 * 1024 * 1024;

/** The bytes of one zip entry (stored or deflated), or null when absent/unsupported/corrupt. */
export function zipEntryBytes(zip: Buffer, name: string): Buffer | null {
  const min = Math.max(0, zip.length - 22 - 65536);
  let eocd = -1;
  for (let i = zip.length - 22; i >= min; i--) {
    if (zip.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) return null;
  const count = zip.readUInt16LE(eocd + 10);
  let p = zip.readUInt32LE(eocd + 16);
  for (let n = 0; n < count; n++) {
    if (p + 46 > zip.length || zip.readUInt32LE(p) !== 0x02014b50) return null;
    const method = zip.readUInt16LE(p + 10);
    const compSize = zip.readUInt32LE(p + 20);
    const uncompSize = zip.readUInt32LE(p + 24);
    const nameLen = zip.readUInt16LE(p + 28);
    const extraLen = zip.readUInt16LE(p + 30);
    const commentLen = zip.readUInt16LE(p + 32);
    const localOffset = zip.readUInt32LE(p + 42);
    if (zip.toString("utf8", p + 46, p + 46 + nameLen) === name) {
      if (uncompSize > MAX_ENTRY_BYTES || localOffset + 30 > zip.length || zip.readUInt32LE(localOffset) !== 0x04034b50) return null;
      const start = localOffset + 30 + zip.readUInt16LE(localOffset + 26) + zip.readUInt16LE(localOffset + 28);
      const data = zip.subarray(start, start + compSize);
      if (data.length < compSize) return null;
      try {
        if (method === 0) return Buffer.from(data);
        if (method === 8) {
          const out = inflateRawSync(data);
          return out.length <= MAX_ENTRY_BYTES ? out : null;
        }
      } catch {
        return null;
      }
      return null;
    }
    p += 46 + nameLen + extraLen + commentLen;
  }
  return null;
}

const isWebp = (b: Buffer): boolean => b.length >= 12 && b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP";

function defaultFetchZip(deps: CompanionAnimDeps): (key: string) => Promise<Buffer | null> {
  return async (key) => {
    try {
      const res = await fetch(
        `https://api.cloudflare.com/client/v4/accounts/${deps.account}/r2/buckets/${deps.bucket}/objects/${key}`,
        { headers: { Authorization: `Bearer ${deps.token}` } },
      );
      if (!res.ok) return null;
      const buf = Buffer.from(await res.arrayBuffer());
      return buf.length > 0 && buf.length <= 1024 * 1024 * 1024 ? buf : null;
    } catch {
      return null;
    }
  };
}

export function createCompanionAnimHandler(deps: CompanionAnimDeps) {
  const fetchZip = deps.fetchZip ?? defaultFetchZip(deps);
  const archiveKeys = deps.archiveKeys ?? COMPANION_ARCHIVE_KEYS;
  const enabled = Boolean(deps.account && deps.token);
  let zipCache: { key: string; promise: Promise<Buffer | null> } | null = null;
  const entryCache = new Map<string, Buffer>();
  const webp = (bytes: Buffer): Response =>
    new Response(new Uint8Array(bytes), { headers: { "content-type": "image/webp", "content-length": String(bytes.length) } });
  return async (c: Context): Promise<Response> => {
    const { px } = c.req.param();
    const parsed = parseCompanionAnim(px, c.req.param("file") ?? "");
    if (!parsed) return new Response(null, { status: 404 });
    const file = `${parsed.id}-${parsed.mood}.webp`;
    for (const root of deps.localRoots) {
      const local = path.join(root, "companions", "anim", parsed.px, file);
      if (existsSync(local)) {
        try {
          return webp(readFileSync(local));
        } catch {
          return new Response(null, { status: 404 });
        }
      }
    }
    if (!enabled) return new Response(null, { status: 404 });
    const cacheKey = `${parsed.px}/${file}`;
    const hit = entryCache.get(cacheKey);
    if (hit) return webp(hit);
    const key = archiveKeys[parsed.id];
    if (!key) return new Response(null, { status: 404 });
    if (!zipCache || zipCache.key !== key) zipCache = { key, promise: fetchZip(key) };
    const zip = await zipCache.promise.catch(() => null);
    if (!zip) {
      zipCache = null;
      return new Response(null, { status: 404 });
    }
    for (const entry of [`${parsed.id}/${parsed.px}/${file}`, `${parsed.px}/${file}`]) {
      const bytes = zipEntryBytes(zip, entry);
      if (bytes && isWebp(bytes)) {
        entryCache.set(cacheKey, bytes);
        if (entryCache.size > 48) {
          const oldest = entryCache.keys().next().value;
          if (oldest) entryCache.delete(oldest);
        }
        return webp(bytes);
      }
    }
    return new Response(null, { status: 404 });
  };
}

function defaultDeps(): CompanionAnimDeps {
  return {
    bucket: config.companionsR2Bucket,
    account: config.cloudflareAccountId,
    token: config.cloudflareApiToken,
    localRoots: [config.webDist, path.join(ROOT, "web", "public")],
  };
}

/** GET /companions/anim/:px/:file — bundled loop first, then the R2 vault; 404 (still picture) otherwise. */
export function registerCompanionAnimRoute(app: Hono, deps?: CompanionAnimDeps): void {
  app.get("/companions/anim/:px/:file", createCompanionAnimHandler(deps ?? defaultDeps()));
}
