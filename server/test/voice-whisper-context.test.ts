import { test } from "node:test";
import assert from "node:assert/strict";
import { Vad, wavOf } from "../src/voice/vad.js";
import { whisperFields, whisperText } from "../src/voice/whisper-context.js";

const wav = (ms: number) => wavOf(new Int16Array(16 * ms));
test("a pause can suppress a duplicate preview without discarding the end of the command", () => {
  const vad = new Vad();
  const say = new Int16Array(1600).fill(6000);
  assert.equal(vad.push(say)[0]?.type, "start");
  assert.deepEqual(vad.push(new Int16Array(1920)), []);
  assert.equal(vad.trailingSilenceMs, 120);
  assert.equal(vad.isSpeaking, true);
  vad.push(say);
  assert.equal(vad.trailingSilenceMs, 0);
  const end = vad.push(new Int16Array(12800))[0];
  assert.ok(end?.type === "end");
  assert.equal(end.audio.length, 2 * say.length + 1920 + 12800);
  assert.equal(vad.trailingSilenceMs, 0);
});
const ctx = (audio: Buffer) => whisperFields(audio, "fr", true, true, true).audio_ctx;
test("short French speech retains every sample and at least a second of encoder padding", () => {
  for (const ms of [250, 1560, 2000, 2001, 3460, 4000, 6500, 9000]) {
    const audio = wav(ms), copy = Buffer.from(audio);
    assert.equal(ctx(audio), "512");
    assert.ok(Number(ctx(audio)) * 20 >= ms + 1000);
    assert.deepEqual(audio, copy);
  }
});
test("the private server resets its context for long dictation, other languages, unknown formats and long speech", () => {
  for (const audio of [Buffer.alloc(10), wav(249), wav(9001), wav(30000), wavOf(new Int16Array(32000), 48000)]) {
    assert.equal(ctx(audio), "0");
  }
  for (const pos of [0,4,8,12,16,20,22,24,28,32,34,36,40]) {
    const audio = wav(1600);
    audio[pos] ^= 1;
    assert.equal(ctx(audio), "0");
  }
  // A short dictation piece (mode dictée cuts at pauses) is as fast as a call segment; a long clip is not.
  assert.equal(whisperFields(wav(1600), "fr", true, false, true).audio_ctx, "512");
  assert.equal(whisperFields(wav(30000), "fr", true, false, true).audio_ctx, "0");
  for (const lang of ["en", "auto", ""]) assert.equal(whisperFields(wav(1600), lang, true, true, true).audio_ctx, "0");
});
test("custom endpoints are untouched and private calls always reset transcription history", () => {
  const before = { response_format: "json", temperature: "0.0", language: "fr" };
  assert.deepEqual(whisperFields(wav(1000), "fr", false, true, true), before);
  assert.deepEqual(whisperFields(wav(1000), "fr", true, true, false), { ...before, no_context: "true" });
  assert.equal(whisperFields(wav(1000), "fr", true, true, true).no_context, "true");
});
test("noise descriptions cannot become a spoken command or an approval", () => {
  for (const text of ["*Bip*", " *Bruits de la vache* ", "...", "[musique]", "(applaudissements)", 0, null]) {
    assert.equal(whisperText(text), "");
  }
  for (const text of ["Arrête !", "Ne t’arrête pas.", "Ne valide surtout pas cette commande.", "Lis (oui)"]) {
    assert.equal(whisperText(text), text);
  }
});
