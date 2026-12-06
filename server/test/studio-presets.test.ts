import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "sklubot-presets-"));
process.env.DB_PATH = ":memory:";
process.env.SESSION_SECRET = "presets-tests-local-secret-0000000";
process.env.NO_SCHEDULER = "1";
process.env.HOSTED_MODE = "0";
const { users, bots } = await import("../src/store.js");
const { storeBytes } = await import("../src/computer.js");
const { storyFor, videoStudioTool, updateVideoStudio } = await import("../src/videostudio.js");
const { pageFiles, pageVersions } = await import("../src/pagefiles.js");
const { snapCutsToBeats, studioTransitions, studioCameras, studioTextStyles, studioLooks } = await import("../src/studiopresets.js");
const { directScenes } = await import("../src/studiomontage.js");

const owner = users.create("presets@example.test", "Owner", "unused", "fr");
const bot = bots.create(owner.id, { name: "Monteur" });
const other = bots.create(users.create("presets-other@example.test", "Other", "unused", "fr").id, { name: "Autre" });
storeBytes(bot.id, "uploads", "plage.jpg", Buffer.from("jpeg"));
storeBytes(bot.id, "uploads", "rush.mp4", Buffer.from("mp4"));
storeBytes(bot.id, "uploads", "musique.mp3", Buffer.from("mp3"));
const legacy = { title: "Film", aspect: "vertical", audio: "", offset: 0, muted: false,
  scenes: [{ text: "Bonjour", seconds: 2, style: "editorial", media: "" }] };
const context = { bot, user: owner, depth: 0, signal: new AbortController().signal, origin: "user" as const };

test("a project saved before the presets reads back byte for byte, and every preset survives a save", () => {
  const read = storyFor(bot.id, legacy)!;
  assert.deepEqual(read, legacy);
  assert.equal(JSON.stringify(read.scenes), JSON.stringify(legacy.scenes), "no field is added to a legacy shot");
  for (const transition of studioTransitions) for (const camera of studioCameras) for (const textStyle of studioTextStyles) {
    const scene = { ...legacy.scenes[0], media: "uploads/plage.jpg", transition, camera, textStyle, focus: { x: 0.3, y: 0.6 }, mediaIn: 1.5 };
    assert.deepEqual(storyFor(bot.id, { ...legacy, scenes: [scene] })?.scenes[0], scene);
  }
  for (const look of studioLooks) assert.equal(storyFor(bot.id, { ...legacy, look })?.look, look);
  assert.deepEqual(storyFor(bot.id, { ...legacy, beats: [0.5, 1, 1.5] })?.beats, [0.5, 1, 1.5]);
  for (const bad of [{ transition: "wipe" }, { camera: "orbit" }, { textStyle: "neon" }, { focus: { x: 2, y: 0 } }, { mediaIn: -1 }])
    assert.equal(storyFor(bot.id, { ...legacy, scenes: [{ ...legacy.scenes[0], ...bad }] }), null, JSON.stringify(bad));
  assert.equal(storyFor(bot.id, { ...legacy, look: "sepia" }), null);
  assert.equal(storyFor(bot.id, { ...legacy, beats: [2, 1] }), null);
  // Another account's bot cannot reference these media.
  assert.equal(storyFor(other.id, { ...legacy, scenes: [{ ...legacy.scenes[0], media: "uploads/plage.jpg", camera: "ken-burns" }] }), null);
});

test("cuts move onto the nearest beat and no shot gets shorter than half a second", () => {
  const scenes = [{ seconds: 2.1 }, { seconds: 1.8 }, { seconds: 0.6 }, { seconds: 3 }];
  const snapped = snapCutsToBeats(scenes, [0.25, 0.75, 1.25, 1.75, 2.25, 2.75, 3.25, 3.75, 4.25, 4.75], 0.25);
  const cuts = snapped.slice(0, -1).reduce<number[]>((list, s) => [...list, (list.at(-1) ?? 0) + s.seconds], []);
  assert.deepEqual(cuts.map(c => Math.round(c * 1000) / 1000), [2, 4, 4.5]);
  assert.ok(snapped.every(s => s.seconds >= 0.5));
  assert.equal(snapped.reduce((n, s) => n + s.seconds, 0), 7.5);
  assert.deepEqual(snapCutsToBeats(scenes, [], 0), scenes);
});

test("a direction fills only the presets the bot left empty and reframes video rushes", () => {
  const shots = [
    { text: "Ouverture", seconds: 2, media: "uploads/plage.jpg" },
    { text: "", seconds: 2, media: "uploads/rush.mp4", transition: "zoom" as const },
    { text: "Le geste", seconds: 2, media: "uploads/rush.mp4" },
  ];
  const calm = directScenes(shots, "calm");
  assert.equal(calm[0].transition, undefined);
  assert.equal(calm[0].camera, "ken-burns");
  assert.equal(calm[0].textStyle, "words");
  assert.equal(calm[1].transition, "zoom");
  assert.deepEqual(calm[1].focus, { x: 0.5, y: 0.45 });
  assert.equal(calm[1].textStyle, undefined);
  assert.equal(calm[2].transition, "fade");
  assert.equal(directScenes(shots, "documentary")[2].textStyle, "lower-third");
});

test("a bot builds a montage from rushes on the beat with presets, then revises it", async () => {
  const created = await videoStudioTool.run({
    title: "Été", aspect: "vertical", audio: "uploads/musique.mp3", direction: "dynamic", cut_on_beats: true,
    beats: [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5],
    scenes: [
      { text: "Été", seconds: 1.4, style: "capture", media: "uploads/plage.jpg" },
      { text: "", seconds: 1.6, style: "capture", media: "uploads/rush.mp4", mediaIn: 3 },
      { text: "Fin", seconds: 2, style: "capture", media: "uploads/rush.mp4", mediaIn: 7.25, textStyle: "lower-third" },
    ],
  }, context);
  assert.equal(created.isError, undefined, String(created.content));
  const name = String(created.content).match(/artifact-video-[a-f0-9-]{36}/)?.[0];
  assert.ok(name);
  const path = "artifacts/" + name + ".html";
  const saved = () => JSON.parse(pageFiles.get(bot.id, path, "studio.json")!);
  const film = saved();
  assert.equal(film.look, "cine");
  assert.deepEqual(film.scenes.map((s: { seconds: number }) => s.seconds), [1.5, 1.5, 2]);
  assert.equal(film.scenes[0].camera, "push-in");
  assert.equal(film.scenes[1].mediaIn, 3);
  assert.equal(film.scenes[2].textStyle, "lower-third");
  assert.equal(film.scenes[2].transition, "slide");
  assert.equal(film.cut_on_beats, undefined);
  const version = pageVersions.list(bot.id, path)[0].id;
  const revised = await updateVideoStudio.run({ name, version, look: "soft-bw" }, context);
  assert.equal(revised.isError, undefined, String(revised.content));
  assert.equal(saved().look, "soft-bw");
  assert.deepEqual(saved().scenes, film.scenes);
  assert.deepEqual(saved().beats, film.beats);
});
