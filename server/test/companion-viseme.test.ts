import test from "node:test";
import assert from "node:assert/strict";
import { wavOf } from "../src/voice/vad.ts";
import { SpeechQueue, type Tts } from "../src/voice/speechqueue.ts";
import { localVisemeAligner } from "../src/voice/visemeAligner.ts";
import { rhubarbTrack } from "../src/clientshared/companionVisemes.ts";

const wav = wavOf(new Int16Array(8000), 16000);
const track = rhubarbTrack({ mouthCues: [{ start: 0, end: 0.5, value: "A" }] }, 500)!;

test("exact WAV and optional aligned track are delivered together, no change to legacy audio", async () => {
  const calls: unknown[][] = [];
  const output = { audio: (...args: unknown[]) => calls.push(args), error: (e: unknown) => { throw e; } };
  const tts = async () => wav;
  const q = new SpeechQueue(tts, output, async (input) => { assert.equal(input, wav); return track; });
  q.enqueue("test"); await q.idle();
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], [1, wav, "test", track]);
  const legacy = new SpeechQueue(tts, output);
  legacy.enqueue("legacy"); await legacy.idle();
  assert.deepEqual(calls[1], [1, wav, "legacy"]);
  const invalid = new SpeechQueue(tts, output, async () => ({ ...track, durationMs: 2000 }));
  invalid.enqueue("invalid"); await invalid.idle();
  assert.deepEqual(calls[2], [1, wav, "invalid"]);
  assert.equal(localVisemeAligner(undefined), undefined);
  assert.equal(localVisemeAligner("relative/path"), undefined);
});

test("streaming does not guess phonemes from a partial sentence", async () => {
  const tts: Tts = Object.assign(async () => wav, { stream: async function* () { yield wav; } });
  let count = 0, aligned = 0;
  const q = new SpeechQueue(tts, { audio: (...args) => { count++; assert.equal(args.length, 3); }, error: e => { throw e; } },
    async () => { aligned++; return track; });
  q.enqueue("stream"); await q.idle();
  assert.equal(count, 1); assert.equal(aligned, 0);
});
