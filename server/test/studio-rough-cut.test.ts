import assert from "node:assert/strict";
import { test } from "node:test";
import { reviewRush } from "../src/studioroughanalysis.js";
import { applyRoughCuts, roughSource, validRoughReview, type RoughReview } from "../src/studioroughcut.js";
import { validClips } from "../src/studioclips.js";
import { validCaptions } from "../src/studiocaptions.js";
import { timelineComposition, validStudioMotion } from "../src/studiomotion.js";
import type { StudioStory } from "../src/videostudio.js";

const clip = { name: "Rush", path: "uploads/rush.mp4", start: 0, inPoint: 10, outPoint: 20 };
const story: StudioStory = {
  title: "Test", aspect: "wide", audio: "", offset: 0, muted: false,
  scenes: [{ text: "", media: "", seconds: 10, style: "capture" }],
  clips: [{ ...clip, id: "rush-video", kind: "visual", fit: "cover" }, { ...clip, id: "rush-audio", kind: "audio" }],
  captions: [{ start: .5, end: 4, text: "Premier passage." }, { start: 6.1, end: 8.6, text: "Deuxième passage." }],
  motion: { type: "timeline", placement: "lower", start: 4.5, end: 7.5, title: "Étapes", steps: ["Un", "Deux"] },
};
const review: RoughReview = {
  cuts: [{ start: 2, end: 3, reason: "silence" }, { start: 4, end: 6, reason: "filler" }], highlights: [],
};

test("analyzes PCM and identifies a pause, an isolated filler and a repeated start", () => {
  const pcm = Buffer.alloc(16000 * 2 * 10);
  for (let i = 0; i < pcm.length / 2; i++) {
    const time = i / 16000;
    if (time < 1 || time >= 2.2) pcm.writeInt16LE(Math.round(6000 * Math.sin(i / 9)), i * 2);
  }
  const captions = [
    { start: 2.8, end: 3.2, text: "Euh…" },
    { start: 4, end: 5, text: "Je vous montre" },
    { start: 5.2, end: 7.3, text: "Je vous montre le sachet et son zip." },
  ];
  const result = reviewRush(pcm, 10, captions);
  assert.equal(validRoughReview(result, 10), true);
  assert.deepEqual(result.cuts.map(cut => cut.reason), ["silence", "filler", "restart"]);
  assert.deepEqual(result.cuts[0], { start: 1.15, end: 2.05, reason: "silence" });
  assert.equal(result.highlights[0]?.time, 5.2);
  assert.deepEqual(reviewRush(Buffer.alloc(320000), 10, []), { cuts: [], highlights: [] });
});

test("applies only the accepted cut, keeping both tracks and timed overlays synchronized", () => {
  const result = applyRoughCuts(story, review, new Set([1]));
  assert.ok(result && result.clips && result.captions && result.motion);
  assert.equal(result.scenes[0].seconds, 8);
  assert.deepEqual(result.clips.map(c => [c.kind, c.start, c.inPoint, c.outPoint]), [
    ["visual", 0, 10, 14], ["audio", 0, 10, 14], ["visual", 4, 16, 20], ["audio", 4, 16, 20],
  ]);
  assert.equal(validClips(result.clips), true);
  assert.equal(validCaptions(result.captions, 8), true);
  assert.equal(validStudioMotion(result.motion, 8), true);
  assert.equal(result.captions[1].start, 4.1);
  assert.equal(result.motion.placement, "lower");
  assert.match(timelineComposition(result.motion, "vertical"), /class="hf-track hf-lower"/);
  assert.equal(result.motion.start, 4);
  assert.equal(result.motion.end, 5.5);
  assert.equal(story.clips?.[0].outPoint, 20);
  assert.equal(applyRoughCuts(story, review, new Set([3])), null);
  assert.equal(roughSource({ ...story, audio: "audio/sound.wav" }), null);
});
