import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { clipLength, sourceAt, validClips, levelAt } from "../src/studioclips.js";
import { platformSpecs, studioPlatforms, validPlatform, safeAreaOf } from "../src/studioplatforms.js";
import { captionLines, remapWords, validWordStyle, validWords, wordsFromCaptions, wordsFromSpeech, type StudioWord } from "../src/studiowords.js";
import { duckBreakpoints, duckGain, speechSpans, validDucking } from "../src/studioducking.js";
import { proposeRetakes, wordCuts } from "../src/studioretakes.js";
import { applyRoughCuts, joinCuts } from "../src/studioroughcut.js";

const dir = mkdtempSync(join(tmpdir(), "sklubot-features-"));
process.env.DATA_DIR = dir;
process.env.DB_PATH = ":memory:";
process.env.NO_SCHEDULER = "1";
const { storeBytes } = await import("../src/computer.js");
const { storyFor } = await import("../src/videostudio.js");

const base = { title: "Feature", scenes: [{ text: "A", seconds: 10, style: "type", media: "" }], aspect: "vertical", audio: "", offset: 0, muted: false };
const word = (start: number, end: number, text: string, extra: Partial<StudioWord> = {}): StudioWord => ({ start, end, text, ...extra });

test("a legacy project loads byte for byte and new fields are optional", () => {
  assert.deepEqual(storyFor("feat-owner", base), base);
  assert.equal(JSON.stringify(storyFor("feat-owner", base)), JSON.stringify(base));
});

test("platform presets match the picture format and are checked by the server", () => {
  for (const p of studioPlatforms) {
    const spec = platformSpecs[p];
    assert.equal(spec.fps, 30);
    assert.equal(spec.loudness, -14);
    const aspect = spec.aspect;
    const story = storyFor("feat-owner", { ...base, aspect, platform: p });
    assert.equal(story?.platform, p);
    const other = aspect === "wide" ? "vertical" : "wide";
    assert.equal(storyFor("feat-owner", { ...base, aspect: other, platform: p }), null, p + " must refuse a mismatched format");
  }
  assert.equal(validPlatform("vimeo"), false);
  assert.equal(validPlatform(undefined), true);
  assert.ok(safeAreaOf("tiktok").bottom > safeAreaOf(undefined).bottom);
});

test("word captions: validation, line breaking, remapping after cuts", () => {
  const words = [word(0, .4, "Bonjour"), word(.5, .9, "à"), word(1, 1.3, "tous."), word(2.2, 2.6, "Voici", { em: true }), word(2.7, 3, "la"), word(3.1, 3.5, "suite")];
  assert.equal(validWords(words, 10), true);
  assert.equal(validWords([word(0, 11, "trop")], 10), false);
  assert.equal(validWords([word(1, .5, "envers")], 10), false);
  assert.equal(validWords([word(0, 1, "x".repeat(200))], 10), false);
  const story = storyFor("feat-owner", { ...base, words, wordStyle: { look: "pop", perLine: 3, place: "bottom", ink: "#ffffff", accent: "#ffd23f" } });
  assert.deepEqual(story?.words, words);
  assert.equal(storyFor("feat-owner", { ...base, words, wordStyle: { look: "spin", perLine: 3, place: "bottom", ink: "#fff", accent: "#000" } }), null);
  assert.equal(validWordStyle({ look: "box", perLine: 5, place: "top", ink: "#ffffff", accent: "#000000" }), false);
  assert.equal(validWordStyle({ look: "box", perLine: 2, place: 0.5, ink: "#ffffff", accent: "#000000" }), true);
  // Lines break at the sentence end and at a long pause, never above the requested count.
  const lines = captionLines(words, 3);
  assert.deepEqual(lines, [[0, 1, 2], [3, 4, 5]]);
  for (const line of captionLines(words, 2)) assert.ok(line.length <= 2);
  // A cut from 0.95 to 2.15 s removes the gap: the following words move back by 1.2 s.
  const moved = remapWords(words, t => t < .95 ? t : t >= 2.15 ? t - 1.2 : null)!;
  assert.equal(moved.length, 5);
  assert.ok(Math.abs(moved[2].start - 1) < 1e-9);
  assert.equal(moved[2].text, "Voici");
  // Estimated words from classic subtitles share each subtitle's time.
  const est = wordsFromCaptions([{ start: 0, end: 2, text: "un deux" }]);
  assert.equal(est.length, 2);
  assert.ok(est[0].end <= est[1].start + 1e-9 && est[1].end <= 2 + 1e-9);
});

test("speech recogniser segments become words; punctuation joins the word before", () => {
  const result = { segments: [
    { start: 0, end: .4, text: " Salut" },
    { start: .4, end: .45, text: "," },
    { start: .5, end: .9, text: " toi" },
    { start: 1, end: 1.5, text: " [Musique]" },
  ] };
  const words = wordsFromSpeech(result, 5);
  assert.deepEqual(words.map(w => w.text), ["Salut,", "toi"]);
});

test("clip speed: length, source time and validation", () => {
  storeBytes("feat-owner", "audio", "voice.wav", Buffer.from("fixture"));
  const clip = { id: "v", name: "Voix", kind: "audio" as const, path: "audio/voice.wav", start: 1, inPoint: 2, outPoint: 6, speed: 2 };
  assert.equal(clipLength(clip), 2);
  assert.equal(sourceAt(clip, 2), 4);
  assert.equal(validClips([clip]), true);
  assert.equal(validClips([{ ...clip, speed: 5 }]), false);
  assert.equal(validClips([{ ...clip, speed: 1 }]), false, "×1 is written by leaving the field out");
  assert.equal(validClips([{ ...clip, speed: undefined, pitch: true }]), false);
  const picture = { ...clip, kind: "visual" as const, path: "uploads/rush.mp4" };
  assert.equal(validClips([{ ...picture, zoom: [{ t: 3, scale: 1.5, x: .5, y: .5 }] }]), true);
  assert.equal(validClips([{ ...picture, zoom: [{ t: 3, scale: 4, x: .5, y: .5 }] }]), false);
  assert.equal(validClips([{ ...picture, zoom: [{ t: 4, scale: 1.5, x: .5, y: .5 }, { t: 3, scale: 1, x: .5, y: .5 }] }]), false, "zoom steps are in order");
  const story = storyFor("feat-owner", { ...base, clips: [clip] });
  assert.equal(story?.clips?.[0].speed, 2);
  // Ownership: another bot cannot point at this file.
  assert.equal(storyFor("feat-other", { ...base, clips: [clip] }), null);
});

test("voice cleaning keeps the original path and refuses a foreign one", () => {
  storeBytes("feat-owner", "audio", "voice-voix-medium.m4a", Buffer.from("fixture"));
  const clip = { id: "c", name: "Voix", kind: "audio" as const, path: "audio/voice-voix-medium.m4a", start: 0, inPoint: 0, outPoint: 2, clean: "medium" as const, cleanOf: "audio/voice.wav" };
  const story = storyFor("feat-owner", { ...base, clips: [clip] });
  assert.equal(story?.clips?.[0].cleanOf, "audio/voice.wav");
  assert.equal(storyFor("feat-owner", { ...base, clips: [{ ...clip, cleanOf: "audio/missing.wav" }] }), null);
  assert.equal(validClips([{ ...clip, path: "audio/voice.wav" }]), false, "a cleaned clip plays an m4a");
});

test("music ducking: validation, spans and breakpoints", () => {
  assert.equal(validDucking({ db: 12, tracks: ["music"] }), true);
  assert.equal(validDucking({ db: 40, tracks: ["music"] }), false);
  assert.equal(validDucking({ db: 12, tracks: ["music", "music"] }), false);
  const spans = speechSpans({ words: [word(1, 2, "a"), word(2.3, 3, "b"), word(6, 7, "c")], scenes: [{ seconds: 10 }] }, ["music"]);
  assert.deepEqual(spans, [{ start: 1, end: 3 }, { start: 6, end: 7 }]);
  assert.ok(Math.abs(duckGain(spans, 12, 2) - Math.pow(10, -12 / 20)) < 1e-9);
  assert.equal(duckGain(spans, 12, 4.5), 1);
  const points = duckBreakpoints(spans, 12, 10);
  assert.ok(points.length > 4);
  for (let i = 1; i < points.length; i++) assert.ok(points[i][0] > points[i - 1][0]);
  // A deleted clip left in the list is dropped, not refused.
  assert.deepEqual(storyFor("feat-owner", { ...base, ducking: { db: 12, tracks: ["music", "ghost"] } })?.ducking, { db: 12, tracks: ["music"] });
});

test("retake detection keeps the last complete attempt and removes fillers and pauses", () => {
  const words = [
    word(0, .3, "Aujourd'hui"), word(.35, .6, "je"), word(.65, .9, "vais"),
    word(2, 2.3, "euh"),
    word(3, 3.3, "Aujourd'hui"), word(3.35, 3.6, "je"), word(3.65, 3.9, "vais"), word(3.95, 4.3, "parler"), word(4.35, 4.8, "vidéo."),
    word(6.5, 6.8, "Merci"), word(6.85, 7.2, "beaucoup."),
  ];
  const cuts = proposeRetakes({ words, length: 8, strength: "normal" });
  const reasons = new Set(cuts.map(c => c.reason));
  assert.ok(cuts.some(c => c.start <= 2 + 1e-6 && c.end >= 2.3 - 1e-6), "euh is removed");
  assert.ok(reasons.has("retake") || reasons.has("restart"), "the first, abandoned attempt is a retake");
  // The complete sentence stays.
  for (const w of words.slice(4, 9)) assert.ok(!cuts.some(c => c.start < w.end - .02 && c.end > w.start + .02), w.text + " must be kept");
  // Gentle cuts no retakes; tight cuts at least as much time as normal.
  const gentle = proposeRetakes({ words, length: 8, strength: "gentle" });
  assert.ok(!gentle.some(c => c.reason === "retake"));
  const total = (list: { start: number; end: number }[]) => list.reduce((s, c) => s + c.end - c.start, 0);
  assert.ok(total(proposeRetakes({ words, length: 8, strength: "tight" })) >= total(cuts) - 1e-9);
  // Removing every word is refused.
  assert.throws(() => proposeRetakes({ words, length: 8, strength: "normal", redo: [{ start: 0, end: 8 }] }), /ALL_WORDS/);
  // Tapped words become cuts that join the proposals.
  const manual = wordCuts(words, new Set([9, 10]), 8);
  assert.ok(manual.length >= 1 && manual.every(c => c.reason === "manual"));
  assert.ok(joinCuts([...cuts, ...manual]).length <= cuts.length + manual.length);
});

test("applying cuts moves the words with the picture", () => {
  storeBytes("feat-owner", "uploads", "rush.mp4", Buffer.from("fixture"));
  const words = [word(0, .5, "Un"), word(2, 2.5, "deux"), word(4, 4.5, "trois")];
  const clip = { id: "rush", name: "Rush", kind: "visual", path: "uploads/rush.mp4", start: 0, inPoint: 0, outPoint: 5 };
  const story = { ...base, scenes: [{ text: "", seconds: 5, style: "capture", media: "" }], clips: [clip], words,
    roughCut: { cuts: [{ start: .6, end: 1.9, reason: "pause" as const }], highlights: [] } } as any;
  const result = applyRoughCuts(story, story.roughCut, new Set([0]));
  assert.ok(result, "cuts apply");
  const moved = (result as any).words as StudioWord[];
  assert.equal(moved.length, 3);
  assert.ok(Math.abs(moved[1].start - (2 - 1.3)) < 1e-6);
});

test("compositing survives bot edits, splitting, saving and reopening only on the owning desktop", async () => {
  const { applyOps, describeStory } = await import("../src/studioops.js");
  storeBytes("feat-owner", "uploads", "screen.mp4", Buffer.from("fixture"));
  const c = { id: "guest", kind: "visual", name: "Guest", path: "uploads/screen.mp4", start: 1, inPoint: 0, outPoint: 5 };
  const story = storyFor("feat-owner", { ...base, clips: [c] })!;
  const chroma = { color: "#00ff00", tolerance: .25, softness: .1, spill: .5 };
  const set = { chroma, crop: { left: .1, right: .2, top: .08, bottom: 0 }, shape: "diamond", blend: "screen", rotation: -45, flipX: true };
  const edited = applyOps(story, [
    { op: "update", id: c.id, set },
    { op: "keyframe", id: c.id, at: 1.5, property: "rotation", value: 120 },
    { op: "split", id: c.id, at: 3 },
  ], () => "guest2").story;
  const saved = storyFor("feat-owner", JSON.parse(JSON.stringify(edited)))!;
  assert.equal(saved.clips?.length, 2);
  assert.equal(saved.clips?.[0].keys?.[0].rotation, 120);
  for (const clip of saved.clips!) assert.deepEqual({ ...clip, ...set }, clip);
  assert.match(JSON.stringify(describeStory(saved, 2)), /#00ff00/);
  assert.equal(storyFor("feat-other", saved), null);
  const cleared = applyOps(saved, [{ op: "update", id: c.id, set: { chroma: null, flipX: false } }], () => "x").story;
  assert.equal(cleared.clips![0].chroma, undefined);
  assert.equal(cleared.clips![0].flipX, undefined);
  assert.deepEqual(cleared.clips![1].chroma, chroma);
  for (const patch of [{ crop: { ...set.crop, left: .81 } }, { rotation: NaN }, { rotation: -361 }, { flipY: 1 }, { blend: "copy" }, { shape: "url" },
    { keys: [{ t: 0, rotation: 361 }] }, ...[null, {}, { ...chroma, color: "red" }, { ...chroma, extra: 1 },
      { ...chroma, tolerance: -1 }, { ...chroma, softness: Infinity }, { ...chroma, spill: 1.2 }].map(chroma => ({ chroma }))]) {
    assert.equal(validClips([{ ...c, ...patch }]), false);
  }
  for (const [k,v] of Object.entries(set)) assert.equal(validClips([{ ...c, kind: "audio", [k]: v }]), false);
});

test("audio levels follow the source through speed and trims and are bounded", () => {
  const levels = [{ t: 2, gain: 0 }, { t: 4, gain: 1 }, { t: 6, gain: .5 }];
  const c = { id: "sound", kind: "audio", name: "Music", path: "audio/song.wav", start: 5, inPoint: 2, outPoint: 6, speed: 2, levels };
  storeBytes("feat-owner", "audio", "song.wav", Buffer.from("fixture"));
  assert.deepEqual(storyFor("feat-owner", { ...base, clips: [c] })?.clips?.[0].levels, levels);
  assert.deepEqual([4,5,5.5,6,6.5,7,8].map(t => levelAt(levels, sourceAt(c, t))), [0,0,.5,1,.75,.5,.5]);
  for (const bad of [[], [...levels].reverse(), [...levels, ...levels], [{ t: 0, gain: 1.01 }], [{ t: -1, gain: 1 }], Array.from({length: 33}, (_, t) => ({t, gain: 1}))])
    assert.equal(validClips([{ ...c, levels: bad }]), false);
  assert.equal(validClips([{ ...c, kind: "visual", path: "uploads/screen.mp4" }]), false);
});
