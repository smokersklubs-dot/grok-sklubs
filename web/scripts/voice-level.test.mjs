import test from "node:test";
import assert from "node:assert/strict";
import { createAudioLevelSource } from "../src/lib/audioLevel.ts";
import { getVoiceLevel, voiceAudioStarted, voiceStarted, voiceStopped } from "../src/lib/voiceLevel.ts";

test("measured speech follows sound, silence and lower playback volume", () => {
  let time = 0;
  let amplitude = 0;
  const read = createAudioLevelSource({
    fftSize: 1024,
    getFloatTimeDomainData(samples) {
      // A waveform with both signs, representing the signal after playback gain.
      for (let i = 0; i < samples.length; i++) samples[i] = i % 2 ? amplitude : -amplitude;
    },
  }, () => time);
  const advance = (ms) => { time += ms; return read(); };
  assert.equal(advance(100), 0, "queued audio before playback must stay still");
  amplitude = 0.16;
  const talking = advance(250);
  assert.ok(talking > 0.5 && talking < 0.8);
  assert.equal(read(), talking, "another avatar in the same frame must not speed up the envelope");
  amplitude *= 0.15;
  const ducked = advance(500);
  assert.ok(ducked < talking / 4, "ducking must reduce the character's expression");
  amplitude = 0;
  assert.equal(advance(1000), 0, "a pause must close the expression instead of simulating syllables");
  amplitude = 1;
  const loud = advance(500);
  assert.ok(loud > 0.99 && loud <= 1);
});

test("measured audio stops immediately and does not leak into browser speech", () => {
  let calls = 0;
  voiceAudioStarted(() => { calls++; return 0.7; });
  assert.equal(getVoiceLevel(), 0.7);
  voiceStopped();
  assert.equal(getVoiceLevel(), 0);
  assert.equal(calls, 1, "stopping must detach the closed audio context");
  voiceAudioStarted(() => { calls++; return 0; });
  assert.equal(getVoiceLevel(), 0, "measured silence must remain silence");
  const beforeFallback = calls;
  voiceStarted();
  assert.ok(getVoiceLevel() > 0, "browser speech keeps its existing fallback");
  assert.equal(calls, beforeFallback);
  voiceStopped();
});

test("an invalid or out-of-range meter cannot break the avatar", () => {
  for (const [input, expected] of [[NaN, 0], [Infinity, 0], [-1, 0], [3, 1]]) {
    voiceAudioStarted(() => input);
    assert.equal(getVoiceLevel(), expected);
  }
  voiceStopped();
});
