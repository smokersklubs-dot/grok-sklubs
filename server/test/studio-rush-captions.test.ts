import assert from "node:assert/strict";
import { after, test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const dataDir=mkdtempSync(join(tmpdir(),"ollobu-studio-rush-"));
process.env.DATA_DIR=dataDir;process.env.DB_PATH=":memory:";
after(()=>rmSync(dataDir,{recursive:true,force:true}));
const { captionsFromSpeech, validCaptions } = await import("../src/studiocaptions.js");
const { validClips } = await import("../src/studioclips.js");

test("transcription retains the speech timing, gaps and usable tail inside the cut", () => {
  const captions = captionsFromSpeech({ segments: [
    { start: 0, end: 0.4, text: "[SILENCE]" },
    { start: 0.65, end: 1.75, text: "  On tourne. " },
    { start: 3.2, end: 8, text: "On exporte." },
  ] }, 5);
  assert.deepEqual(captions, [
    { start: 0.65, end: 1.75, text: "On tourne." },
    { start: 3.2, end: 5, text: "On exporte." },
  ]);
  assert.equal(validCaptions([...captions, { start: 4, end: 5, text: "Chevauchement" }], 5), false);
  assert.throws(() => captionsFromSpeech({ text: "No time codes" }, 5), /timestamps/);
});

test("video and original audio can share the same source trim without accepting an external path", () => {
  const source = { start: 0, inPoint: 12, outPoint: 21, name: "Rush", path: "uploads/rush.mp4" };
  assert.equal(validClips([{ ...source, id: "image", kind: "visual", fit: "cover" }, { ...source, id: "son", kind: "audio" }]), true);
  assert.equal(validClips([{ ...source, id: "son", kind: "audio", path: "https://example.test/rush.mp4" }]), false);
  assert.equal(validClips([{ ...source, id: "son", kind: "audio", fit: "cover" }]), false);
});

test("timed cues preserve one recognizer segment without fabricating word boundaries", async () => {
  const { wordsFromSpeech } = await import("../src/studiowords.js");
  const result = { segments: [{ start: .5, end: 2, text: "Bien le bonjour" }] };
  assert.deepEqual(wordsFromSpeech(result, 5), []);
  assert.deepEqual(captionsFromSpeech(result, 5), [{ start: .5, end: 2, text: "Bien le bonjour" }]);
});

test("Chinese segment text is never truncated or converted into invented word times", async () => {
  const { wordsFromSpeech } = await import("../src/studiowords.js");
  const chinese = "你好世界我们今天要讨论如何完整地保留所有字幕内容并且精确地尊重语音转录服务返回的每一个时间区间。";
  const result = { segments: [{ start: 1, end: 5, text: chinese }] };
  assert.ok(chinese.length > 40);
  assert.deepEqual(wordsFromSpeech(result, 5), []);
  assert.deepEqual(captionsFromSpeech(result, 5), [{ start: 1, end: 5, text: chinese }]);
});

test("overlong speech cue is rejected, never silently truncated or given invented subcue timings", () => {
  const text = "long ".repeat(45).trim();
  assert.throws(() => captionsFromSpeech({ segments: [{ start: 0, end: 5, text }] }, 5), /timestamps/);
});

test("explicitly estimated animated words never silently truncate a cue", async () => {
  const { wordsFromCaptions } = await import("../src/studiowords.js");
  const original = "长".repeat(41);
  assert.deepEqual(wordsFromCaptions([{ start: 0, end: 2, text: original }]), []);
  assert.deepEqual(wordsFromCaptions([{ start: 0, end: 2, text: "une phrase" }]).map(word=>word.text), ["une", "phrase"]);
});
