// The bot's voice in a call goes through a louder stage (pre-gain + limiter): louder on iPhone, without clipping.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = readFileSync(new URL("../src/lib/voice.ts", import.meta.url), "utf8");

test("the voice is boosted between +6 and +10 dB, then limited", () => {
  const boost = Number(/VOICE_BOOST = ([\d.]+)/.exec(src)?.[1]);
  const db = 20 * Math.log10(boost);
  assert.ok(db >= 6 && db <= 10, `boost ${db.toFixed(1)} dB`);
  assert.match(src, /createDynamicsCompressor\(\)/);
  const ratio = Number(/output\.ratio\.value = ([\d.]+)/.exec(src)?.[1]);
  const threshold = Number(/output\.threshold\.value = (-?[\d.]+)/.exec(src)?.[1]);
  assert.ok(ratio >= 12, "limiter, not a soft compressor");
  assert.ok(threshold <= -3, "peaks stay under full scale");
});

test("playback and the mouth's meter both go through the louder stage", () => {
  assert.match(src, /gain\.connect\(loud\.input\)/);
  assert.match(src, /loud\.output\.connect\(ctx\.destination\)/);
  assert.match(src, /loud\.output\.connect\(outputMeter\)/);
  assert.doesNotMatch(src, /gain\.connect\(ctx\.destination\)/, "no unboosted path to the speaker");
});

test("a context still stopped after the microphone opens is replaced", () => {
  assert.match(src, /if \(ctx\.state !== "running" && opening === attempt\) \{[\s\S]{0,200}ctx = new AudioContext\(\)/);
});
