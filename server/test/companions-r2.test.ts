import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { deflateRawSync } from "node:zlib";
import { Hono } from "hono";
import {
  createCompanionAnimHandler,
  parseCompanionAnim,
  r2RangeFetcher,
  registerCompanionAnimRoute,
  zipEntryBytes,
  type CompanionAnimDeps,
  type RangeRead,
} from "../src/companions-r2.js";

const webp = (label: string): Buffer => Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WEBP"), Buffer.from(label)]);

/** Minimal zip writer (stored by default, deflate on request); CRCs are zero — the reader does not check them. */
function zipOf(entries: [name: string, data: Buffer, method?: number][]): Buffer {
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [name, raw, method = 0] of entries) {
    const data = method === 8 ? deflateRawSync(raw) : raw;
    const nameB = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameB.length, 26);
    parts.push(local, nameB, data);
    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0);
    cen.writeUInt16LE(20, 4);
    cen.writeUInt16LE(20, 6);
    cen.writeUInt16LE(method, 10);
    cen.writeUInt32LE(data.length, 20);
    cen.writeUInt32LE(raw.length, 24);
    cen.writeUInt16LE(nameB.length, 28);
    cen.writeUInt32LE(offset, 42);
    central.push(cen, nameB);
    offset += 30 + nameB.length + data.length;
  }
  const cdStart = offset;
  const cd = Buffer.concat(central);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(cdStart, 16);
  return Buffer.concat([...parts, cd, eocd]);
}

/** Mock R2 answering Range like the object API (206 slices); records every range and the bytes it sent. */
function rangeServer(archives: Record<string, Buffer>) {
  const log = { ranges: [] as string[], bytes: 0 };
  const fetchRange = async (key: string, range: string): Promise<RangeRead | null> => {
    const zip = archives[key];
    if (!zip) return null;
    log.ranges.push(`${key} ${range}`);
    const suffix = /^bytes=-(\d+)$/.exec(range);
    const span = /^bytes=(\d+)-(\d+)$/.exec(range);
    const start = suffix ? Math.max(0, zip.length - Number(suffix[1])) : span ? Number(span[1]) : -1;
    const end = suffix ? zip.length - 1 : span ? Math.min(zip.length - 1, Number(span[2])) : -1;
    if (start < 0 || start > end) return null;
    const bytes = zip.subarray(start, end + 1);
    log.bytes += bytes.length;
    return { bytes, start, total: zip.length };
  };
  return { fetchRange, log };
}

function appWith(deps: Partial<CompanionAnimDeps>) {
  const app = new Hono();
  app.get(
    "/companions/anim/:px/:file",
    createCompanionAnimHandler({ bucket: "sklubot-assets", account: "a".repeat(32), token: "tok", localRoots: [], ...deps }),
  );
  return app;
}

const R2_CACHE = "public, max-age=86400, stale-while-revalidate=604800";

test("the picker requests only local moods with both resolutions, without a vault", async t => {
  const root = mkdtempSync(path.join(tmpdir(), "sklubot-animation-index-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const px of ["96", "256"]) {
    const dir = path.join(root, "companions", "anim", px);
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, "coeur-menthe-idle.webp"), webp("local"));
    if (px === "96") writeFileSync(path.join(dir, "coeur-menthe-joy.webp"), webp("partial"));
  }
  const app = new Hono();
  let fetches = 0;
  registerCompanionAnimRoute(app, { localRoots: [root], account: "", bucket: "private", token: "",
    fetchRange: async () => { fetches++; return null; } });
  const url = "/companions/animations.json?ids=";
  const res = await app.request(url + "coeur-menthe,boule-menthe,coeur-menthe");
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.deepEqual(await res.json(), { "coeur-menthe": ["idle"], "boule-menthe": [] });
  for (const invalid of ["", "coeur-menthe,other", "__proto__", "../", Array(19).fill("boule-menthe").join(",")])
    assert.equal((await app.request(url + invalid)).status, 400);
  assert.equal((await app.request("/companions/anim/96/boule-menthe-idle.webp")).status, 404);
  assert.equal(fetches, 0);
});

test("availability reflects the real archive index and shares it with the image route", async () => {
  const key = "private.zip";
  const zip = zipOf([["lune-nuit/96/lune-nuit-wave.webp", webp("small")], ["256/lune-nuit-wave.webp", webp("big"), 8]]);
  const { fetchRange, log } = rangeServer({ [key]: zip });
  const app = new Hono();
  registerCompanionAnimRoute(app, { localRoots: [], account: "private", bucket: "private", token: "private",
    fetchRange, archiveKeys: { "lune-nuit": key, "boule-menthe": key } });
  const url = "/companions/animations.json?ids=lune-nuit,boule-menthe";
  const results = await Promise.all([app.request(url), app.request(url)]);
  for (const res of results) assert.deepEqual(await res.json(), { "lune-nuit": ["wave"], "boule-menthe": [] });
  assert.equal(log.ranges.length, 1, "one central directory, no image download");
  assert.equal((await app.request("/companions/anim/96/lune-nuit-wave.webp")).status, 200);
  assert.equal(log.ranges.filter(range => range.includes("bytes=-")).length, 1);
});

test("slow R2 cannot suppress bundled loops, a later lookup reuses the completed index", async t => {
  const root = mkdtempSync(path.join(tmpdir(), "sklubot-animation-slow-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const px of ["96", "256"]) {
    const dir = path.join(root, "companions", "anim", px);
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, "coeur-menthe-idle.webp"), webp("local"));
  }
  const zip = zipOf([["96/lune-nuit-wave.webp", webp("small")], ["256/lune-nuit-wave.webp", webp("large")]]);
  const { promise, resolve } = Promise.withResolvers<RangeRead>();
  const app = new Hono();
  let reads = 0;
  registerCompanionAnimRoute(app, { localRoots: [root], account: "private", bucket: "private", token: "private",
    fetchRange: async () => { reads++; return promise; }, archiveKeys: { "lune-nuit": "private.zip" } });
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const url = "/companions/animations.json?ids=coeur-menthe,lune-nuit";
  const response = app.request(url);
  t.mock.timers.tick(2_000);
  assert.deepEqual(await (await response).json(), { "coeur-menthe": ["idle"], "lune-nuit": [] });
  resolve({ bytes: zip, start: 0, total: zip.length });
  assert.deepEqual(await (await app.request(url)).json(), { "coeur-menthe": ["idle"], "lune-nuit": ["wave"] });
  assert.equal(reads, 1);
});

test("a missing archive is not announced, shares a short discovery cooldown, and a direct retry can recover", async () => {
  const key = "private.zip";
  const zip = zipOf([["96/lune-nuit-idle.webp", webp("small")], ["256/lune-nuit-idle.webp", webp("large")]]);
  const { fetchRange } = rangeServer({ [key]: zip });
  let reads = 0;
  const app = new Hono();
  registerCompanionAnimRoute(app, { localRoots: [], account: "private", bucket: "private", token: "private",
    fetchRange: async (k, r) => ++reads === 1 ? null : fetchRange(k, r), archiveKeys: { "lune-nuit": key } });
  const url = "/companions/animations.json?ids=lune-nuit";
  for (let i = 0; i < 2; i++) assert.deepEqual(await (await app.request(url)).json(), { "lune-nuit": [] });
  assert.equal(reads, 1);
  assert.equal((await app.request("/companions/anim/96/lune-nuit-idle.webp")).status, 200);
  assert.deepEqual(await (await app.request(url)).json(), { "lune-nuit": ["idle"] });
});

test("parseCompanionAnim: closed catalogues only", () => {
  assert.deepEqual(parseCompanionAnim("96", "boule-violet-idle.webp"), { id: "boule-violet", mood: "idle", px: "96" });
  assert.deepEqual(parseCompanionAnim("256", "coeur-menthe-talk_happy.webp"), { id: "coeur-menthe", mood: "talk_happy", px: "256" });
  assert.equal(parseCompanionAnim("128", "boule-violet-idle.webp"), null);
  assert.equal(parseCompanionAnim("96", "boule-violet-nope.webp"), null);
  assert.equal(parseCompanionAnim("96", "inconnu-violet-idle.webp"), null);
  assert.equal(parseCompanionAnim("96", "../../secret.webp"), null);
  assert.equal(parseCompanionAnim("96", "boule-violet-idle.png"), null);
});

test("zipEntryBytes: stored and deflated entries, missing entry", () => {
  const zip = zipOf([
    ["lune-nuit/96/lune-nuit-idle.webp", webp("stored")],
    ["lune-nuit/256/lune-nuit-idle.webp", webp("deflated"), 8],
  ]);
  assert.equal(zipEntryBytes(zip, "lune-nuit/96/lune-nuit-idle.webp")?.toString("utf8", 12), "stored");
  assert.equal(zipEntryBytes(zip, "lune-nuit/256/lune-nuit-idle.webp")?.toString("utf8", 12), "deflated");
  assert.equal(zipEntryBytes(zip, "nope.webp"), null);
});

test("bundled loop is served from disk without touching R2, with an ETag and a 304 on If-None-Match", async () => {
  const root = mkdtempSync(path.join(tmpdir(), "sklubot-anim-"));
  const dir = path.join(root, "companions", "anim", "96");
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, "boule-violet-idle.webp"), webp("local"));
  let fetches = 0;
  const app = appWith({
    localRoots: [root],
    fetchRange: async () => {
      fetches++;
      return null;
    },
  });
  const res = await app.request("/companions/anim/96/boule-violet-idle.webp");
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("content-type"), "image/webp");
  assert.equal(res.headers.get("cache-control"), "public, no-cache", "unversioned bundled path: revalidated, not immutable");
  const etag = res.headers.get("etag");
  assert.match(etag ?? "", /^"[0-9a-f]{32}"$/);
  assert.equal((await res.text()).slice(12), "local");
  const again = await app.request("/companions/anim/96/boule-violet-idle.webp", { headers: { "if-none-match": `W/"x", ${etag}` } });
  assert.equal(again.status, 304);
  assert.equal(again.headers.get("etag"), etag);
  assert.equal((await again.arrayBuffer()).byteLength, 0);
  writeFileSync(path.join(dir, "boule-violet-idle.webp"), webp("changed"));
  const changed = await app.request("/companions/anim/96/boule-violet-idle.webp", { headers: { "if-none-match": etag! } });
  assert.equal(changed.status, 200, "new bytes, new ETag");
  assert.notEqual(changed.headers.get("etag"), etag);
  assert.equal(fetches, 0);
});

test("R2 fallback reads only the central directory and the entry by Range (nested and flat layouts), then serves from cache", async () => {
  const filler = Buffer.alloc(2 * 1024 * 1024, 7); // stands for the other loops of a ~100 MB archive
  const nested = zipOf([["lune-nuit/other.bin", filler], ["lune-nuit/256/lune-nuit-wave.webp", webp("nested"), 8]]);
  const flat = zipOf([["96/lune-nuit-wave.webp", webp("flat")], ["96/filler.bin", filler]]);
  for (const [zip, px, label] of [
    [nested, "256", "nested"],
    [flat, "96", "flat"],
  ] as const) {
    const key = "originals/fin03/sha256/x/y-lune.zip";
    const { fetchRange, log } = rangeServer({ [key]: zip });
    const app = appWith({ archiveKeys: { "lune-nuit": key }, fetchRange });
    const url = `/companions/anim/${px}/lune-nuit-wave.webp`;
    const first = await app.request(url);
    assert.equal(first.status, 200, label);
    assert.equal(first.headers.get("cache-control"), R2_CACHE);
    assert.equal(first.headers.get("content-type"), "image/webp");
    assert.match(first.headers.get("etag") ?? "", /^"[0-9a-f]{32}"$/);
    assert.equal((await first.text()).slice(12), label);
    assert.ok(log.bytes < 100 * 1024, `${label}: ${log.bytes} bytes read, not the ${zip.length}-byte archive`);
    assert.equal(log.ranges[0], `${key} bytes=-65557`, "first read is the archive tail (end of central directory)");
    assert.ok(log.ranges.every((r) => /bytes=(-\d+|\d+-\d+)$/.test(r)), "only bounded ranges");
    const reads = log.ranges.length;
    const second = await app.request(url);
    assert.equal(second.status, 200);
    assert.equal(second.headers.get("etag"), first.headers.get("etag"));
    assert.equal(log.ranges.length, reads, `${label}: second request served from the entry cache`);
  }
});

test("R2: 304 on If-None-Match, from the entry cache and from the directory alone after eviction", async () => {
  const key = "originals/fin03/sha256/x/y-lune.zip";
  const zip = zipOf([
    ["lune-nuit/96/lune-nuit-wave.webp", webp("wave")],
    ["lune-nuit/96/lune-nuit-idle.webp", webp("idle")],
  ]);
  const { fetchRange, log } = rangeServer({ [key]: zip });
  const app = appWith({ archiveKeys: { "lune-nuit": key }, fetchRange, maxEntryCacheBytes: 20 });
  const first = await app.request("/companions/anim/96/lune-nuit-wave.webp");
  const etag = first.headers.get("etag")!;
  const cached = await app.request("/companions/anim/96/lune-nuit-wave.webp", { headers: { "if-none-match": etag } });
  assert.equal(cached.status, 304);
  assert.equal(cached.headers.get("cache-control"), R2_CACHE);
  assert.equal(cached.headers.get("etag"), etag);
  await app.request("/companions/anim/96/lune-nuit-idle.webp"); // evicts "wave" (20-byte cap)
  const before = log.ranges.length;
  const revalidated = await app.request("/companions/anim/96/lune-nuit-wave.webp", { headers: { "if-none-match": etag } });
  assert.equal(revalidated.status, 304);
  assert.equal(log.ranges.length, before, "304 answered from the cached directory, no entry download");
  const other = await app.request("/companions/anim/96/lune-nuit-idle.webp", { headers: { "if-none-match": etag } });
  assert.equal(other.status, 200, "another loop has another ETag");
  assert.notEqual(other.headers.get("etag"), etag);
});

test("R2 caches are bounded: decoded loops by bytes, central directories by count", async () => {
  const zipA = zipOf([
    ["lune-nuit/96/lune-nuit-wave.webp", webp("a-wave")],
    ["lune-nuit/96/lune-nuit-idle.webp", webp("a-idle")],
  ]);
  const zipB = zipOf([["boule-violet/96/boule-violet-wave.webp", webp("b-wave")]]);
  const { fetchRange, log } = rangeServer({ "a.zip": zipA, "b.zip": zipB });
  const app = appWith({
    archiveKeys: { "lune-nuit": "a.zip", "boule-violet": "b.zip" },
    fetchRange,
    maxDirectories: 1,
    maxEntryCacheBytes: webp("a-wave").length, // room for one loop
  });
  const tails = () => log.ranges.filter((r) => r.endsWith("bytes=-65557")).length;
  await app.request("/companions/anim/96/lune-nuit-wave.webp");
  await app.request("/companions/anim/96/lune-nuit-idle.webp");
  assert.equal(tails(), 1, "same archive: directory read once");
  const reads = log.ranges.length;
  await app.request("/companions/anim/96/lune-nuit-wave.webp");
  assert.ok(log.ranges.length > reads, "wave was evicted by idle: read again");
  await app.request("/companions/anim/96/boule-violet-wave.webp");
  assert.equal(tails(), 2);
  const res = await app.request("/companions/anim/96/lune-nuit-idle.webp");
  assert.equal(res.status, 200);
  assert.equal(tails(), 3, "directory of a.zip was evicted (one directory kept)");
});

test("r2RangeFetcher: Range header, 206 slice, whole-object fallback kept once, failures → null, no secret leaked", async () => {
  const calls: { url: string; headers: Record<string, string> }[] = [];
  let mode: "partial" | "whole" | "error" | "throw" = "partial";
  const body = Buffer.from("0123456789");
  const fakeFetch = (async (url: string, init: { headers: Record<string, string> }) => {
    calls.push({ url, headers: init.headers });
    if (mode === "throw") throw new Error("network");
    if (mode === "error") return new Response("denied", { status: 403 });
    if (mode === "whole") return new Response(new Uint8Array(body), { status: 200 });
    return new Response(new Uint8Array(body.subarray(2, 5)), { status: 206, headers: { "content-range": "bytes 2-4/10" } });
  }) as unknown as typeof fetch;
  const read = r2RangeFetcher({ account: "acc", bucket: "bkt", token: "secret-token" }, fakeFetch);
  const partial = await read("k1.zip", "bytes=2-4");
  assert.deepEqual(partial && { s: partial.bytes.toString(), start: partial.start, total: partial.total }, { s: "234", start: 2, total: 10 });
  assert.equal(calls[0].headers.Range, "bytes=2-4");
  assert.equal(calls[0].headers.Authorization, "Bearer secret-token");
  assert.equal(calls[0].url, "https://api.cloudflare.com/client/v4/accounts/acc/r2/buckets/bkt/objects/k1.zip");
  assert.ok(!calls[0].url.includes("secret-token"), "token only in the Authorization header");

  mode = "whole";
  const whole = await read("k2.zip", "bytes=-4");
  assert.equal(whole?.bytes.length, 10);
  assert.equal(whole?.start, 0);
  const n = calls.length;
  assert.equal((await read("k2.zip", "bytes=3-5"))?.bytes.length, 10, "range ignored: archive kept, not downloaded again");
  assert.equal(calls.length, n);

  mode = "error";
  assert.equal(await read("k3.zip", "bytes=0-1"), null);
  mode = "throw";
  assert.equal(await read("k4.zip", "bytes=0-1"), null);
});

test("whole-object answers (Range ignored) still extract the right loop", async () => {
  const zip = zipOf([["lune-nuit/96/lune-nuit-wave.webp", webp("whole"), 8]]);
  const app = appWith({
    archiveKeys: { "lune-nuit": "k.zip" },
    fetchRange: async () => ({ bytes: zip, start: 0, total: zip.length }),
  });
  const res = await app.request("/companions/anim/96/lune-nuit-wave.webp");
  assert.equal(res.status, 200);
  assert.equal((await res.text()).slice(12), "whole");
});

test("unavailable loop answers a non-cacheable 404 (still picture fallback): keys absent, R2 down, bad bytes, unknown mood", async () => {
  const notCacheable = (res: Response) => {
    assert.equal(res.status, 404);
    assert.equal(res.headers.get("cache-control"), "no-store");
    assert.equal(res.headers.get("etag"), null);
  };
  for (const missing of [{ token: "" }, { account: "" }]) {
    const disabled = appWith({
      ...missing,
      archiveKeys: { "lune-nuit": "k.zip" },
      fetchRange: async () => {
        throw new Error("must not be called");
      },
    });
    notCacheable(await disabled.request("/companions/anim/96/lune-nuit-wave.webp"));
  }

  let downCalls = 0;
  const down = appWith({
    archiveKeys: { "lune-nuit": "k.zip" },
    fetchRange: async () => {
      downCalls++;
      return null;
    },
  });
  notCacheable(await down.request("/companions/anim/96/lune-nuit-wave.webp"));
  notCacheable(await down.request("/companions/anim/96/lune-nuit-wave.webp"));
  assert.equal(downCalls, 2, "a failed directory read is not cached: retried");

  const badBytes = zipOf([["lune-nuit/96/lune-nuit-wave.webp", Buffer.from("not a webp at all")]]);
  const bad = appWith({ archiveKeys: { "lune-nuit": "k.zip" }, fetchRange: rangeServer({ "k.zip": badBytes }).fetchRange });
  notCacheable(await bad.request("/companions/anim/96/lune-nuit-wave.webp"));

  const notZip = appWith({ archiveKeys: { "lune-nuit": "k.zip" }, fetchRange: rangeServer({ "k.zip": Buffer.from("plain text") }).fetchRange });
  notCacheable(await notZip.request("/companions/anim/96/lune-nuit-wave.webp"));

  const { fetchRange, log } = rangeServer({ "k.zip": badBytes });
  const unknownMood = appWith({ archiveKeys: { "lune-nuit": "k.zip" }, fetchRange });
  notCacheable(await unknownMood.request("/companions/anim/96/lune-nuit-nope.webp"));
  const noArchive = appWith({ archiveKeys: {}, fetchRange });
  notCacheable(await noArchive.request("/companions/anim/96/lune-nuit-wave.webp"));
  assert.equal(log.ranges.length, 0);
});

test("preproduction combines the read-only mirror and build, always preferring bundled media", async t => {
  const root = mkdtempSync(path.join(tmpdir(), "companion-mirror-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const roots = ["dist", "public"].map(name => path.join(root, name));
  for (const [index, base] of roots.entries()) {
    for (const px of ["96", "256"]) {
      const dir = path.join(base, "companions", "anim", px);
      mkdirSync(dir, { recursive: true });
      writeFileSync(path.join(dir, "coeur-menthe-idle.webp"), webp(index ? "shadow" : "bundled"));
      if (index) writeFileSync(path.join(dir, "poire-charbon-wave.webp"), webp("restored"));
    }
  }
  const app = new Hono();
  registerCompanionAnimRoute(app, { localRoots: roots, bucket: "", account: "", token: "" });
  const result = await app.request("/companions/animations.json?ids=poire-charbon,coeur-menthe");
  assert.deepEqual(await result.json(), { "poire-charbon": ["wave"], "coeur-menthe": ["idle"] });
  for (const px of ["96","256"]) {
    for (const [name, source] of [["coeur-menthe-idle", "bundled"], ["poire-charbon-wave", "restored"]]) {
      const url = "/companions/anim/" + px + "/" + name + ".webp";
      const r = await app.request(url);
      assert.deepEqual(Buffer.from(await r.arrayBuffer()), webp(source));
      assert.equal((await app.request(url, {headers: {"if-none-match":r.headers.get("etag")!}})).status,304);
    }
  }
});
