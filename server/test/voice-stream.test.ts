import assert from "node:assert/strict";
import { setImmediate } from "node:timers/promises";
import { test } from "node:test";
import { audioBytes, pcmWavs } from "../src/voice/pcmstream.ts";
import { MAX_QUEUED_SPEECH, PLAYBACK_WINDOW, SpeechQueue, type Tts } from "../src/voice/speechqueue.ts";
import { wavOf } from "../src/voice/vad.ts";

const wav = (fill = 1) => wavOf(new Int16Array(4800).fill(fill), 24000);
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
function source() {
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  let cancelled = 0;
  const body = new ReadableStream<Uint8Array>({
    start(c) { controller = c; }, cancel() { cancelled++; },
  }, { highWaterMark: 0 });
  return { body, push: (bytes: Uint8Array) => controller.enqueue(bytes), end: () => controller.close(), fail: (error: unknown) => controller.error(error), get cancelled() { return cancelled; } };
}
async function until(check: () => boolean) {
  for (let i = 0; i < 50 && !check(); i++) await setImmediate();
  assert.ok(check(), "expected asynchronous condition was reached");
}
function output(tts: Tts) {
  const sent: { id: number; wav: Buffer; text: string }[] = [];
  const errors: unknown[] = [];
  const queue = new SpeechQueue(tts, { audio: (id, wav, text) => sent.push({ id, wav, text }), error: (error) => errors.push(error) });
  return { queue, sent, errors };
}
function streamed(make: (text: string, signal?: AbortSignal) => AsyncIterable<Buffer>) {
  let files = 0;
  const tts: Tts = Object.assign(async () => { files++; return wav(); }, { stream: make });
  return { tts, get files() { return files; } };
}

test("PCM: the first playable WAV arrives while the provider response remains open", async () => {
  const s = source();
  const first = Buffer.alloc(2400, 3);
  const last = Buffer.alloc(4800, 7);
  const it = pcmWavs(s.body, 24000);
  s.push(first);
  const a = await it.next();
  assert.equal(a.done, false);
  assert.equal(a.value!.readUInt32LE(24), 24000);
  assert.deepEqual(a.value!.subarray(44), first);
  assert.equal(s.body.locked, true, "EOF has not been sent");
  s.push(last); s.end();
  const b = await it.next();
  assert.deepEqual(b.value!.subarray(44), last);
  assert.equal((await it.next()).done, true);
  assert.equal(s.body.locked, false);
  assert.equal(s.cancelled, 0, "successful EOF is not treated as an abort");
});

test("PCM: odd HTTP boundaries preserve every sample and no WAV exceeds 200 ms", async () => {
  const s = source();
  const original = Buffer.from(Array.from({ length: 25_000 }, (_, i) => i % 251));
  let at = 0;
  for (const size of [3, 5, 11, 9999, 14982]) { s.push(original.subarray(at, at + size)); at += size; }
  s.end();
  const chunks: Buffer[] = [];
  for await (const piece of pcmWavs(s.body, 24000)) {
    assert.ok(piece.length <= 9600 + 44);
    assert.equal(piece.readUInt32LE(40), piece.length - 44);
    assert.equal((piece.length - 44) % 2, 0);
    chunks.push(piece.subarray(44));
  }
  assert.deepEqual(Buffer.concat(chunks), original);
  assert.equal(chunks[0].length, 2400, "first audio is aggregated to 50 ms");
});

test("PCM: one-byte network fragments aggregate into playable durations", async () => {
  let bytes = 0;
  const body = new ReadableStream<Uint8Array>({ pull(c) { if (bytes < 4800) { bytes++; c.enqueue(Uint8Array.of(0)); } else c.close(); } }, { highWaterMark: 0 });
  const it = pcmWavs(body, 24000);
  assert.equal((await it.next()).value!.length, 2400 + 44);
  assert.equal(bytes, 2400, "first playback does not wait for EOF");
  assert.equal((await it.next()).value!.length, 2400 + 44, "the short tail remains one WAV");
  assert.equal((await it.next()).done, true);
});

test("PCM: truncated final samples, empty bodies, and byte overflow fail and release the reader", async () => {
  const odd = source(); odd.push(Buffer.from([1, 2, 3])); odd.end();
  const it = pcmWavs(odd.body, 24000);
  assert.deepEqual((await it.next()).value!.subarray(44), Buffer.from([1, 2]));
  await assert.rejects(it.next(), /incomplete 16-bit/);
  assert.equal(odd.body.locked, false);
  const empty = source(); empty.end();
  await assert.rejects(pcmWavs(empty.body, 24000).next(), /empty PCM/);
  const large = source(); large.push(Buffer.alloc(11));
  await assert.rejects(audioBytes(large.body, undefined, 10).next(), /byte limit/);
  assert.equal(large.cancelled, 1);
  assert.equal(large.body.locked, false);
});

test("PCM: cancellation unblocks a pending provider read and early consumer return also cancels it", async () => {
  const s = source();
  const cut = new AbortController();
  const it = pcmWavs(s.body, 24000, cut.signal);
  const pending = it.next();
  cut.abort();
  await assert.rejects(pending, { name: "AbortError" });
  assert.equal(s.cancelled, 1);
  assert.equal(s.body.locked, false);
  const early = source(); early.push(Buffer.alloc(9600));
  const e = pcmWavs(early.body, 24000);
  await e.next();
  await e.return(undefined);
  assert.equal(early.cancelled, 1);
  assert.equal(early.body.locked, false);
});

test("queue: streaming reaches the client before EOF; captions occur once and sentence order is preserved", async () => {
  const first = source();
  const starts: string[] = [];
  const p = streamed((text, signal) => {
    starts.push(text);
    if (text === "Bonjour.") return pcmWavs(first.body, 24000, signal);
    return (async function* () { yield wav(9); })();
  });
  const h = output(p.tts);
  h.queue.enqueue("Bonjour."); h.queue.enqueue("Ensuite.");
  first.push(Buffer.alloc(2400, 3));
  await until(() => h.sent.length === 1);
  assert.deepEqual(starts, ["Bonjour."]);
  assert.deepEqual(h.sent.map((x) => x.text), ["Bonjour."]);
  first.push(Buffer.alloc(9600, 4)); first.end();
  await h.queue.idle();
  assert.deepEqual(h.sent.map((x) => x.text), ["Bonjour.", "", "Ensuite."]);
  assert.deepEqual(h.sent.map((x) => x.id), [1, 2, 3]);
  assert.deepEqual(starts, ["Bonjour.", "Ensuite."]);
  assert.equal(p.files, 0);
  assert.deepEqual(h.errors, []);
  h.queue.close();
});

test("queue: playback credit bounds provider pulls and resumes in order after played", async () => {
  let produced = 0;
  const p = streamed(async function* () { for (let i = 0; i < 20; i++) { produced++; yield wav(i); } });
  const h = output(p.tts);
  h.queue.enqueue("Une phrase.");
  await until(() => h.sent.length === PLAYBACK_WINDOW.chunks);
  await setImmediate();
  assert.equal(produced, PLAYBACK_WINDOW.chunks + 1, "at most one bounded chunk waits for credit");
  h.queue.played(-1); h.queue.played(1000);
  await setImmediate();
  assert.equal(h.sent.length, PLAYBACK_WINDOW.chunks, "unknown ids do not grant credit");
  h.queue.played(h.sent[0].id);
  await until(() => h.sent.length === PLAYBACK_WINDOW.chunks + 1);
  for (const sent of h.sent) h.queue.played(sent.id);
  await h.queue.idle();
  assert.deepEqual(h.sent.map((x) => x.wav.readInt16LE(44)), Array.from({ length: 20 }, (_, i) => i));
  assert.ok(h.queue.speaking);
  for (const sent of h.sent) h.queue.played(sent.id);
  assert.equal(h.queue.speaking, false);
});

test("queue: barge-in cancels the upstream read; no old audio/error survives and the next turn plays", async () => {
  const s = source();
  const p = streamed((text, signal) => text === "Ancien." ? pcmWavs(s.body, 24000, signal) : (async function* () { yield wav(7); })());
  const h = output(p.tts);
  h.queue.enqueue("Ancien.");
  s.push(Buffer.alloc(9600, 2));
  await until(() => h.sent.length === 1);
  h.queue.interrupt();
  h.queue.enqueue("Nouveau.");
  await h.queue.idle();
  assert.equal(s.cancelled, 1);
  assert.equal(s.body.locked, false);
  assert.deepEqual(h.sent.map((x) => x.text), ["Ancien.", "Nouveau."]);
  assert.deepEqual(h.errors, []);
  h.queue.close();
});

test("queue: disconnect while playback is full cancels the provider and discards all pending speech", async () => {
  let pulls = 0, cancelled = 0;
  const body = new ReadableStream<Uint8Array>({ pull(c) { pulls++; c.enqueue(Buffer.alloc(9600)); }, cancel() { cancelled++; } }, { highWaterMark: 0 });
  const p = streamed((_text, signal) => pcmWavs(body, 24000, signal));
  const h = output(p.tts);
  h.queue.enqueue("Longue phrase."); h.queue.enqueue("Ne doit pas commencer.");
  await until(() => h.sent.length === PLAYBACK_WINDOW.chunks);
  h.queue.close();
  await h.queue.idle();
  const before = h.sent.length;
  h.queue.enqueue("Après fermeture.");
  await setImmediate();
  assert.equal(h.sent.length, before);
  assert.equal(pulls, PLAYBACK_WINDOW.chunks + 1);
  assert.equal(cancelled, 1);
  assert.equal(body.locked, false);
  assert.equal(h.queue.speaking, false);
  assert.deepEqual(h.errors, []);
});

test("queue: failure after the first piece reports once, never retries the file path, and keeps later sentences usable", async () => {
  const s = source();
  const p = streamed((text, signal) => text === "Partiel." ? pcmWavs(s.body, 24000, signal) : (async function* () { yield wav(); })());
  const h = output(p.tts);
  h.queue.enqueue("Partiel.");
  s.push(Buffer.alloc(9600));
  await until(() => h.sent.length === 1);
  s.fail(new Error("upstream disconnected"));
  await h.queue.idle();
  assert.equal(h.errors.length, 1);
  assert.match(String(h.errors[0]), /upstream disconnected/);
  assert.equal(p.files, 0);
  assert.equal(s.body.locked, false);
  h.queue.enqueue("Suivant.");
  await h.queue.idle();
  assert.deepEqual(h.sent.map((x) => x.text), ["Partiel.", "Suivant."]);
  h.queue.close();
});

test("queue: legacy files retain two-slot prefetch and are emitted in order despite out-of-order synthesis", async () => {
  const pending = new Map<string, ReturnType<typeof deferred<Buffer>>>();
  const starts: string[] = [];
  const h = output((text) => { starts.push(text); const d = deferred<Buffer>(); pending.set(text, d); return d.promise; });
  h.queue.enqueue("Un."); h.queue.enqueue("Deux."); h.queue.enqueue("Trois.");
  assert.deepEqual(starts, ["Un.", "Deux."]);
  pending.get("Deux.")!.resolve(wav(2));
  await setImmediate();
  assert.equal(h.sent.length, 0);
  assert.deepEqual(starts, ["Un.", "Deux."], "a completed prefetch retains its slot until delivery");
  pending.get("Un.")!.resolve(wav(1));
  await until(() => starts.length === 3);
  pending.get("Trois.")!.resolve(wav(3));
  await h.queue.idle();
  assert.deepEqual(h.sent.map((x) => x.text), ["Un.", "Deux.", "Trois."]);
  assert.deepEqual(h.errors, []);
  h.queue.close();
});

test("queue: cancellation drops a late legacy result and queued text has a hard bound", async () => {
  const pending = deferred<Buffer>();
  let requests = 0;
  const h = output(() => { requests++; return pending.promise; });
  for (let i = 0; i < MAX_QUEUED_SPEECH + 1; i++) h.queue.enqueue(`Phrase ${i}.`);
  assert.equal(requests, 2);
  assert.equal(h.errors.length, 1);
  assert.match(String(h.errors[0]), /too much queued text/);
  h.queue.interrupt();
  await h.queue.idle();
  pending.resolve(wav());
  await setImmediate();
  assert.equal(h.sent.length, 0);
  assert.equal(requests, 2, "cancelled waiting sentences never call the provider");
  assert.equal(h.errors.length, 1, "cancellation does not become an error");
});

test("queue: a provider ignoring abort cannot block the next turn or emit its late piece", async () => {
  const blocked = deferred<void>();
  const started = deferred<void>();
  let cleaned = false;
  let oldSignal: AbortSignal | undefined;
  const p = streamed(async function* (text, signal) {
    if (text === "Ancien.") {
      oldSignal = signal;
      started.resolve();
      try { await blocked.promise; yield wav(1); } finally { cleaned = true; }
    } else yield wav(2);
  });
  const h = output(p.tts);
  h.queue.enqueue("Ancien.");
  await started.promise;
  const oldIdle = h.queue.idle();
  h.queue.interrupt();
  h.queue.enqueue("Nouveau.");
  await h.queue.idle();
  assert.equal(oldSignal?.aborted, true);
  assert.equal(cleaned, false, "old provider is still deliberately blocked");
  assert.deepEqual(h.sent.map((x) => x.text), ["Nouveau."]);
  blocked.resolve();
  await oldIdle;
  await until(() => cleaned);
  assert.deepEqual(h.sent.map((x) => x.text), ["Nouveau."]);
  assert.deepEqual(h.errors, []);
  h.queue.close();
});

test("queue: playback ids and interruption are isolated between calls", async () => {
  const p = streamed(async function* () { for (let i = 0; i < 14; i++) yield wav(i); });
  const a = output(p.tts), b = output(p.tts);
  a.queue.enqueue("Compte A."); b.queue.enqueue("Compte B.");
  await until(() => a.sent.length === 12 && b.sent.length === 12);
  a.queue.played(1);
  await until(() => a.sent.length === 13);
  assert.equal(b.sent.length, 12);
  a.queue.interrupt();
  assert.ok(b.queue.speaking);
  for (const sent of b.sent) b.queue.played(sent.id);
  await Promise.all([a.queue.idle(), b.queue.idle()]);
  assert.equal(b.sent.length, 14);
  a.queue.close(); b.queue.close();
});


test("queue: invalid provider containers never reach playback; a valid sub-ms PCM tail is kept", async () => {
  const bad = Buffer.from("not WAV");
  const tiny = wavOf(new Int16Array([1]), 24000);
  for (const isStream of [false, true]) {
    const tts: Tts = async (text) => text === "bad" ? bad : tiny;
    if (isStream) tts.stream = async function* (text) { yield await tts(text); };
    const { queue, sent, errors } = output(tts);
    queue.enqueue("bad"); queue.enqueue("good");
    await queue.idle();
    assert.equal(errors.length, 1);
    assert.deepEqual(sent.map(x => x.text), ["good"]);
    assert.deepEqual(sent[0]!.wav, tiny);
    queue.close();
  }
});
