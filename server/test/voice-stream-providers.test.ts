import assert from "node:assert/strict";
import { createServer, type ServerResponse } from "node:http";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test, type TestContext } from "node:test";

// Every request below targets a local HTTP double; no commercial API, operator key, or real phone call is used.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-stream-"));
process.env.SESSION_SECRET = "voice-stream-test-secret-not-production";
process.env.NO_SCHEDULER = "1";
for (const key of ["OPENAI_API_KEY", "VOICE_STT_URL", "VOICE_TTS_URL", "VOICE_KOKORO_URL", "HOSTED_MODE"]) delete process.env[key];

const { elevenTtsStream } = await import("../src/voice/elevenlabs.js");
const { kokoroTts, kokoroTtsStream } = await import("../src/voice/kokoro.js");
const { saveVoiceSettings, ttsFor } = await import("../src/voice/providers.js");
const { VoiceSession } = await import("../src/voice/session.js");
const { users } = await import("../src/store.js");
const { wavOf } = await import("../src/voice/vad.js");

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((yes) => { resolve = yes; });
  return { promise, resolve };
}
const VOICE_A = "JBFqnCBsd6RMkjVDRZzb";
const VOICE_B = "AbCdEfGhIj1234567890";
const KEY_A = "fake-eleven-account-a";
const KEY_B = "fake-eleven-account-b";
const userA = users.create("stream-a@example.com", "A", "test-hash", "fr");
const userB = users.create("stream-b@example.com", "B", "test-hash", "fr");
const userNone = users.create("stream-none@example.com", "None", "test-hash", "fr");
saveVoiceSettings(userA.id, { tts: { provider: "elevenlabs", voice: VOICE_A }, elevenKey: KEY_A });
saveVoiceSettings(userB.id, { tts: { provider: "elevenlabs", voice: VOICE_B }, elevenKey: KEY_B });
saveVoiceSettings(userNone.id, { tts: { provider: "elevenlabs", voice: VOICE_A } });

async function fixture(t: TestContext, options: { type?: string; first?: Buffer; finish?: boolean } = {}) {
  const requests: { url: string; key: string | undefined; body: Record<string, unknown> }[] = [];
  const response = deferred<ServerResponse>();
  const closed = deferred<void>();
  const server = createServer(async (req, res) => {
    const body: Buffer[] = [];
    for await (const part of req) body.push(part as Buffer);
    requests.push({ url: req.url!, key: req.headers["xi-api-key"] as string | undefined, body: JSON.parse(Buffer.concat(body).toString()) });
    res.setHeader("content-type", options.type ?? "audio/pcm");
    res.on("close", () => closed.resolve());
    res.write(options.first ?? Buffer.alloc(2400, 3));
    response.resolve(res);
    if (options.finish) res.end();
  });
  await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  t.after(() => { server.closeAllConnections(); server.close(); });
  const url = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  process.env.ELEVENLABS_URL = url;
  return { url, requests, response: response.promise, closed: closed.promise };
}

test("ElevenLabs adapter: first PCM WAV precedes HTTP EOF and the documented BYOK request is unchanged", { timeout: 10_000 }, async (t) => {
  const f = await fixture(t);
  const it = elevenTtsStream(KEY_A, { text: "Bonjour", voiceId: VOICE_A, language: "fr-FR", speed: 0.9 });
  const first = it.next();
  const res = await f.response;
  const piece = await first;
  assert.equal(piece.done, false);
  assert.equal(piece.value!.readUInt32LE(24), 24000);
  assert.equal(piece.value!.readUInt32LE(40), 2400);
  assert.equal(res.writableEnded, false, "provider is still producing the sentence");
  assert.equal(f.requests[0].url, `/v1/text-to-speech/${VOICE_A}/stream?output_format=pcm_24000`);
  assert.equal(f.requests[0].key, KEY_A);
  assert.deepEqual(f.requests[0].body, { text: "Bonjour", model_id: "eleven_flash_v2_5", language_code: "fr", voice_settings: { speed: 0.9 } });
  res.end(Buffer.alloc(9600, 4));
  const second = await it.next();
  assert.equal(second.value!.readUInt32LE(40), 9600);
  assert.equal((await it.next()).done, true);
  assert.equal(f.requests.length, 1);
});

test("Kokoro adapter: asks for streamed PCM with the same voice/rate and delivers before HTTP EOF", { timeout: 10_000 }, async (t) => {
  const f = await fixture(t);
  const it = kokoroTtsStream({ url: f.url, trusted: true }, { text: "Salut", voice: "ff_siwis", speed: 1.1 });
  const first = it.next();
  const res = await f.response;
  assert.equal((await first).value!.readUInt32LE(40), 2400);
  assert.equal(res.writableEnded, false);
  assert.deepEqual(f.requests[0].body, { model: "kokoro", input: "Salut", voice: "ff_siwis", response_format: "pcm", stream: true, speed: 1.1 });
  assert.equal(f.requests[0].key, undefined);
  res.end();
  assert.equal((await it.next()).done, true);
});

test("Kokoro compatibility: an endpoint ignoring PCM returns its one WAV without a second request; notes keep file mode", { timeout: 10_000 }, async (t) => {
  const original = wavOf(new Int16Array(4800).fill(42), 24000);
  const f = await fixture(t, { type: "audio/wav", first: original, finish: true });
  const e = { url: f.url, trusted: true };
  const pieces: Buffer[] = [];
  for await (const piece of kokoroTtsStream(e, { text: "Compatibilité", voice: "ff_siwis" })) pieces.push(piece);
  assert.equal(f.requests.length, 1);
  assert.equal(pieces.length, 1);
  assert.deepEqual(pieces[0], original);
  assert.equal(f.requests[0].body.response_format, "pcm");
  assert.equal(f.requests[0].body.stream, true);
  assert.deepEqual(await kokoroTts(e, { text: "Une note", voice: "ff_siwis" }), original);
  assert.equal(f.requests.length, 2);
  assert.equal(f.requests[1].body.response_format, "wav");
  assert.equal(f.requests[1].body.stream, false);
});

test("adapters reject a non-audio successful response and cancel it instead of playing JSON", { timeout: 10_000 }, async (t) => {
  for (const provider of ["eleven", "kokoro"] as const) {
    const f = await fixture(t, { type: "application/json", first: Buffer.from('{"error":"not audio"}') });
    const it = provider === "eleven" ? elevenTtsStream(KEY_A, { text: "Salut", voiceId: VOICE_A }) : kokoroTtsStream({ url: f.url, trusted: true }, { text: "Salut", voice: "ff_siwis" });
    await assert.rejects(it.next(), /expected PCM audio/);
    await f.closed;
    assert.equal(f.requests.length, 1);
  }
});

test("ttsFor streaming remains scoped to each account's chosen voice and key; no operator-key fallback", { timeout: 10_000 }, async (t) => {
  const f = await fixture(t, { finish: true });
  process.env.OPENAI_API_KEY = "operator-key-must-not-be-used";
  t.after(() => { delete process.env.OPENAI_API_KEY; });
  assert.equal(ttsFor(userNone.id), null);
  for (const [user, text] of [[userA, "Compte A"], [userB, "Compte B"]] as const) {
    const tts = ttsFor(user.id)!;
    assert.equal(typeof tts, "function", "file contract remains callable");
    assert.equal(typeof tts.stream, "function");
    for await (const piece of tts.stream!(text)) assert.equal(piece.readUInt32LE(24), 24000);
  }
  assert.deepEqual(f.requests.map((r) => r.key), [KEY_A, KEY_B]);
  assert.deepEqual(f.requests.map((r) => r.body.text), ["Compte A", "Compte B"]);
  assert.match(f.requests[0].url, new RegExp(`/${VOICE_A}/stream`));
  assert.match(f.requests[1].url, new RegExp(`/${VOICE_B}/stream`));
});

test("VoiceSession native path emits header+WAV before HTTP EOF; barge-in and hang-up cancel the request", { timeout: 10_000 }, async (t) => {
  for (const action of ["bargeIn", "close"] as const) {
    const f = await fixture(t);
    const audio = deferred<void>();
    const sent: (string | Buffer)[] = [];
    const session = new VoiceSession({
      tts: ttsFor(userA.id)!, stt: async () => "", partials: false, bargeIn: { enabled: true, minSpeechMs: 200 },
      submit() {}, interrupt() {}, botBusy: () => false,
      send(data) { sent.push(data); if (Buffer.isBuffer(data)) audio.resolve(); },
    });
    t.after(() => session.close());
    session.botText(1, "Bonjour. ", true);
    await audio.promise;
    const res = await f.response;
    assert.equal(res.writableEnded, false);
    const headers = sent.filter((p): p is string => typeof p === "string").map((p) => JSON.parse(p));
    assert.equal(headers[0].type, "audio");
    assert.equal(headers[0].text, "Bonjour.");
    assert.equal(headers[0].ms, 50);
    assert.equal(sent.filter(Buffer.isBuffer).length, 1);
    assert.deepEqual(session.transcript, [{ role: "assistant", text: "Bonjour." }]);
    const idle = session.idle();
    session[action]();
    await idle;
    await f.closed;
    assert.equal(sent.filter(Buffer.isBuffer).length, 1, "no late audio after cancellation");
    assert.equal(sent.some((p) => typeof p === "string" && JSON.parse(p).type === "error"), false);
    assert.equal(f.requests.length, 1);
  }
});

test("VoiceSession reports a provider disconnect after the first piece without repeating the sentence", { timeout: 10_000 }, async (t) => {
  const f = await fixture(t);
  const audio = deferred<void>();
  const sent: (string | Buffer)[] = [];
  const session = new VoiceSession({
    tts: ttsFor(userA.id)!, stt: async () => "", partials: false, bargeIn: { enabled: true, minSpeechMs: 200 },
    submit() {}, interrupt() {}, botBusy: () => false,
    send(data) { sent.push(data); if (Buffer.isBuffer(data)) audio.resolve(); },
  });
  t.after(() => session.close());
  session.botText(1, "Bonjour. ", true);
  await audio.promise;
  (await f.response).destroy();
  await session.idle();
  const messages = sent.filter((p): p is string => typeof p === "string").map((p) => JSON.parse(p));
  assert.equal(messages.filter((m) => m.type === "audio").length, 1);
  assert.deepEqual(messages.filter((m) => m.type === "notice").map((m) => m.key), ["call.ttsFailed"]);
  assert.equal(sent.filter(Buffer.isBuffer).length, 1);
  assert.equal(f.requests.length, 1, "no fallback resynthesis after partial speech");
});
