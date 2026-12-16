import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { setImmediate as flush } from "node:timers/promises";
import sharp from "sharp";
import { createReading, type ReadingSource } from "../src/relay-reading-core.js";
import { changedRegions, previewSpokenTarget, spokenTarget, visualGrid } from "../src/relay-scene.js";
import { describeScreen, localVisionConfig } from "../src/relay-vision.js";

const words = [{ text: "Réglages", x: 1, y: 1, w: 40, h: 12 }];
const fixture = (owner: string, describe: ReadingSource["describe"]) => {
  const events: Record<string, any>[] = [];
  const f = { now: 0, seq: 1, data: "a", allowed: true, session: {}, view: {}, enabled: true };
  const reader = createReading({
    owner, now: () => f.now, allowed: () => f.allowed, scope: () => f,
    frame: () => ({ at: f.now, seq: f.seq, data: f.data, width: 100, height: 100 }),
    read: async () => ({ words, grid: new Uint8Array(768).fill(f.seq * 30) }),
    send: e => events.push(e), visionAvailable: () => f.enabled, describe,
  });
  reader.message({ op: "probe", bot: "b" });
  const id = events.at(-1)!.id;
  reader.message({ op: "start", id });
  const enable = (enabled = true) => reader.message({ op: "vision", id, enabled });
  const next = async (ms = 3100) => { f.now += ms; await reader.tick(); await flush(); };
  return { f, reader, id, events, enable, next };
};

test("scene grid distinguishes visual regions without relying on OCR text", () => {
  const raw = new Uint8Array(64 * 48);
  const a = visualGrid(raw, 64, 48);
  raw.fill(255, 0, 8);
  const b = visualGrid(raw, 64, 48);
  assert.equal(changedRegions(a, a), 0);
  assert.equal(changedRegions(a, b), 1);
  assert.equal(changedRegions(a, visualGrid(raw.fill(255), 64, 48)), 48);
  assert.equal(spokenTarget([...words, ...words], "Réglages"), undefined);
});

test("ambiguous or truncated views prevent guessing, a unique visible reference remains searchable", () => {
  const all = [...words, { text: "Projet" }, { text: "Projet" }, { text: "742" }];
  assert.equal(spokenTarget(all, "Dans Réglages, entoure Projet"), undefined);
  assert.equal(spokenTarget(all, "cherche le 742"), "742");
  assert.equal(spokenTarget([...words, ...Array(199).fill({ text: "X" })], "reglages"), undefined);
  assert.equal(spokenTarget(all, "indique réglages"), "Réglages");
});

test("a word heard while the picture changed is not replayed on the next identical picture", async () => {
  const { reader, f, events, next, enable } = fixture("user-stale", async () => "Bureau");
  try {
    await next();
    f.data = "other";
    previewSpokenTarget("user-stale", "b", "Entoure Réglages");
    f.data = "a";
    f.seq++;
    enable();
    await next();
    assert.equal(events.at(-1)?.scene.description, "Bureau");
    assert.equal(events.at(-1)?.scene.target, undefined);
  } finally { reader.close(); }
});

test("progressive screen lookup is scoped to the owner, bot, pixels and admitted view", async () => {
  const { reader, f, events, next } = fixture("user-a", undefined);
  try {
    await next();
    const length = events.length;
    previewSpokenTarget("other", "b", "Réglages");
    previewSpokenTarget("user-a", "other", "Réglages");
    assert.equal(events.length, length);
    previewSpokenTarget("user-a", "b", "Une phrase privée avec reglages");
    assert.equal(events.at(-1)?.scene.target, "Réglages");
    assert.ok(!JSON.stringify(events).includes("privée"));
    f.view = {};
    previewSpokenTarget("user-a", "b", "");
    assert.equal(events.length, length + 1);
    await next(); assert.equal(reader.active(), false);
  } finally { reader.close(); }
});

test("an extra opt-in starts descriptions, throttles changes and never reuses a stale result", async () => {
  let calls = 0;
  const { reader, f, events, next, enable } = fixture("user-b", async (_, regions) => { calls++; return "Areas " + regions; });
  try {
    await next();
    reader.message({ op: "vision", id: "another", enabled: true }); await next();
    assert.equal(calls, 0);
    enable(); await next(); assert.equal(events.at(-1)?.scene.description, "Areas 0");
    await next(1300); assert.equal(calls, 1);
    f.data = "b"; f.seq++;
    await next(1300); assert.equal(calls, 1); assert.equal(events.at(-1)?.scene.description, undefined);
    await next(1300); assert.equal(calls, 2); assert.equal(events.at(-1)?.scene.description, "Areas 48");
    enable(false); f.data = "c"; f.seq++; await next(); assert.equal(calls, 2);
    f.now = 90_000; await next(); assert.equal(reader.active(), false);
  } finally { reader.close(); }
});

test("a stopped, replaced or revoked view discards an outstanding local model result", async () => {
  for (const reason of ["stop", "off", "view", "changed", "logout", "expired"]) {
    let finish!: (value: string) => void, signal!: AbortSignal;
    const { reader, f, events, next, enable } = fixture("user-c", async (_, __, s) => {
      signal = s;
      return new Promise<string>(resolve => { finish = resolve; });
    });
    try {
      enable(); await next();
      if (reason === "stop") reader.message({ op: "stop" });
      if (reason === "off") enable(false);
      if (reason === "view") f.view = {};
      if (reason === "changed") { f.data = "changed"; f.seq++; }
      if (reason === "logout") f.allowed = false;
      if (reason === "expired") f.now = 90_000;
      await next();
      if (reason !== "changed") assert.equal(signal.aborted, true, reason);
      finish("old caption"); await flush();
      assert.equal(JSON.stringify(events).includes("old caption"), false, reason);
    } finally { reader.close(); }
  }
});

test("vision failure leaves the reader usable and does not retry without permission", async () => {
  let calls = 0;
  const { reader, events, next, enable } = fixture("user-d", async () => { calls++; throw Error("unavailable"); });
  try {
    enable(); await next(); await next();
    assert.equal(events.at(-1)?.error, true); assert.equal(reader.active(), true); assert.equal(calls, 1);
  } finally { reader.close(); }
});

test("native multimodal adapter sends a single sanitized image to loopback with no tools or keys and refuses redirects", async t => {
  const original = { model: process.env.SKLUBOT_RELAY_VISION_MODEL, port: process.env.SKLUBOT_RELAY_VISION_PORT };
  let requests = 0, redirect = false;
  const wire: any[] = [];
  const server = createServer(async (req, res) => {
    requests++;
    let src = ""; for await (const chunk of req) src += chunk;
    wire.push({ url: req.url, body: JSON.parse(src), auth: req.headers.authorization });
    if (redirect) { res.writeHead(307, { location: "/refused" }); res.end(); return; }
    res.writeHead(200, { "content-type": "text/event-stream" });
    res.end('data: {"choices":[{"delta":{"content":"Un écran clair."},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n');
  });
  t.after(() => {
    server.closeAllConnections(); server.close();
    if (original.model === undefined) delete process.env.SKLUBOT_RELAY_VISION_MODEL; else process.env.SKLUBOT_RELAY_VISION_MODEL = original.model;
    if (original.port === undefined) delete process.env.SKLUBOT_RELAY_VISION_PORT; else process.env.SKLUBOT_RELAY_VISION_PORT = original.port;
  });
  server.listen(0, "127.0.0.1"); await once(server, "listening");
  const addr = server.address(); assert.ok(addr && typeof addr !== "string");
  process.env.SKLUBOT_RELAY_VISION_PORT = String(addr.port);
  process.env.SKLUBOT_RELAY_VISION_MODEL = "http://example.invalid";
  assert.equal(localVisionConfig(), null);
  process.env.SKLUBOT_RELAY_VISION_MODEL = "test-vision";
  const jpeg = await sharp({ create: { width: 960, height: 480, channels: 3, background: "white" } }).withMetadata().jpeg().toBuffer();
  const pic = { width: 960, height: 480, seq: 1, at: 0, data: jpeg.toString("base64") };
  const ask = (admitted = true) => describeScreen(pic, 0, "fr", new AbortController().signal, () => admitted);
  await assert.rejects(ask(false)); assert.equal(requests, 0);
  assert.equal(await ask(), "Un écran clair.");
  const m = wire[0];
  assert.equal(m.auth, undefined); assert.equal(m.body.tools, undefined);
  assert.equal(m.url, "/v1/chat/completions"); assert.equal(m.body.messages.length, 2);
  const img = m.body.messages[1].content.find((x: any) => x.type === "image_url");
  const meta = await sharp(Buffer.from(img.image_url.url.split(",")[1], "base64")).metadata();
  assert.equal(meta.width, 896); assert.equal(meta.exif, undefined);
  redirect = true; await assert.rejects(ask()); assert.equal(requests, 2);
});
