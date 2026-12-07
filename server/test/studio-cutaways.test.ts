// F9 — cutaways over the original audio with the owner's own pictures and videos (docs/STUDIO-VIDEO.md): the bot's
// shot list sits on moments actually said, placement stays in order and inside the film, the voice is untouched, the
// owner's matching files come first, and a project saved with the earlier fields still opens and exports.
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-studio-cutaways-"));
process.env.SESSION_SECRET = "cutaway-tests-local-secret-0000000";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
process.env.PUBLIC_URL = "https://bots.example.test";
for (const k of ["HOSTED_MODE", "MAX_BOTS"]) delete process.env[k];

const { bots, users } = await import("../src/store.js");
const { q } = await import("../src/db.js");
const { storeBytes } = await import("../src/computer.js");
const { pageVersions } = await import("../src/pagefiles.js");
const { saveProject, storyFor } = await import("../src/videostudio.js");
const { exportableStory } = await import("../src/studiomp4.js");
const { placeCutaway, removeCutaway, shotList, cutawayProblems, togglePip, ownMediaFor } = await import("../src/studiocutaways.js");
const { studioCutawaysTool } = await import("../src/studiocutawaytool.js");
const { studioTaskKinds } = await import("../src/studiotasks.js");
const { setStudioExecForTests } = await import("../src/studioexec.js");
setStudioExecForTests((async () => ({ code: 0, stdout: "", raw: Buffer.alloc(0), stderr: "", timedOut: false })) as never);

const owner = users.create("cutaways@example.test", "Owner", "unused", "fr");
const bot = bots.create(owner.id, { name: "Monteur" });
const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from("ftypisom"), Buffer.alloc(300)]);
storeBytes(bot.id, "uploads", "parole.mp4", mp4);
storeBytes(bot.id, "uploads", "pieces-empilees.mp4", mp4);
storeBytes(bot.id, "uploads", "jardin.jpg", Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]));

// A talking rush of 12 s with word timings.
const words = ["mes", "économies", "ont", "grandi", "chaque", "mois", "puis", "j’ai", "investi", "dans", "un", "jardin"]
  .map((text, i) => ({ start: i, end: i + 0.8, text }));
const talk = {
  title: "Mes économies", aspect: "vertical", audio: "", offset: 0, muted: false,
  scenes: [{ text: "", media: "", seconds: 12, style: "capture" }],
  clips: [{ id: "rush-video", kind: "visual", name: "parole", path: "uploads/parole.mp4", start: 0, inPoint: 0, outPoint: 12, scale: 1, fit: "cover" },
    { id: "rush-audio", kind: "audio", name: "parole", path: "uploads/parole.mp4", start: 0, inPoint: 0, outPoint: 12, volume: 1 }],
  words,
};

test("placement with the owner's own files: in order, no overlap, inside the film, the voice untouched", () => {
  const list = shotList([{ at: 1, visual: "des pièces qui s’empilent" }, { at: 2, seconds: 4, visual: "un graphique qui monte" }, { at: 10.5, visual: "un jardin" }, { at: 11.6, visual: "trop court" }], 12);
  assert.deepEqual(list.map(c => [c.at, c.seconds]), [[1, 2.5], [3.5, 4], [10.5, 1.5]], "moved after the previous one, cut at the end of the film, too short dropped");
  let story: any = placeCutaway({ ...talk, cutaways: list } as any, list[0].id, { path: "uploads/pieces-empilees.mp4", name: "pieces-empilees.mp4", seconds: 7 }, 12);
  story = placeCutaway(story, list[1].id, { path: "uploads/pieces-empilees.mp4", name: "pieces-empilees.mp4", seconds: 2 }, 12);
  story = placeCutaway(story, list[2].id, { path: "uploads/jardin.jpg", name: "jardin.jpg", still: true }, 12);
  assert.deepEqual(cutawayProblems(story, 12), []);
  const layer = story.clips.find((c: any) => c.id === "cut-" + list[1].id);
  assert.equal(layer.outPoint - layer.inPoint, 2, "trimmed to the length of the user's clip");
  assert.deepEqual(story.clips.find((c: any) => c.id === "rush-audio"), talk.clips[1], "the original sound is not changed");
  assert.equal(story.clips.filter((c: any) => c.kind === "audio").length, 1, "a cutaway brings no sound");
  const saved = storyFor(bot.id, story)!;
  assert.ok(saved, "the project saves");
  assert.equal(togglePip(saved, list[0].id).clips!.find(c => c.id === "cut-" + list[0].id)!.scale, 0.42, "picture in a corner as an option");
  const name = "artifact-video-11111111-2222-3333-4444-555555555555";
  saveProject(name, saved, { bot, user: owner } as any);
  const head = pageVersions.list(bot.id, "artifacts/" + name + ".html")[0].id;
  assert.ok(exportableStory(bot, owner, name, head).story, "the film exports");
  // Removed from the timeline: the entry needs a picture again.
  const back = storyFor(bot.id, removeCutaway(saved, list[2].id))!;
  assert.equal(back.cutaways!.find(c => c.id === list[2].id)!.clip, undefined);
  // An old project without these fields saves exactly as before; overlapping entries are refused.
  assert.deepEqual(storyFor(bot.id, talk), storyFor(bot.id, JSON.parse(JSON.stringify(talk))));
  assert.equal(storyFor(bot.id, talk)!.cutaways, undefined);
  assert.equal(storyFor(bot.id, { ...talk, cutaways: [{ id: "a", at: 1, seconds: 3, visual: "x" }, { id: "b", at: 2, seconds: 2, visual: "y" }] }), null);
});

test("the owner's files offered for a moment: the ones named like the description first, then the newest", () => {
  const files = [
    { name: "vacances.mp4", modifiedAt: 3 }, { name: "pieces-empilees.mp4", modifiedAt: 1 }, { name: "notes.txt", modifiedAt: 9 },
    { name: "jardin-ete.jpg", modifiedAt: 2 }, { name: "jardin-pieces.png", modifiedAt: 0 },
  ];
  assert.deepEqual(ownMediaFor(files, "des pièces dans un jardin").map(f => f.name),
    ["jardin-pieces.png", "jardin-ete.jpg", "pieces-empilees.mp4", "vacances.mp4"], "two words, then one (newest first), then the rest; no text file");
  assert.deepEqual(ownMediaFor(files, "").map(f => f.name), ["vacances.mp4", "jardin-ete.jpg", "pieces-empilees.mp4", "jardin-pieces.png"]);
});

test("a project saved with the earlier credit fields still opens and exports; those fields are dropped", () => {
  storeBytes(bot.id, "uploads", "stock-pexels-101.mp4", mp4);
  const list = shotList([{ at: 1, visual: "des pièces" }], 12);
  const placed = placeCutaway({ ...talk, cutaways: list } as any, list[0].id, { path: "uploads/stock-pexels-101.mp4", name: "stock-pexels-101.mp4", seconds: 3 }, 12)!;
  const legacy = { ...placed, credits: [{ path: "uploads/stock-pexels-101.mp4", provider: "pexels", author: "Quelqu’un", page: "https://example.com/x", licence: "Libre", licenceUrl: "https://example.com/l", downloadedAt: 1_760_000_000_000 }] };
  const name = "artifact-video-22222222-2222-3333-4444-555555555555";
  saveProject(name, legacy as any, { bot, user: owner } as any);
  const head = pageVersions.list(bot.id, "artifacts/" + name + ".html")[0].id;
  const out = exportableStory(bot, owner, name, head);
  assert.ok(out.story, "it exports, the file is an ordinary picture layer of the library");
  assert.equal((out.story as any).credits, undefined, "the earlier field is not kept");
  assert.ok(out.story.clips!.some(c => c.path === "uploads/stock-pexels-101.mp4"), "the layer itself is kept");
  assert.equal((studioTaskKinds as readonly string[]).includes("stock"), false, "no download job kind any more");
});

test("the bot's shot list: only moments actually said, the words from the transcript, the owner's own media", async () => {
  const name = "artifact-video-66666666-2222-3333-4444-555555555555";
  saveProject(name, storyFor(bot.id, { ...talk, words: words.slice(0, 6) })!, { bot, user: owner } as any);
  const version = pageVersions.list(bot.id, "artifacts/" + name + ".html")[0].id;
  const ctx = { bot, user: owner, depth: 0, signal: new AbortController().signal, origin: "user" } as never;
  const out = await studioCutawaysTool.run({ name, version, shots: [{ at: 1, visual: "des pièces qui s’empilent" }, { at: 9, visual: "un jardin" }] }, ctx);
  assert.ok(!out.isError, String(out.content));
  assert.match(String(out.content), /nothing is said at 9 s/);
  assert.match(String(out.content), /their own pictures or videos/);
  assert.doesNotMatch(JSON.stringify(studioCutawaysTool.spec) + String(out.content), /stock|pexels|pixabay|key/i);
  const saved = storyFor(bot.id, JSON.parse(q.get<{ content: string }>("SELECT content FROM page_files WHERE bot_id = ? AND path = ? AND file = 'studio.json'", bot.id, "artifacts/" + name + ".html")?.content ?? "null"));
  assert.equal(saved?.cutaways?.length, 1);
  assert.equal(saved?.cutaways?.[0].said, "économies ont grandi", "what is said comes from the transcript");
  assert.equal((await studioCutawaysTool.run({ name, version, shots: [] }, ctx)).isError, true, "a stale version is refused");
});
