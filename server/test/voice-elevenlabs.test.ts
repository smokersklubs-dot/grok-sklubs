import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

/**
 * ElevenLabs as the account's speech provider (server/src/voice/elevenlabs.ts, providers.ts, routes.ts), with the account's
 * own key. A local fake records every request, checked against ElevenLabs' documentation (read 2026-12-07):
 * https://elevenlabs.io/docs/api-reference/text-to-speech/stream , .../speech-to-text/convert , .../voices/search
 */
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-eleven-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
for (const k of ["OPENAI_API_KEY", "VOICE_STT_URL", "VOICE_TTS_URL", "HOSTED_MODE"]) delete process.env[k];

const KEY = "eleven-test-key-SECRET-123";
interface Seen { method: string; url: string; headers: IncomingMessage["headers"]; body: Buffer }
const seen: Seen[] = [];
const fake = createServer(async (req: IncomingMessage, res: ServerResponse) => {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  seen.push({ method: req.method!, url: req.url!, headers: req.headers, body: Buffer.concat(chunks) });
  res.setHeader("content-type", "application/json");
  if (req.headers["xi-api-key"] !== KEY) { res.statusCode = 401; res.end(JSON.stringify({ detail: { status: "invalid_api_key", message: "Invalid API key" } })); return; }
  const u = new URL(req.url!, "http://x");
  if (req.method === "GET" && u.pathname === "/v2/voices") {
    res.end(JSON.stringify({ voices: [{ voice_id: "JBFqnCBsd6RMkjVDRZzb", name: "George", category: "premade", labels: { accent: "british" }, preview_url: "https://x/p.mp3" }, { voice_id: "bad id", name: "Broken" }], has_more: false }));
    return;
  }
  const tts = /^\/v1\/text-to-speech\/([A-Za-z0-9]+)\/stream$/.exec(u.pathname);
  if (req.method === "POST" && tts) {
    res.setHeader("content-type", "audio/pcm");
    res.write(Buffer.alloc(2401)); // raw PCM, streamed in pieces of odd size
    res.end(Buffer.alloc(2400));
    return;
  }
  if (req.method === "POST" && u.pathname === "/v1/speech-to-text") {
    res.end(JSON.stringify({ language_code: "fr", language_probability: 0.99, text: "  bonjour   Sklubot ", words: [], audio_duration_secs: 1.5 }));
    return;
  }
  res.statusCode = 404; res.end("{}");
});
await new Promise<void>((r) => fake.listen(0, "127.0.0.1", () => r()));
process.env.ELEVENLABS_URL = `http://127.0.0.1:${(fake.address() as { port: number }).port}`;
after(() => { fake.closeAllConnections(); fake.close(); });

const { api } = await import("../src/routes.js");
const { users } = await import("../src/store.js");
const { createSession, hashPassword, SESSION_COOKIE } = await import("../src/auth.js");
const { sttFor, ttsFor, voiceSettings, sttCost } = await import("../src/voice/providers.js");
const { elevenTtsBody, clearElevenVoiceCache } = await import("../src/voice/elevenlabs.js");
const { wavDurationMs } = await import("../src/voice/vad.js");

const u = users.create("ana@example.com", "Ana", hashPassword("mot-de-passe-test"), "fr");
const cookie = `${SESSION_COOKIE}=${createSession(u.id).token}`;
async function call(method: string, url: string, body?: unknown) {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, text, json: text ? JSON.parse(text) : null };
}

test("the request body follows the documentation: model, language only where read, speed bounded", () => {
  assert.deepEqual(elevenTtsBody({ text: "Salut", voiceId: "x", language: "fr-FR" }), { text: "Salut", model_id: "eleven_flash_v2_5", language_code: "fr" });
  assert.deepEqual(elevenTtsBody({ text: "Salut", voiceId: "x", model: "eleven_multilingual_v2", language: "fr" }), { text: "Salut", model_id: "eleven_multilingual_v2" });
  assert.deepEqual(elevenTtsBody({ text: "a", voiceId: "x", model: "nope", speed: 3 }), { text: "a", model_id: "eleven_flash_v2_5", voice_settings: { speed: 1.2 } });
});

test("no key: no ElevenLabs, nothing sent", async () => {
  await call("PUT", "/voice", { stt: { provider: "elevenlabs" }, tts: { provider: "elevenlabs" } });
  assert.equal(voiceSettings(u.id).elevenlabs?.hasKey, false);
  assert.equal(ttsFor(u.id), null);
  assert.equal(sttFor(u.id), null);
  assert.equal((await call("GET", "/voice/elevenlabs/voices")).status, 409);
  assert.equal(seen.length, 0);
});

test("with the account's key: voices listed, speech made and heard through ElevenLabs; the key never comes back", async () => {
  const r = await call("PUT", "/voice", { elevenKey: KEY, stt: { provider: "elevenlabs", language: "fr" }, tts: { provider: "elevenlabs", voice: "" } });
  assert.equal(r.status, 200);
  assert.ok(!r.text.includes(KEY), "the key is never returned");
  assert.equal(voiceSettings(u.id).elevenlabs?.hasKey, true);
  const list = await call("GET", "/voice/elevenlabs/voices");
  assert.deepEqual(list.json.voices.map((v: { id: string }) => v.id), ["JBFqnCBsd6RMkjVDRZzb"], "an id that is not one is dropped");

  const wav = await ttsFor(u.id)!("Bonjour !");
  assert.equal(wav.toString("ascii", 0, 4), "RIFF");
  assert.equal(wav.readUInt32LE(24), 24000);
  assert.equal(wavDurationMs(wav), 100, "4800 bytes of 16-bit samples at 24 kHz, one odd byte dropped");
  const sent = seen.find((s) => s.url.startsWith("/v1/text-to-speech/"))!;
  assert.equal(sent.url, "/v1/text-to-speech/JBFqnCBsd6RMkjVDRZzb/stream?output_format=pcm_24000", "no voice chosen: the account's first voice");
  assert.equal(sent.headers["xi-api-key"], KEY);
  assert.equal(JSON.parse(sent.body.toString()).model_id, "eleven_flash_v2_5");

  const heard = await sttFor(u.id)!(wav);
  assert.equal(heard, "bonjour Sklubot");
  const form = seen.find((s) => s.url === "/v1/speech-to-text")!.body.toString("latin1");
  assert.match(form, /name="model_id"\r\n\r\nscribe_v2\r\n/);
  assert.match(form, /name="language_code"\r\n\r\nfr\r\n/);
  assert.match(form, /name="file"; filename="audio.wav"/);
  assert.equal(sttCost(u.id).cost, "paid");
});

test("a chosen voice is used; a refused key reads as such", async () => {
  await call("PUT", "/voice", { tts: { provider: "elevenlabs", voice: "AbCdEfGhIj1234567890" } });
  seen.length = 0;
  await ttsFor(u.id)!("Encore");
  assert.match(seen[0].url, /^\/v1\/text-to-speech\/AbCdEfGhIj1234567890\/stream/);
  await call("PUT", "/voice", { elevenKey: "wrong-key" });
  await assert.rejects(ttsFor(u.id)!("x"), /ElevenLabs text-to-speech: the API key was refused/);
});

test("a failure reaches the person as a short reason in their language; the details stay in the server's log", async () => {
  await call("PUT", "/voice", { elevenKey: "wrong-key" });
  await assert.rejects(ttsFor(u.id)!("x"), (e: { hint?: string }) => e.hint === "ElevenLabs refused the API key. Check it in Settings → Voice.");
  clearElevenVoiceCache();
  const fr = await call("GET", "/voice/elevenlabs/voices");
  assert.equal(fr.status, 502);
  assert.equal(fr.json.error, "ElevenLabs a refusé la clé API. Vérifie-la dans Réglages → Voix.");
  assert.doesNotMatch(fr.text, /Invalid API key|401/);
  for (const [locale, text] of [["de", "ElevenLabs hat den API-Schlüssel abgelehnt."], ["zh", "ElevenLabs 拒绝了这个 API 密钥。"], ["en", "ElevenLabs refused the API key."]]) {
    users.setPrefs(u.id, { locale: locale as never });
    assert.ok((await call("GET", "/voice/elevenlabs/voices")).json.error.startsWith(text), locale);
  }
  users.setPrefs(u.id, { locale: "fr" });
});
