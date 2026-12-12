import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { compileSeries, directions, type Episode } from "../src/studioseries.js";
Object.assign(process.env, {
  DATA_DIR: mkdtempSync(join(tmpdir(), "series-test-")),
  DB_PATH: ":memory:",
  SESSION_SECRET: "studio-series-test-only-local-secret",
  NO_SCHEDULER: "1",
  HOSTED_MODE: "0",
  DEFAULT_MODEL: "workflow-test:review",
});
const { users, bots } = await import("../src/store.js");
const { storeBytes } = await import("../src/computer.js");
const { studioSeriesTool } = await import("../src/studioseriestool.js");
const { studioPlanTools } = await import("../src/studioplantools.js");
const { storyFor, storedStory } = await import("../src/videostudio.js");
const owner = users.create("series@example.test", "Owner", "unused", "fr");
const bot = bots.create(owner.id, { name: "Director", model: "workflow-test:review" });
const other = users.create("test@example.test", "Peer", "unused", "en");
const peer = bots.create(other.id, { name: "Peer", model: "workflow-test:review" });
const media = storeBytes(bot.id, "uploads", "a.mp4", Buffer.alloc(64)).path;
const path = storeBytes(bot.id, "uploads", "beat.wav", Buffer.alloc(64)).path;
const ctx = { bot, user: owner, depth: 0, signal: new AbortController().signal };
const ep: Episode = {
  title: "Arrival",
  direction: "vlog",
  platforms: ["reels", "youtube", "square"],
  shots: [
    { media, from: 1, to: 5.25, text: "Journey", captions: [{ start: 0.2, end: 2, text: "Real speech" }] },
    { media, from: 8, to: 18, sound: "silent", sfx: { path, seconds: 0.4 } },
  ],
  music: { path, seconds: 30, bpm: 120 },
};
test("all ten directions and five platforms survive native story validation", () => {
  for (const direction of Object.keys(directions) as Episode["direction"][]) {
    const { drafts } = compileSeries([{ ...ep, direction, platforms: ["youtube", "square", "tiktok", "shorts", "reels"] }]);
    assert.equal(drafts.length, 5);
    for (const d of drafts) assert.ok(storyFor(bot.id, d.story), direction);
  }
});
test("dialogue is preserved, silent insert ends on beat and SFX starts at the cut", () => {
  const d = compileSeries([ep]).drafts[0];
  assert.equal(d.duration, 9.5);
  assert.equal(d.story.clips![0].inPoint, 1);
  assert.equal(d.story.clips![0].outPoint, 5.25);
  assert.equal(d.story.clips![1].start, 4.25);
  assert.deepEqual(d.story.ducking?.tracks, ["fx-1", "score"]);
  assert.equal(d.story.captions![0].text, "Real speech");
});
test("long chapters reset cues, not soundtrack position", () => {
  const shots = Array.from({ length: 75 }, () => ({ media, from: 0, to: 10, captions: [{ start: 0, end: 2, text: "A" }] }));
  const { drafts, warnings } = compileSeries([{ ...ep, platforms: ["youtube"], music: { path, seconds: 750 }, shots }]);
  assert.ok(drafts.length >= 3 && warnings.length);
  assert.equal(
    drafts.reduce((a, d) => a + d.duration, 0),
    750,
  );
  for (const d of drafts) {
    assert.ok(d.duration <= 300 && storyFor(bot.id, d.story));
    assert.equal(d.story.clips!.at(-1)!.inPoint, d.start);
    assert.equal(d.story.captions![0].start, 0);
  }
});
test("measured beats and manual split", () => {
  const d = compileSeries([
    { ...ep, music: { path, seconds: 12, beats: [0, 4.25, 9.14] }, shots: [ep.shots[0], { ...ep.shots[1], chapter: true }] },
  ]).drafts[1];
  assert.equal(d.duration, 4.89);
  assert.equal(d.story.clips![0].start, 0);
});
test("invalid inputs fail closed", () => {
  for (const bad of [
    { from: -1 },
    { to: NaN },
    { media: "uploads/../x.mp4" },
    { focus: { x: 1.5, y: 0 } },
    { captions: [{ text: "x", start: 0, end: 10 }] },
  ])
    assert.throws(() => compileSeries([{ ...ep, shots: [{ ...ep.shots[0], ...bad }] }]));
  assert.throws(() => compileSeries([{ ...ep, music: { path, seconds: 2 } }]));
  assert.throws(() => compileSeries(Array(21).fill(ep)));
});
test("native registration, private drafts, isolation and preflight", async () => {
  assert.ok(studioPlanTools.includes(studioSeriesTool));
  const run = (action: string, e = ep, c = ctx) => studioSeriesTool.run({ action, episodes: [e] }, c);
  assert.equal((await run("create", ep, { ...ctx, bot: peer, user: other })).isError, true);
  assert.equal((await run("create", ep, { ...ctx, user: other })).isError, true);
  assert.match((await run("preview")).content, /Nothing saved/);
  const result = await run("create");
  assert.ok(!result.isError, result.content);
  const names = result.content.match(/artifact-video-[a-f0-9-]+/g)!;
  assert.equal(names.length, 3);
  for (const name of names) {
    assert.ok(storedStory(bot.id, "artifacts/" + name + ".html"));
    assert.equal(storedStory(peer.id, "artifacts/" + name + ".html"), null);
  }
});
test("long takes preserve audio and split crossing subtitles without repeating titles", () => {
  const shot = { media, from: 30, to: 750, text: "Intro", captions: [{ start: 59, end: 62, text: "Continue" }] };
  const { drafts } = compileSeries([{ ...ep, music: undefined, platforms: ["youtube"], shots: [shot] }]);
  const scenes = drafts.flatMap((d) => d.story.scenes);
  assert.equal(scenes.length, 12);
  assert.equal(scenes.at(-1)?.mediaIn, 690);
  assert.equal(scenes.filter((s) => s.text).length, 1);
  assert.equal(
    drafts.reduce((a, d) => a + d.duration, 0),
    720,
  );
  assert.equal(drafts[0].story.captions![1].end, 62);
  for (const d of drafts) assert.ok(storyFor(bot.id, d.story));
});

test("a finished edit requires music, rough drafts are labelled, explicit direct sound stays available", async () => {
  const raw = { ...ep, music: undefined, platforms: ["reels"] };
  const run = (action: string, e: object) => studioSeriesTool.run({ action, episodes: [e] }, ctx);
  assert.match((await run("preview", raw)).content, /ROUGH CUT - NO MUSIC/);
  assert.equal((await run("create", { ...raw, finish: "produced" })).isError, true);
  assert.match((await run("preview", { ...raw, finish: "direct" })).content, /direct sound requested/);
  const result = await run("create", { ...ep, finish: "produced" });
  const name = result.content.match(/artifact-video-[a-f0-9-]+/)![0];
  const story = storedStory(bot.id, "artifacts/" + name + ".html")!;
  assert.ok(story.effects?.length && story.scenes[1].transition);
  assert.ok(story.clips?.some((c) => c.id === "score" && c.path === path));
});
