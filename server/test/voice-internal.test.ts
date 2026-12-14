import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "voice-internal-"));
process.env.SESSION_SECRET = "voice-test-secret-that-is-long-enough";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.PUBLIC_URL = "https://voice.example";
process.env.VOICE_POCKET = "1";
process.env.VOICE_POCKET_API_KEY = "internal-test-key-for-pocket-32-characters";
for (const k of ["OPEN_SIGNUP", "ALLOWED_EMAILS", "SETUP_CODE", "HOSTED_MODE", "OPENAI_API_KEY", "VOICE_STT_URL", "VOICE_TTS_URL", "VOICE_LOCAL"]) delete process.env[k];

const clones = new Map<string, { owner: string; name: string }>();
const seen: { path: string; body: Record<string, any>; authorization?: string }[] = [];
let streamsClosed = 0;
let badHeader = false;
const pcm = Buffer.alloc(2400, 0x11);
function wav() {
  const h = Buffer.alloc(44);
  h.write("RIFF"); h.writeUInt32LE(36 + pcm.length, 4); h.write("WAVE", 8); h.write("fmt ", 12);
  h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(24000, 24);
  h.writeUInt32LE(48000, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write("data", 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}
const server = createServer(async (req, res) => {
  if (req.url === "/") { res.end(JSON.stringify({ status: "ready", capabilities: { streaming: true } })); return; }
  if (req.headers.authorization !== `Bearer ${process.env.VOICE_POCKET_API_KEY}`) { res.writeHead(401).end(); return; }
  const url = new URL(req.url!, "http://worker");
  const chunks: Buffer[] = []; for await (const chunk of req) chunks.push(Buffer.from(chunk));
  const bytes = Buffer.concat(chunks);
  const body = req.headers["content-type"]?.includes("application/json") ? JSON.parse(bytes.toString()) : {};
  seen.push({ path: url.pathname, body, authorization: req.headers.authorization });
  const json = (v: unknown) => { res.setHeader("content-type", "application/json"); res.end(JSON.stringify(v)); };
  if (url.pathname === "/v1/audio/voices") {
    // Deliberately include a foreign clone to verify defence in depth in the application adapter too.
    json({ voices: [...clones].map(([id, v]) => ({ id: `clone:${id}`, ...v, kind: "clone", language: "fr" })) }); return;
  }
  if (url.pathname === "/v1/voices/clone" && req.method === "POST") {
    const form = await new Response(new Uint8Array(bytes), { headers: { "content-type": req.headers["content-type"]! } }).formData();
    const id = "cccccccccccccccc";
    assert.equal(form.get("consent"), "true");
    clones.set(id, { owner: String(form.get("owner")), name: String(form.get("name")) });
    json({ id, name: String(form.get("name")) }); return;
  }
  if (url.pathname.startsWith("/v1/voices/clone/") && req.method === "DELETE") {
    const id = url.pathname.split("/").at(-1)!;
    if (clones.get(id)?.owner !== url.searchParams.get("owner")) { res.writeHead(404).end(); return; }
    clones.delete(id); json({ deleted: id }); return;
  }
  if (url.pathname === "/v1/audio/speech") {
    if (clones.get(String(body.voice).slice(6))?.owner !== body.owner) { res.writeHead(404).end(); return; }
    if (body.stream) {
      res.writeHead(200, { "content-type": "audio/pcm", "x-sample-rate": badHeader ? "16000" : "24000", "x-audio-format": "s16le-mono" });
      res.write(pcm); // Deliberately leave the utterance open: first audio must arrive without EOF.
      const timer = setInterval(() => res.write(pcm), 25);
      res.on("close", () => { clearInterval(timer); streamsClosed++; });
    } else { res.writeHead(200, { "content-type": "audio/wav" }); res.end(wav()); }
    return;
  }
  res.writeHead(404).end();
});
await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
process.env.VOICE_POCKET_URL = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
after(() => { server.closeAllConnections(); server.close(); });

const { api } = await import("../src/routes.js");
const { bots, users, settings } = await import("../src/store.js");
const { createSession, hashPassword, SESSION_COOKIE } = await import("../src/auth.js");
const { voiceOwnerTag, boundedVoiceForm, MAX_VOICE_FORM_BYTES } = await import("../src/voice/internalvoice.js");
const { ttsFor, sttFor, saveVoiceSettings, voiceSettings, voiceStatus, setRealtimeProbe, usesPrivateVoice } = await import("../src/voice/providers.js");
const { botVoices } = await import("../src/voice/botvoice.js");
const { caps } = await import("../src/usagecaps.js");
const { q } = await import("../src/db.js");
const owner = users.create("owner@voice.example", "Owner", hashPassword("password123"), "fr");
const stranger = users.create("stranger@voice.example", "Stranger", hashPassword("password123"), "fr");
const bot = bots.create(owner.id, { name: "Voix" });
clones.set("aaaaaaaaaaaaaaaa", { name: "Original", owner: voiceOwnerTag(owner.id) });
clones.set("bbbbbbbbbbbbbbbb", { name: "Private", owner: voiceOwnerTag(stranger.id) });
const cookie = (id: string) => `${SESSION_COOKIE}=${createSession(id).token}`;
async function call(method: string, url: string, userId: string | null, body?: unknown) {
  return api.request(url, { method, headers: { origin: "https://voice.example", host: "voice.example", ...(userId ? { cookie: cookie(userId) } : {}), ...(body instanceof FormData ? {} : { "content-type": "application/json" }) }, body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body) });
}
const choice = { provider: "pocket" as const, voiceId: "clone:aaaaaaaaaaaaaaaa", botId: bot.id };

test("scoped native catalogue and bot assignment reject other accounts and anonymous callers", async () => {
  const list = await call("GET", "/voice/pocket/voices", owner.id);
  assert.equal(list.status, 200);
  assert.deepEqual((await list.json()).voices.map((v: any) => v.id), ["clone:aaaaaaaaaaaaaaaa"]);
  assert.equal((await call("GET", "/voice/pocket/voices", null)).status, 401);
  assert.equal((await call("PUT", `/bots/${bot.id}/voice/choice`, stranger.id, choice)).status, 404);
  assert.equal((await call("PUT", `/bots/${bot.id}/voice/choice`, owner.id, { ...choice, voiceId: "clone:bbbbbbbbbbbbbbbb" })).status, 409);
  assert.equal(botVoices.get(bot.id), null);
  assert.equal((await call("PUT", `/bots/${bot.id}/voice/choice`, owner.id, choice)).status, 200);
  assert.equal((await call("POST", `/bots/${bot.id}/voice/preview`, owner.id, choice)).status, 200);
  assert.equal((await call("POST", `/bots/${bot.id}/voice/preview`, owner.id, { ...choice, voiceId: "clone:bbbbbbbbbbbbbbbb" })).status, 502);
});

test("stream yields before utterance EOF and abort closes the worker connection", async () => {
  const synth = ttsFor(owner.id, choice)!;
  assert.ok(synth.stream);
  const abort = new AbortController();
  const before = streamsClosed;
  const stream = synth.stream("Bonjour", abort.signal);
  const first = await stream.next();
  assert.equal(first.done, false);
  assert.equal(first.value!.toString("ascii", 0, 4), "RIFF");
  assert.equal(streamsClosed, before, "a whole-file response was not required");
  abort.abort();
  await assert.rejects(stream.next());
  for (let i = 0; i < 50 && streamsClosed === before; i++) await new Promise((r) => setTimeout(r, 10));
  assert.equal(streamsClosed, before + 1);
  assert.ok(seen.at(-1)?.authorization?.startsWith("Bearer "));
});

test("unknown PCM format fails without a fallback request or audio replay", async () => {
  badHeader = true;
  const before = seen.length;
  try { await assert.rejects(ttsFor(owner.id, choice)!.stream!("Bonjour").next(), /format/); }
  finally { badHeader = false; }
  assert.equal(seen.length, before + 1);
});

test("monthly and attended bot caps stop provider work before a request is sent", async () => {
  const synth = ttsFor(owner.id, choice)!;
  settings.setBudget(owner.id, 0);
  const before = seen.length;
  await assert.rejects(synth("Bonjour"), /monthly_budget/);
  await assert.rejects(synth.stream!("Bonjour").next(), /monthly_budget/);
  assert.equal(seen.length, before);
  settings.setBudget(owner.id, null);
  q.run("INSERT INTO usage (user_id, bot_id, at, model, input_tokens, output_tokens, cached_tokens, cost_usd, price_status, est_cost_usd) VALUES (?, ?, ?, 'test-voice', 0, 0, 0, 2, 'reported', 0)", owner.id, bot.id, Date.now());
  const input = { botId: bot.id, period: "day" as const, unit: "usd" as const, limit: 1, mode: "everything" as const, warnPercent: 80 };
  caps.set(owner.id, input, "self", owner.id);
  await assert.rejects(synth("Bonjour"), /usage_cap/);
  assert.equal(seen.length, before);
  caps.set(owner.id, { ...input, mode: "unattended" }, "self", owner.id);
  assert.ok((await synth("Bonjour")).length > 44, "an unattended-only cap does not block a person's own call");
  caps.set(owner.id, { ...input, limit: null }, "self", owner.id);
});

test("clone consent is required; deletion clears only that owner's native selections", async () => {
  const form = new FormData();
  form.set("audio", new File([new Uint8Array(wav())], "reference.wav"));
  form.set("name", "Ma voix"); form.set("text", "Bonjour, je teste ma voix.");
  assert.equal((await call("POST", "/voice/pocket/clones", owner.id, form)).status, 400);
  form.set("consent", "true");
  const created = await call("POST", "/voice/pocket/clones", owner.id, form);
  assert.equal(created.status, 200);
  const id = (await created.json()).voiceId;
  assert.equal((await call("PUT", `/bots/${bot.id}/voice/choice`, owner.id, { provider: "pocket", voiceId: id })).status, 200);
  saveVoiceSettings(owner.id, { tts: { provider: "pocket", voice: id } });
  const foreign = await call("DELETE", "/voice/pocket/clones/cccccccccccccccc", stranger.id);
  assert.equal(foreign.status, 502);
  assert.ok(clones.has("cccccccccccccccc"));
  const deleted = await call("DELETE", "/voice/pocket/clones/cccccccccccccccc", owner.id);
  assert.deepEqual(await deleted.json(), { removed: true, clearedBotChoices: 1, clearedAccountVoice: true });
  assert.equal(botVoices.get(bot.id), null);
  assert.equal(voiceSettings(owner.id).tts.voice, "");
  assert.ok(clones.has("bbbbbbbbbbbbbbbb"));
});

test("reference upload is bounded before parsing even with no Content-Length", async () => {
  let cancelled = false;
  const body = new ReadableStream<Uint8Array>({ start(c) { c.enqueue(new Uint8Array(MAX_VOICE_FORM_BYTES + 1)); }, cancel() { cancelled = true; } });
  const req = new Request("https://voice.example/upload", { method: "POST", body, duplex: "half" } as RequestInit);
  await assert.rejects(boundedVoiceForm(req), /limit/);
  assert.equal(cancelled, true);
  assert.notEqual(voiceOwnerTag("a_b"), voiceOwnerTag("ab"), "owner namespaces do not collide after character stripping");
});

test("operator-only endpoint ignores a user URL; disabled worker is unavailable", async () => {
  saveVoiceSettings(owner.id, { tts: { provider: "pocket", url: "https://untrusted.invalid", voice: choice.voiceId } });
  assert.ok((await ttsFor(owner.id, choice)!("Bonjour")).length > 44);
  process.env.VOICE_POCKET = "0";
  try { assert.equal((await call("GET", "/voice/pocket/voices", owner.id)).status, 409); }
  finally { process.env.VOICE_POCKET = "1"; }
});

test("an automatic bot uses the French worker language regardless of interface locale", async () => {
  const english = users.create("english@voice.example", "English UI", hashPassword("password123"), "en");
  const second = bots.create(english.id, { name: "French voice" });
  clones.set("dddddddddddddddd", { name: "French reference", owner: voiceOwnerTag(english.id) });
  await ttsFor(english.id, { botId: second.id, provider: "pocket", voiceId: "clone:dddddddddddddddd" })!("Bonjour");
  assert.equal(seen.at(-1)?.body.language, "fr");
});

test("missing or disabled personal voices cannot claim readiness or switch to hosted realtime", () => {
  saveVoiceSettings(owner.id, { tts: { provider: "pocket", voice: "" } });
  setRealtimeProbe(() => true);
  try {
    assert.equal(voiceStatus(owner.id, bot.id).mode, "browser");
    assert.equal(ttsFor(owner.id, { botId: bot.id }), null);
    botVoices.set(bot.id, { provider: "pocket", voiceId: "clone:aaaaaaaaaaaaaaaa" });
    assert.equal(usesPrivateVoice(owner.id, bot.id), true);
    process.env.VOICE_POCKET = "0";
    assert.equal(voiceStatus(owner.id, bot.id).mode, "browser");
    assert.equal(ttsFor(owner.id, { botId: bot.id }), null);
  } finally { process.env.VOICE_POCKET = "1"; setRealtimeProbe(() => false); botVoices.set(bot.id, null); }
});

test("an account-defined OpenAI-compatible destination never receives the operator secret", async () => {
  const headers: (string | undefined)[] = [];
  const destination = createServer(async (req, res) => {
    headers.push(req.headers.authorization);
    for await (const _ of req) { /* drain test request */ }
    if (req.url?.includes("transcriptions")) { res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ text: "bonjour" })); }
    else { res.setHeader("content-type", "audio/wav"); res.end(wav()); }
  });
  await new Promise<void>((r) => destination.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${(destination.address() as { port: number }).port}`;
  // This isolated test uses only its loopback fixture; production SSRF configuration is unchanged.
  process.env.ALLOW_PRIVATE_FETCH = "1";
  process.env.OPENAI_API_KEY = "operator-test-secret-that-must-stay-on-the-server";
  try {
    saveVoiceSettings(owner.id, { stt: { provider: "openai", url }, tts: { provider: "openai", url, voice: "alloy" }, sttKey: null, ttsKey: null });
    assert.equal(await sttFor(owner.id, "fr", bot.id)!(wav()), "bonjour");
    assert.ok((await ttsFor(owner.id, { botId: bot.id })!("Bonjour")).length > 44);
    assert.deepEqual(headers, [undefined, undefined]);
  } finally {
    delete process.env.ALLOW_PRIVATE_FETCH; delete process.env.OPENAI_API_KEY;
    destination.closeAllConnections(); destination.close();
  }
});
