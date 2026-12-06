import assert from "node:assert/strict";
import { test } from "node:test";
import { captionsFromSpeech, validCaptions } from "../src/studiocaptions.js";
import { validClips } from "../src/studioclips.js";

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
