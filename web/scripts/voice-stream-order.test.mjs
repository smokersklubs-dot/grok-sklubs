import { test } from "node:test";
import assert from "node:assert/strict";
import { createOrderedAudioQueue } from "../src/lib/orderedAudio.ts";
import { createReplyGate } from "../src/lib/replyGate.ts";
import { createVoiceDiagnostics } from "../src/lib/voiceDiagnostics.ts";

const tick = () => new Promise((resolve) => setImmediate(resolve));
const deferred = () => { let resolve, reject; const promise = new Promise((ok, no) => { resolve = ok; reject = no; }); return { promise, resolve, reject }; };

test("a slow first decode cannot be overtaken; playback starts without waiting for the producer to finish", async () => {
  const first = deferred();
  const decoded = [], played = [];
  const queue = createOrderedAudioQueue(async (id) => {
    decoded.push(id);
    if (id === 1) await first.promise;
    played.push(id);
  });
  queue.enqueue(1); queue.enqueue(2);
  await tick();
  assert.deepEqual(decoded, [1]);
  assert.deepEqual(played, []);
  first.resolve(); await tick();
  assert.deepEqual(played, [1, 2]);
  // The upstream producer has not ended and may still send further chunks.
  queue.enqueue(3); await tick();
  assert.deepEqual(played, [1, 2, 3]);
  assert.equal(queue.pending, 0);
});

test("interruption drops waiting chunks and a new reply does not wait for stale decoding", async () => {
  const old = deferred(), current = deferred();
  const gate = createReplyGate(), decoding = [], played = [];
  const queue = createOrderedAudioQueue(async ({ id, ticket }) => {
    decoding.push(id);
    if (id === 1) await old.promise;
    if (id === 3) await current.promise;
    if (gate.valid(ticket)) played.push(id);
  });
  const add = (id) => queue.enqueue({ id, ticket: gate.ticket() });
  add(1); add(2); await tick();
  gate.stopped(); queue.clear();
  add(3); add(4); await tick();
  assert.deepEqual(decoding, [1, 3]);
  old.resolve(); await tick();
  assert.deepEqual(played, [], "old audio remains inaudible after interruption");
  assert.deepEqual(decoding, [1, 3], "old completion must not release the current queue");
  current.resolve(); await tick();
  assert.deepEqual(played, [3, 4]);
  assert.equal(queue.pending, 0);
});

test("queue memory is bounded while decoding is blocked", async () => {
  const blocked = deferred();
  const played = [];
  const queue = createOrderedAudioQueue(async (id) => { await blocked.promise; played.push(id); }, { limit: 2 });
  assert.equal(queue.enqueue(1), true);
  assert.equal(queue.enqueue(2), true);
  assert.equal(queue.enqueue(3), false);
  await tick();
  assert.equal(queue.pending, 2);
  blocked.resolve(); await tick();
  assert.deepEqual(played, [1, 2]);
});

test("a decoder failure is reported once and cannot permanently block subsequent audio", async () => {
  const failed = [], played = [];
  const queue = createOrderedAudioQueue(async (id) => {
    if (id === 1) throw new Error("unsupported wav");
    played.push(id);
  }, { onError: (error, id) => failed.push([id, error.message]) });
  queue.enqueue(1); queue.enqueue(2); await tick();
  assert.deepEqual(failed, [[1, "unsupported wav"]]);
  assert.deepEqual(played, [2]);
});

test("clearing before a decoder starts does not decode a discarded buffer", async () => {
  const decoded = [];
  const queue = createOrderedAudioQueue(async (id) => { decoded.push(id); });
  queue.enqueue(1); queue.clear(); await tick();
  assert.deepEqual(decoded, []);
  assert.equal(queue.pending, 0);
});

test("qualification trace is opt-in, bounded and cannot collect transcripts or audio", () => {
  let now = 100;
  const trace = createVoiceDiagnostics(() => now, 2);
  trace.record("call-started");
  assert.deepEqual(trace.snapshot().events, []);
  trace.enable(true);
  now = 110; trace.record("call-started");
  now = 120; trace.record("chunk-received", { audioId: 7, text: "private", audio: new Uint8Array(4) });
  now = 125; trace.record("chunk-scheduled", { audioId: 7, startsInMs: 20 });
  const snapshot = trace.snapshot();
  assert.equal(snapshot.dropped, 1);
  assert.deepEqual(snapshot.events, [
    { event: "chunk-received", atMs: 20, audioId: 7 },
    { event: "chunk-scheduled", atMs: 25, audioId: 7, startsInMs: 20 },
  ]);
  snapshot.events[0].audioId = 99;
  assert.equal(trace.snapshot().events[0].audioId, 7);
  trace.enable(false);
  trace.record("call-closed");
  assert.deepEqual(trace.snapshot(), { enabled: false, dropped: 0, events: [] });
});
