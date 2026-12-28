/**
 * Companion animated loops (`/companions/anim/<px>/<id>-<mood>.webp`):
 * bundled loops are served from disk first (the web build); any other loop comes from the
 * private R2 vault, which holds the verified FIN03 archive zips (one archive per companion,
 * `companionArchives.ts`) — the requested WebP is extracted from its zip on the server.
 * HTTP Range reads request its central directory once (bounded cache), then only the
 * requested entry. An endpoint ignoring Range can return a whole archive instead.
 * Served loops carry an ETag (304 on If-None-Match); R2 loops come from SHA-256-versioned
 * archives and are cached for one day then revalidated by ETag. Errors and 404 are never cacheable.
 * Anything unavailable answers 404 and the clients fall back to the still portrait
 * (`companion.tsx` / mobile `Character.tsx` onError). The R2 fallback is off unless
 * dedicated S3 read-only credentials or authorized legacy REST credentials are set.
 */
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { inflateRawSync } from "node:zlib";
import type { Context, Hono } from "hono";
import { config, ROOT } from "./config.js";
import { boundedArchiveBody, companionReadScope, fetchArchiveRange, r2ReadsEnabled, type R2ReadScope } from "./companions-r2-transport.js";
import { loadFlatProof, verifiedFlatRangeFetcher, type FlatArchiveProof } from "./companions-r2-flat-proof.js";
import { COMPANION_ARCHIVE_KEYS } from "./companionArchives.js";
import { isCompanionId } from "./companions.js";
import { ANIMATED_COMPANIONS, COMPANION_MOODS, type CompanionMood } from "./clientshared/companionAnimation.js";

/** Bytes returned for a Range read: `bytes` starts at absolute offset `start` of an object of `total` bytes. */
export interface RangeRead {
  bytes: Buffer;
  start: number;
  total: number;
}

export interface CompanionAnimDeps extends R2ReadScope {
  /** Roots holding `companions/anim/<px>/<file>` (the web build first, then web/public in dev). */
  localRoots: readonly string[];
  /** Overrides the ranged R2 read (tests); `range` is an HTTP Range value (`bytes=a-b` or `bytes=-n`). */
  fetchRange?: (key: string, range: string) => Promise<RangeRead | null>;
  archiveKeys?: Readonly<Record<string, string>>;
  /** Operator-verified flat-key receipt, never inferred from an object name. */
  flatProofs?: ReadonlyMap<string,FlatArchiveProof>;
  fetchImpl?: typeof fetch;
  /** Parsed central directories kept in memory (one per archive; a few KB each). */
  maxDirectories?: number;
  /** Byte cap of the decoded-loop LRU. */
  maxEntryCacheBytes?: number;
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
const MAX_DIRECTORY_BYTES = 8 * 1024 * 1024;
/** End-of-central-directory record (22 bytes) plus the longest zip comment. */
const EOCD_SPAN = 22 + 65535;

interface ZipEntry {
  method: number;
  compSize: number;
  uncompSize: number;
  localOffset: number;
  crc: number;
}

/** Index of the end-of-central-directory record in `buf` (the archive tail), or -1. */
function findEocd(buf: Buffer): number {
  const min = Math.max(0, buf.length - EOCD_SPAN);
  for (let i = buf.length - 22; i >= min; i--) if (buf.readUInt32LE(i) === 0x06054b50) return i;
  return -1;
}

/** Central directory bytes → entries by name, or null when malformed. */
function parseDirectory(cd: Buffer, count: number): Map<string, ZipEntry> | null {
  const entries = new Map<string, ZipEntry>();
  let p = 0;
  for (let n = 0; n < count; n++) {
    if (p + 46 > cd.length || cd.readUInt32LE(p) !== 0x02014b50) return null;
    const nameLen = cd.readUInt16LE(p + 28);
    entries.set(cd.toString("utf8", p + 46, p + 46 + nameLen), {
      method: cd.readUInt16LE(p + 10),
      crc: cd.readUInt32LE(p + 16),
      compSize: cd.readUInt32LE(p + 20),
      uncompSize: cd.readUInt32LE(p + 24),
      localOffset: cd.readUInt32LE(p + 42),
    });
    p += 46 + nameLen + cd.readUInt16LE(p + 30) + cd.readUInt16LE(p + 32);
  }
  return entries;
}

/** Offset of the entry data after its local header (`head` starts at the header), or -1. */
function dataOffset(head: Buffer): number {
  if (head.length < 30 || head.readUInt32LE(0) !== 0x04034b50) return -1;
  return 30 + head.readUInt16LE(26) + head.readUInt16LE(28);
}

/** Stored or deflated entry data → its bytes, or null when unsupported/corrupt/oversized. */
function decode(entry: ZipEntry, data: Buffer): Buffer | null {
  if (entry.uncompSize > MAX_ENTRY_BYTES || data.length < entry.compSize) return null;
  try {
    if (entry.method === 0) return Buffer.from(data.subarray(0, entry.compSize));
    if (entry.method === 8) {
      const out = inflateRawSync(data.subarray(0, entry.compSize), { maxOutputLength: MAX_ENTRY_BYTES });
      return out.length <= MAX_ENTRY_BYTES ? out : null;
    }
  } catch {
    return null;
  }
  return null;
}

/** The bytes of one zip entry (stored or deflated) from a whole archive, or null when absent/unsupported/corrupt. */
export function zipEntryBytes(zip: Buffer, name: string): Buffer | null {
  const eocd = findEocd(zip);
  if (eocd < 0) return null;
  const size = zip.readUInt32LE(eocd + 12);
  const offset = zip.readUInt32LE(eocd + 16);
  const entry = parseDirectory(zip.subarray(offset, offset + size), zip.readUInt16LE(eocd + 10))?.get(name);
  if (!entry || entry.uncompSize > MAX_ENTRY_BYTES) return null;
  const head = zip.subarray(entry.localOffset);
  const start = dataOffset(head);
  return start < 0 ? null : decode(entry, head.subarray(start));
}

const isWebp = (b: Buffer): boolean => b.length >= 12 && b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP";

/**
 * Range reads on the R2 object API. A 206 answer carries only the requested bytes; if the endpoint
 * ignores Range (200, whole object), the last such archive is kept so the next reads do not download it again.
 */
export function r2RangeFetcher(
  deps: R2ReadScope,
  fetchImpl: typeof fetch = fetch,
): (key: string, range: string) => Promise<RangeRead | null> {
  let whole: { key: string; bytes: Buffer } | null = null;
  return async (key, range) => {
    if (!r2ReadsEnabled(deps)) return null;
    if (whole?.key === key) return { bytes: whole.bytes, start: 0, total: whole.bytes.length };
    try {
      const res = await fetchArchiveRange(deps,key,range,fetchImpl,12_000);
      if (!res) return null;
      if (res.status === 206) {
        const m = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(res.headers.get("content-range") ?? "");
        const start=Number(m?.[1]),end=Number(m?.[2]),total=Number(m?.[3]);
        const span=/^bytes=(\d+)-(\d+)$/.exec(range),suffix=/^bytes=-(\d+)$/.exec(range);
        if (!m || ![start,end,total].every(Number.isSafeInteger) || start<0 || end<start || end>=total ||
            end-start+1>MAX_ENTRY_BYTES || (span&&(start!==Number(span[1])||end!==Math.min(total-1,Number(span[2])))) ||
            (suffix&&(start!==Math.max(0,total-Number(suffix[1]))||end!==total-1))) { await res.body?.cancel(); return null; }
        const bytes=await boundedArchiveBody(res,end-start+1,end-start+1);
        return bytes ? {bytes,start,total}:null;
      }
      // S3 supports ranges; never buffer an ignored-range full archive in new mode.
      if (res.status!==200 || deps.s3) { await res.body?.cancel(); return null; }
      const bytes=await boundedArchiveBody(res,1024*1024*1024);
      if(!bytes)return null;
      whole = { key, bytes };
      return { bytes, start: 0, total: bytes.length };
    } catch {
      return null;
    }
  };
}

/** Strong tag from stable parts (no secret in it). */
const etagOf = (...parts: (string | number)[]): string =>
  `"${createHash("sha256").update(parts.join("\0")).digest("hex").slice(0, 32)}"`;

/** If-None-Match (list, weak or `*`) matches the current tag. */
function notModified(header: string | undefined, etag: string): boolean {
  if (!header) return false;
  return header.split(",").some((t) => {
    const v = t.trim().replace(/^W\//, "");
    return v === "*" || v === etag;
  });
}

/** R2 loops sit at unversioned URLs: cached one day, then revalidated with the ETag (cheap 304), so a replaced archive reaches clients within a day. */
const R2_CACHE = "public, max-age=86400, stale-while-revalidate=604800";
/** Bundled loops live at unversioned paths of the web build: always revalidated (cheap 304). */
const REVALIDATE = "public, no-cache";

const paths = (id: string, px: string, file: string) => [`${id}/${px}/${file}`, `${px}/${file}`];

function companionMedia(deps: CompanionAnimDeps) {
  const canonicalRange = deps.fetchRange ?? r2RangeFetcher(deps,deps.fetchImpl);
  const flatProofs = deps.flatProofs ?? new Map<string,FlatArchiveProof>();
  const flatRange = verifiedFlatRangeFetcher(deps,flatProofs,deps.fetchImpl);
  const fetchRange = (key:string,range:string)=>flatProofs.has(key) ? flatRange(key,range) : canonicalRange(key,range);
  const archiveKeys = deps.archiveKeys ?? COMPANION_ARCHIVE_KEYS;
  const enabled = r2ReadsEnabled(deps);
  const maxDirectories = Math.max(1, deps.maxDirectories ?? 48);
  const maxEntryBytes = Math.max(0, deps.maxEntryCacheBytes ?? 64 * 1024 * 1024);
  const directories = new Map<string, Promise<Map<string, ZipEntry> | null>>();
  const entries = new Map<string, { bytes: Buffer; etag: string }>();
  let entryBytes = 0;

  const notFound = (): Response => new Response(null, { status: 404, headers: { "cache-control": "no-store" } });
  const reply = (c: Context, bytes: Buffer, etag: string, cacheControl: string): Response => {
    if (notModified(c.req.header("if-none-match"), etag))
      return new Response(null, { status: 304, headers: { etag, "cache-control": cacheControl } });
    return new Response(new Uint8Array(bytes), {
      headers: {
        "content-type": "image/webp",
        "content-length": String(bytes.length),
        etag,
        "cache-control": cacheControl,
        "x-content-type-options": "nosniff",
      },
    });
  };

  /** Exactly `length` bytes at `start`, or null. */
  async function readExact(key: string, start: number, length: number): Promise<Buffer | null> {
    if (length <= 0) return null;
    const r = await fetchRange(key, `bytes=${start}-${start + length - 1}`);
    const off = r ? start - r.start : -1;
    return r && off >= 0 && off + length <= r.bytes.length ? r.bytes.subarray(off, off + length) : null;
  }

  async function loadDirectory(key: string): Promise<Map<string, ZipEntry> | null> {
    const tail = await fetchRange(key, `bytes=-${EOCD_SPAN}`);
    if (!tail) return null;
    const eocd = findEocd(tail.bytes);
    if (eocd < 0) return null;
    const count = tail.bytes.readUInt16LE(eocd + 10);
    const size = tail.bytes.readUInt32LE(eocd + 12);
    const offset = tail.bytes.readUInt32LE(eocd + 16);
    if (size > MAX_DIRECTORY_BYTES) return null;
    const inTail = offset - tail.start;
    const cd =
      inTail >= 0 && inTail + size <= eocd
        ? tail.bytes.subarray(inTail, inTail + size)
        : await readExact(key, offset, size);
    return cd ? parseDirectory(cd, count) : null;
  }

  /** Cached central directory of one archive (LRU, failures not kept). */
  function directory(key: string): Promise<Map<string, ZipEntry> | null> {
    let pending = directories.get(key);
    if (pending) directories.delete(key);
    else {
      pending = loadDirectory(key).catch(() => null);
      pending.then((dir) => {
        if (!dir && directories.get(key) === pending) directories.delete(key);
      });
    }
    directories.set(key, pending);
    while (directories.size > maxDirectories) directories.delete(directories.keys().next().value!);
    return pending;
  }

  async function readEntry(key: string, entry: ZipEntry): Promise<Buffer | null> {
    if (entry.uncompSize > MAX_ENTRY_BYTES || entry.compSize > MAX_ENTRY_BYTES) return null;
    const head = await readExact(key, entry.localOffset, 30);
    const start = head ? dataOffset(head) : -1;
    if (start < 0) return null;
    const data = entry.compSize === 0 ? Buffer.alloc(0) : await readExact(key, entry.localOffset + start, entry.compSize);
    return data ? decode(entry, data) : null;
  }

  function remember(cacheKey: string, bytes: Buffer, etag: string): void {
    if (bytes.length > maxEntryBytes) return;
    const previous = entries.get(cacheKey);
    if (previous) {
      entries.delete(cacheKey);
      entryBytes -= previous.bytes.length;
    }
    entries.set(cacheKey, { bytes, etag });
    entryBytes += bytes.length;
    while (entryBytes > maxEntryBytes) {
      const [oldest, value] = entries.entries().next().value!;
      entries.delete(oldest);
      entryBytes -= value.bytes.length;
    }
  }

  // The catalogue is a design contract. Only offer the client the moods indexed on this
  // host at both srcset sizes. Check archive directories lazily, never the entire vault.
  const sizes = ["96", "256"];
  let local = new Set<string>(), refreshAt = 0;
  const unavailable = new Map<string, number>();
  const discovery = new Map<string, Promise<Map<string, ZipEntry> | null>>();
  // Bound directory discovery globally, even when several pickers open at once.
  let lane = Promise.resolve();
  function discover(key: string) {
    if (directories.has(key)) return directory(key);
    if ((unavailable.get(key) ?? 0) > Date.now()) return Promise.resolve(null);
    const pending = discovery.get(key);
    if (pending) return pending;
    const lookup = lane.then(() => directory(key)).then((dir) => {
      if (!dir) unavailable.set(key, Date.now() + 30_000);
      discovery.delete(key);
      return dir;
    });
    discovery.set(key, lookup);
    lane = lookup.then(() => {});
    return lookup;
  }

  async function availability(c: Context) {
    c.header("cache-control", "no-store");
    const ids = c.req.query("ids")?.split(",");
    if (!ids || ids.length > 18 || !ids.every(isCompanionId)) return c.json({}, 400);
    if (Date.now() >= refreshAt) {
      local = new Set();
      for (const root of deps.localRoots) for (const px of sizes) {
        try {
          for (const item of readdirSync(path.join(root, "companions", "anim", px), { withFileTypes: true }))
            if (item.isFile()) local.add(px + "/" + item.name);
        } catch { /* No local build in this root. */ }
      }
      refreshAt = Date.now() + 30_000;
    }
    const result: Record<string, CompanionMood[]> = {};
    const lookups: Promise<void>[] = [];
    for (const id of new Set(ids)) {
      const moods = ANIMATED_COMPANIONS[id];
      const listed = (mood: CompanionMood, dir?: Map<string, ZipEntry> | null) => {
        const file = `${id}-${mood}.webp`;
        return sizes.every(px => local.has(px + "/" + file) || entries.has(px + "/" + file) ||
          paths(id, px, file).some(name => dir?.has(name)));
      };
      result[id] = moods.filter(mood => listed(mood));
      const key = archiveKeys[id];
      if (enabled && key && result[id].length < moods.length) {
        lookups.push(discover(key).then(dir => {
          if (dir) result[id] = moods.filter(mood => listed(mood, dir));
        }));
      }
    }
    // Slow or unavailable R2 must never hide healthy local loops. Outstanding
    // lookups continue filling the shared directory cache for the next request.
    if (lookups.length) {
      let timeout: ReturnType<typeof setTimeout>;
      const deadline = new Promise<void>(resolve => { timeout = setTimeout(resolve, 2_000); });
      await Promise.race([Promise.all(lookups), deadline]);
      clearTimeout(timeout!);
    }
    return c.json(result);
  }

  const image = async (c: Context): Promise<Response> => {
    const { px } = c.req.param();
    const parsed = parseCompanionAnim(px, c.req.param("file") ?? "");
    if (!parsed) return notFound();
    const file = `${parsed.id}-${parsed.mood}.webp`;
    for (const root of deps.localRoots) {
      const local = path.join(root, "companions", "anim", parsed.px, file);
      if (existsSync(local)) {
        try {
          const bytes = readFileSync(local);
          return reply(c, bytes, etagOf("local", createHash("sha256").update(bytes).digest("hex")), REVALIDATE);
        } catch {
          return notFound();
        }
      }
    }
    if (!enabled) return notFound();
    const cacheKey = `${parsed.px}/${file}`;
    const hit = entries.get(cacheKey);
    if (hit) {
      entries.delete(cacheKey);
      entries.set(cacheKey, hit);
      return reply(c, hit.bytes, hit.etag, R2_CACHE);
    }
    const key = archiveKeys[parsed.id];
    if (!key) return notFound();
    const dir = await directory(key);
    if (!dir) return notFound();
    for (const name of paths(parsed.id, parsed.px, file)) {
      const entry = dir.get(name);
      if (!entry) continue;
      // The archive key carries its SHA-256: key + entry path + CRC + size identify the loop without reading it.
      const etag = etagOf(key, name, entry.crc, entry.uncompSize);
      if (notModified(c.req.header("if-none-match"), etag))
        return new Response(null, { status: 304, headers: { etag, "cache-control": R2_CACHE } });
      const bytes = await readEntry(key, entry);
      if (!bytes || !isWebp(bytes)) continue;
      remember(cacheKey, bytes, etag);
      return reply(c, bytes, etag, R2_CACHE);
    }
    return notFound();
  };
  return { image, availability };
}

export function createCompanionAnimHandler(deps: CompanionAnimDeps) {
  return companionMedia(deps).image;
}

function defaultDeps(): CompanionAnimDeps {
  const scope=companionReadScope(process.env,{bucket:config.companionsR2Bucket,account:config.cloudflareAccountId,token:config.cloudflareApiToken});
  return {
    ...scope,
    flatProofs: loadFlatProof(config.companionsR2FlatProofFile,scope),
    localRoots: [config.webDist, path.join(ROOT, "web", "public")],
  };
}

/** GET /companions/anim/:px/:file — bundled loop first, then the R2 vault; 404 (still picture) otherwise. */
export function registerCompanionAnimRoute(app: Hono, deps?: CompanionAnimDeps): void {
  const media = companionMedia(deps ?? defaultDeps());
  app.get("/companions/animations.json", media.availability);
  app.get("/companions/anim/:px/:file", media.image);
}
