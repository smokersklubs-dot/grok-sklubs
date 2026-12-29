import assert from "node:assert/strict";
import { test } from "node:test";
import { applyAnimatedCaptionLook, applyClassicCaptionLook } from "../src/lib/studioCaptionLook.ts";
import { studioWordLooks } from "../../server/src/studiowords.ts";
import { validStory } from "../src/lib/studioStory.ts";

const story = { title: "Captions", scenes: [{ text: "Title", seconds: 5, style: "type", media: "" }], aspect: "wide", audio: "", offset: 0, muted: false, captions: [{ start: 0.6, end: 2.45, text: "Bonjour le monde" }] };

test("every native animated look can be applied directly from subtitle cues without changing source or duration", () => {
  for (const look of studioWordLooks) {
    const next = applyAnimatedCaptionLook(story, look);
    assert.ok(next, look);
    assert.equal(validStory(next), true);
    assert.deepEqual(next.captions, story.captions);
    assert.equal(next.wordStyle.look, look);
    assert.deepEqual(next.words.map(w => w.text), ["Bonjour", "le", "monde"]);
    assert.equal(next.words[0].start, 0.6);
    assert.equal(next.words.at(-1).end, 2.45);
    assert.equal(story.wordStyle, undefined);
  }
});
test("classic and animated switching retains real word timestamps, manual edits and original cues", () => {
  const withWords = { ...story, words: [{ start: 0.75, end: 1.01, text: "Bonjour", em: true }, { start: 1.7, end: 2.2, text: "monde", br: true }] };
  const animated = applyAnimatedCaptionLook(withWords, "karaoke");
  assert.ok(animated);
  const classic = applyClassicCaptionLook(animated, "amber");
  assert.equal(classic.wordStyle, undefined);
  assert.deepEqual(classic.words, withWords.words);
  assert.deepEqual(classic.captions, story.captions);
  assert.deepEqual(applyAnimatedCaptionLook(classic, "typewriter").words, withWords.words);
});
test("no words or unsafe estimation cannot create phantom text or drop words", () => {
  assert.equal(applyAnimatedCaptionLook({ ...story, captions: [] }, "highlight"), null);
  assert.equal(applyAnimatedCaptionLook({ ...story, captions: [{start: 0.1, end: 2, text: "a".repeat(45)}] }, "highlight"), null);
});
