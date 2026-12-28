import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, afterEach, test } from "node:test";

/**
 * One whisper.cpp for everybody (voice/sttqueue.ts): calls and dictations wait in one line, the calls first, and a live
 * preview is only made when nobody's words wait. The service is a local fake that records what it receives.
 */
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-stt-queue-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.SKLUBOT_FAST_VOICE_STT = "1";
for (const k of ["OPENAI_API_KEY", "HOSTED_MODE", "VOICE_LOCAL", "VOICE_STT_PROVIDER", "VOICE_TTS_PROVIDER", "VOICE_KOKORO_URL", "VOICE_MAX_CALLS"]) delete process.env[k];

let received: string[] = [], decoding = 0, most = 0, decodeMs = 80, failNext = false;
const fake = createServer(async (req: IncomingMessage, res: ServerResponse) => {
  if (req.url !== "/inference") { req.resume(); res.statusCode = 404; res.end("{}"); return; } // the server's « is it up? » probe
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  // The recordings of this test are told apart by their length, in tenths of a second.
  const body = Buffer.concat(chunks), at = body.indexOf("RIFF");
  received.push(`${Math.round((body.readUInt32LE(at + 4) - 36) / 3200)}`);
  most = Math.max(most, ++decoding);
  await new Promise((r) => setTimeout(r, decodeMs));
  decoding--;
  if (failNext) { failNext = false; res.statusCode = 500; res.end("{}"); return; }
  res.setHeader("content-type", "application/json");
  res.end(JSON.stringify({ text: "bonjour" }));
});
await new Promise<void>((r) => fake.listen(0, "127.0.0.1", () => r()));
process.env.VOICE_STT_URL = process.env.VOICE_TTS_URL = `http://127.0.0.1:${(fake.address() as { port: number }).port}`;
after(() => { fake.closeAllConnections(); fake.close(); });

await import("../src/routes.js");
const { users } = await import("../src/store.js");
const { hashPassword } = await import("../src/auth.js");
const { sttFor } = await import("../src/voice/providers.js");
const { VoiceSession } = await import("../src/voice/session.js");
const { wavOf } = await import("../src/voice/vad.js");
const { MAX_CALLS } = await import("../src/voice/callslots.js");

const wav = (tenths: number) => wavOf(new Int16Array(1600 * tenths));
const account = (n: number) => users.create(`v${n}@example.invalid`, `V${n}`, hashPassword("mot-de-passe-test"), "fr").id;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const reset = (ms: number) => { received = []; most = 0; decodeMs = ms; };
const a = account(1), b = account(2);
const call = (u: string) => sttFor(u, "fr", null, "call")!, dictation = (u: string) => sttFor(u, "fr")!;

test("calls and dictations share one line: one recording at a time, a call before the dictations that wait", async () => {
  reset(80);
  const first = dictation(a)(wav(11));
  await wait(20);
  const second = dictation(b)(wav(12));
  await wait(10);
  const words = call(b)(wav(13));
  assert.deepEqual(await Promise.all([first, second, words]), ["bonjour", "bonjour", "bonjour"]);
  assert.deepEqual(received, ["11", "13", "12"]);
  assert.equal(most, 1);
});

test("a dictation given up while it waits is never sent; a failure frees the line", async () => {
  reset(80);
  failNext = true;
  const failed = call(a)(wav(11));
  await wait(20);
  const stop = new AbortController();
  const dropped = dictation(b)(wav(12), stop.signal);
  const next = dictation(a)(wav(13));
  stop.abort();
  await assert.rejects(dropped);
  await assert.rejects(failed, /500/);
  assert.equal(await next, "bonjour");
  assert.deepEqual(received, ["11", "13"]);
});

const speech = (ms: number) => { const p = new Int16Array(16 * ms); for (let i = 0; i < p.length; i++) p[i] = Math.round(Math.sin((2 * Math.PI * 220 * i) / 16000) * 9000); return p; };
const calls: { close(): void }[] = [];
afterEach(() => { for (const s of calls.splice(0)) s.close(); });
function caller(u: string) {
  const said: string[] = [];
  const s = new VoiceSession({ send: () => {}, stt: call(u), tts: async () => wav(1), submit: (t) => { said.push(t); }, interrupt: () => {}, botBusy: () => false,
    partials: true, bargeIn: { enabled: true, minSpeechMs: 200 }, steerOnSpeech: true, onUserTranscript: () => false });
  calls.push(s);
  return { s, said };
}

test("while the words of one caller wait, no live preview is made for another", async () => {
  reset(2600);
  const one = caller(a), two = caller(b);
  two.s.onAudio(speech(1000)); // still talking: a preview is due every two seconds
  one.s.onAudio(speech(1500)); one.s.onAudio(new Int16Array(16 * 1200)); // a finished sentence
  await wait(2300);
  assert.equal(received.length, 1, "only the finished sentence was sent");
  await wait(600);
  assert.deepEqual(one.said, ["bonjour"]);
  // Nobody waits any more: the preview of the second caller is made again.
  decodeMs = 10;
  await wait(1500);
  assert.deepEqual(received.slice(1), ["10"]);
});

test("words given up by the call (Interrupt) leave the line before being sent", async () => {
  reset(300);
  const busy = dictation(a)(wav(11));
  await wait(20);
  const { s, said } = caller(b);
  s.onAudio(speech(1500)); s.onAudio(new Int16Array(16 * 1200));
  await wait(20);
  s.stopTurn();
  await busy;
  await wait(100);
  assert.deepEqual(received, ["11"]);
  assert.deepEqual(said, []);
});

test("three calls at once by default: what one speech service on a small server can follow", () => { assert.equal(MAX_CALLS, 3); });
