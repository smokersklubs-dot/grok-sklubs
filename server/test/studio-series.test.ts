import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { compileSeries, directions, type Episode } from "../src/studioseries.js";
process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "series-test-"));
Object.assign(process.env, {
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
test("all ten directions and six platforms survive native story validation", () => {
  for (const direction of Object.keys(directions) as Episode["direction"][]) {
    const { drafts } = compileSeries([
      { ...ep, direction, platforms: ["youtube", "square", "tiktok", "shorts", "reels", "portrait"] },
    ]);
    assert.equal(drafts.length, 6);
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
  const shots = Array.from({ length: 75 }, () => ({
    media,
    from: 0,
    to: 10,
    captions: [{ start: 0, end: 2, text: "A" }],
  }));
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
    {
      ...ep,
      music: { path, seconds: 12, beats: [0, 4.25, 9.14] },
      shots: [ep.shots[0], { ...ep.shots[1], chapter: true }],
    },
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
test("music lives inside the video tools: one local render per edit, no generation during preview or direct mode", async () => {
  const { createServer } = await import("node:http");
  const { videoStudioTool, updateVideoStudio } = await import("../src/videostudio.js");
  const { studioPlanTool } = await import("../src/studioplantools.js");
  const { pageVersions } = await import("../src/pagefiles.js");
  const { attachmentAt } = await import("../src/computer.js");
  const old = process.env.STUDIO_ACESTEP_PORT;
  let calls = 0,
    mode = "ok";
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const b of req) body += b;
    if (req.url === "/release_task") {
      const spec = JSON.parse(body);
      assert.equal(spec.audio_format, "wav");
      assert.match(spec.prompt, /soul/);
      assert.equal(body.includes(media), false);
      calls++;
      res.end(JSON.stringify({ data: { task_id: "local" } }));
    } else if (req.url === "/query_result") {
      res.end(
        JSON.stringify({
          data: [
            {
              task_id: "local",
              status: 1,
              result: JSON.stringify([
                { file: mode === "badurl" ? "https://example.invalid" : "/v1/audio?path=local.wav" },
              ]),
            },
          ],
        }),
      );
    } else {
      const data = Buffer.alloc(44 + 32000 * (mode === "short" ? 1 : 40));
      data.write("RIFF");
      data.writeUInt32LE(data.length - 8, 4);
      data.write("WAVEfmt ", 8);
      data.writeUInt32LE(16, 16);
      data.writeUInt16LE(1, 20);
      data.writeUInt16LE(1, 22);
      data.writeUInt32LE(16000, 24);
      data.writeUInt32LE(32000, 28);
      data.writeUInt16LE(2, 32);
      data.writeUInt16LE(16, 34);
      data.write("data", 36);
      data.writeUInt32LE(data.length - 44, 40);
      if (mode !== "silent") for (let i = 44; i < data.length; i += 2) data.writeInt16LE((i % 1000) - 500, i);
      if (mode === "float" || mode === "nan") {
        data.writeUInt16LE(3, 20);
        data.writeUInt32LE(64000, 28);
        data.writeUInt16LE(4, 32);
        data.writeUInt16LE(32, 34);
        for (let i = 44; i < data.length; i += 4) data.writeFloatLE(0.25, i);
        if (mode === "nan") data.writeFloatLE(NaN, 4444);
      }
      res.end(data);
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const compose_music = "soul hip hop, piano";
    const draft = { title: "Film", compose_music, scenes: [{ media, text: "One", style: "editorial", seconds: 18 }] };
    delete process.env.STUDIO_ACESTEP_PORT;
    assert.equal((await videoStudioTool.run(draft, ctx)).isError, true);
    process.env.STUDIO_ACESTEP_PORT = String((server.address() as { port: number }).port);
    const episode = { ...ep, music: undefined, compose_music, finish: "produced" };
    const run = (action: string, e = episode) => studioSeriesTool.run({ action, episodes: [e] }, ctx);
    assert.match((await run("preview")).content, /not generated/);
    assert.equal((await run("create", { ...episode, finish: "direct" })).isError, true);
    assert.equal((await videoStudioTool.run(draft, { ...ctx, user: other })).isError, true);
    assert.equal((await videoStudioTool.run({ ...draft, audio: path }, ctx)).isError, true);
    assert.equal((await videoStudioTool.run({ ...draft, compose_music: undefined }, ctx)).isError, undefined);
    assert.equal(calls, 0);
    const result = await run("create");
    assert.ok(!result.isError, result.content);
    const ids = result.content.match(/artifact-video-[a-f0-9-]+/g)!;
    assert.equal(ids.length, 3);
    const tracks = ids.map(
      (id) => storedStory(bot.id, "artifacts/" + id + ".html")!.clips!.find((x) => x.id === "score")!.path,
    );
    assert.equal(new Set(tracks).size, 1);
    assert.ok(attachmentAt(bot.id, tracks[0]!));
    assert.ok(!attachmentAt(peer.id, tracks[0]!));
    assert.equal(calls, 1);
    const film = await videoStudioTool.run(draft, ctx);
    assert.ok(!film.isError, film.content);
    const name = film.content.match(/artifact-video-[a-f0-9-]+/)![0],
      key = "artifacts/" + name + ".html";
    const saved = storedStory(bot.id, key)!;
    assert.match(saved.audio, /^audio\/score-/);
    assert.deepEqual(saved.ducking?.tracks, ["music"]);
    const version = pageVersions.list(bot.id, key)[0]!.id;
    const { Hono } = await import("hono");
    const { registerVideoStudio } = await import("../src/videostudio.js");
    const api = new Hono<any>();
    let viewer = owner;
    api.use("*", async (c, next) => { c.set("user", viewer); await next(); });
    registerVideoStudio(api);
    const preview = (v: number) => api.request("/bots/"+bot.id+"/video-studio/score", {
      method: "POST", headers: {"content-type":"application/json"},
      body: JSON.stringify({name,version:v,brief:compose_music})
    });
    viewer = other;
    assert.equal((await preview(version)).status,404);
    viewer = owner;
    assert.equal((await preview(version-1)).status,409);
    const update = { name, version, compose_music };
    assert.equal((await updateVideoStudio.run(update, ctx)).isError, true);
    assert.equal(calls, 2);
    mode = "float";
    const response = await preview(version);
    assert.equal(response.status,200);
    const take = await response.json() as {path:string};
    assert.ok(attachmentAt(bot.id,take.path));
    const pcm = (await import("../src/computer.js")).readLibraryFile(bot.id,take.path);
    assert.equal(pcm.readUInt16LE(20),1);
    assert.equal(pcm.readUInt32LE(40),18*32000);
    assert.equal(pcm.readInt16LE(44),8192);
    assert.equal(pcm.readInt16LE(44+18*32000-2),0);
    assert.notEqual(take.path,saved.audio);
    assert.equal(storedStory(bot.id,key)!.audio,saved.audio);
    assert.equal(pageVersions.list(bot.id,key)[0]!.id,version);
    for (mode of ["short", "silent", "nan", "badurl"]) {
      assert.equal((await updateVideoStudio.run({ ...update, replace_music: true }, ctx)).isError, true);
      assert.equal(storedStory(bot.id, key)!.audio, saved.audio);
    }
    mode = "ok";
    const replaced = await updateVideoStudio.run({ ...update, replace_music: true }, ctx);
    assert.ok(!replaced.isError, replaced.content);
    assert.notEqual(storedStory(bot.id, key)!.audio, saved.audio);
    const plan = await studioPlanTool.run(
      {
        title: "Film",
        aspect: "wide",
        target_seconds: 18,
        hook: "Workshop",
        presenter: "none",
        music: true,
        compose_music,
        shots: [{ narration: "At work", visual: "Cut", source: "user", media, seconds: 18 }],
      },
      ctx,
    );
    assert.ok(!plan.isError, plan.content);
    const project = plan.content.match(/artifact-video-[a-f0-9-]+/)![0];
    assert.match(storedStory(bot.id, "artifacts/" + project + ".html")!.audio, /^audio\/score-/);
  } finally {
    server.closeAllConnections();
    server.close();
    if (old === undefined) delete process.env.STUDIO_ACESTEP_PORT;
    else process.env.STUDIO_ACESTEP_PORT = old;
  }
});
