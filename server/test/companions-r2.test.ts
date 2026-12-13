import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { deflateRawSync } from "node:zlib";
import { Hono } from "hono";
import { createCompanionAnimHandler, parseCompanionAnim, zipEntryBytes, type CompanionAnimDeps } from "../src/companions-r2.js";

const webp = (label: string): Buffer => Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WEBP"), Buffer.from(label)]);

/** Minimal zip writer (stored by default, deflate on request); CRCs are zero — the reader does not use them. */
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

function appWith(deps: Partial<CompanionAnimDeps>) {
  const app = new Hono();
  app.get(
    "/companions/anim/:px/:file",
    createCompanionAnimHandler({ bucket: "sklubot-assets", account: "a".repeat(32), token: "tok", localRoots: [], ...deps }),
  );
  return app;
}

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

test("bundled loop is served from disk without touching R2", async () => {
  const root = mkdtempSync(path.join(tmpdir(), "sklubot-anim-"));
  const dir = path.join(root, "companions", "anim", "96");
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, "boule-violet-idle.webp"), webp("local"));
  let fetches = 0;
  const app = appWith({
    localRoots: [root],
    fetchZip: async () => {
      fetches++;
      return null;
    },
  });
  const res = await app.request("/companions/anim/96/boule-violet-idle.webp");
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("content-type"), "image/webp");
  assert.equal((await res.text()).slice(12), "local");
  assert.equal(fetches, 0);
});

test("R2 fallback extracts from the companion archive (nested and flat layouts), then serves from cache", async () => {
  const nested = zipOf([["lune-nuit/256/lune-nuit-wave.webp", webp("nested")]]);
  const flat = zipOf([["96/lune-nuit-wave.webp", webp("flat")]]);
  for (const [zip, px, label] of [
    [nested, "256", "nested"],
    [flat, "96", "flat"],
  ] as const) {
    let fetches = 0;
    const app = appWith({
      archiveKeys: { "lune-nuit": "originals/fin03/sha256/x/y-lune.zip" },
      fetchZip: async (key) => {
        fetches++;
        assert.equal(key, "originals/fin03/sha256/x/y-lune.zip");
        return zip;
      },
    });
    const url = `/companions/anim/${px}/lune-nuit-wave.webp`;
    const first = await app.request(url);
    assert.equal(first.status, 200, label);
    assert.equal((await first.text()).slice(12), label);
    const second = await app.request(url);
    assert.equal(second.status, 200);
    assert.equal(fetches, 1, `${label}: second request served from the entry cache`);
  }
});

test("unavailable loop answers 404 (still picture fallback): disabled, R2 down, bad bytes, unknown mood", async () => {
  const disabled = appWith({
    token: "",
    archiveKeys: { "lune-nuit": "k.zip" },
    fetchZip: async () => {
      throw new Error("must not be called");
    },
  });
  assert.equal((await disabled.request("/companions/anim/96/lune-nuit-wave.webp")).status, 404);

  const down = appWith({ archiveKeys: { "lune-nuit": "k.zip" }, fetchZip: async () => null });
  assert.equal((await down.request("/companions/anim/96/lune-nuit-wave.webp")).status, 404);

  const badBytes = zipOf([["lune-nuit/96/lune-nuit-wave.webp", Buffer.from("not a webp at all")]]);
  const bad = appWith({ archiveKeys: { "lune-nuit": "k.zip" }, fetchZip: async () => badBytes });
  assert.equal((await bad.request("/companions/anim/96/lune-nuit-wave.webp")).status, 404);

  let fetches = 0;
  const unknownMood = appWith({
    archiveKeys: { "lune-nuit": "k.zip" },
    fetchZip: async () => {
      fetches++;
      return badBytes;
    },
  });
  assert.equal((await unknownMood.request("/companions/anim/96/lune-nuit-nope.webp")).status, 404);
  assert.equal(fetches, 0);
});
