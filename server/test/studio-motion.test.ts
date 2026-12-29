// Phase 2 of the studio (docs/STUDIO-VIDEO.md): motion layers, effects, stylised transitions, the preset catalogue and
// the bot's fine-grained operations on a timeline (video_studio_read / video_studio_edit).
import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "sklubot-motion-"));
process.env.DB_PATH = ":memory:";
process.env.SESSION_SECRET = "motion-tests-local-secret-00000000";
process.env.NO_SCHEDULER = "1";
process.env.HOSTED_MODE = "0";
const { users, bots, rows } = await import("../src/store.js");
const { storeBytes } = await import("../src/computer.js");
const { storyFor, videoStudioTool } = await import("../src/videostudio.js");
const { pageFiles, pageVersions } = await import("../src/pagefiles.js");
const { validLayers } = await import("../src/studiolayers.js");
const { validEffects, studioEffectIds, newEffect, stylizedTransitions } = await import("../src/studioeffects.js");
const { motionPresets, presetCategories, buildPreset, presetValues } = await import("../src/studiomotionpresets.js");
const { applyOps, OpError } = await import("../src/studioops.js");
const { studioTransitions } = await import("../src/studiopresets.js");
const { studioReadTool, studioEditTool, studioCatalogTool, studioRestoreTool, studioLibraryTool, studioCheckTool } = await import("../src/studiobottools.js");

const owner = users.create("motion@example.test", "Owner", "unused", "fr");
const bot = bots.create(owner.id, { name: "Monteur" });
storeBytes(bot.id, "uploads", "plage.jpg", Buffer.from("jpeg"));
const context = { bot, user: owner, depth: 0, signal: new AbortController().signal, origin: "user" as const };
const base = { title: "Film", scenes: [{ text: "", seconds: 8, style: "capture", media: "" }], aspect: "vertical", audio: "", offset: 0, muted: false };
const safe = { top: 0.09, bottom: 0.2, left: 0.05, right: 0.15 };
let n = 0;
const ids = () => "x" + ++n;

test("an old project reads back byte for byte; layers, brand and effects are optional and checked", () => {
  assert.equal(JSON.stringify(storyFor(bot.id, base)), JSON.stringify(base));
  const layers = [{ id: "t", kind: "text", start: 1, length: 2, text: "Salut", color: "@2", keys: [{ p: "opacity", t: 0, v: 0 }, { p: "opacity", t: 0.5, v: 1, e: "spring" }] }];
  const saved = storyFor(bot.id, { ...base, layers, brand: { colors: ["#112233", "#445566", "#ffffff"] }, effects: [newEffect("grain", 4)] });
  assert.ok(saved);
  assert.deepEqual(saved!.layers, layers);
  for (const bad of [
    [{ ...layers[0], start: 7.5 }], // past the end of the film
    [{ ...layers[0], color: "red" }],
    [{ ...layers[0], keys: [{ p: "opacity", t: 1, v: 0 }, { p: "opacity", t: 0.5, v: 1 }] }], // keyframes going back
    [{ ...layers[0], keys: [{ p: "volume", t: 0, v: 0 }] }], // not animatable
    [{ ...layers[0], parent: "nobody" }],
    [{ id: "g", kind: "group", start: 0, length: 1 }, { ...layers[0], parent: "g" }], // child longer than its group
    [{ ...layers[0], mask: "t" }],
    [{ ...layers[0], kind: "video" }],
  ]) assert.equal(validLayers(bad, 8, validEffects), false, JSON.stringify(bad));
  assert.equal(storyFor(bot.id, { ...base, effects: [{ id: "grain", amount: 2, seed: 1 }] }), null);
  assert.equal(storyFor(bot.id, { ...base, effects: [{ id: "smoke", amount: 1, seed: 1 }] }), null);
  assert.equal(storyFor(bot.id, { ...base, brand: { colors: ["#000000"] } }), null);
  for (const id of studioEffectIds) assert.ok(validEffects([newEffect(id, 3)]), id);
  for (const t of stylizedTransitions) assert.ok(studioTransitions.includes(t), t);
  assert.ok(storyFor(bot.id, { ...base, scenes: [base.scenes[0], { ...base.scenes[0], transition: "glitch" }] }));
});

test("the catalogue: four presets per category at least, each valid, inside the safe area, and only the hold stretches", () => {
  for (const c of presetCategories) assert.ok(motionPresets.filter(p => p.category === c).length >= 4, c);
  assert.equal(new Set(motionPresets.map(p => p.id)).size, motionPresets.length);
  for (const p of motionPresets) {
    assert.ok(p.length >= p.enter + p.exit + 0.2 - 1e-9, p.id + " long enough for its entrance and exit");
    const built = buildPreset({ id: p.id, start: 0.5 }, "g", safe);
    assert.ok(!("error" in built), p.id);
    const layers = (built as { layers: { start: number; length: number; x?: number; y?: number; keys?: { t: number; p: string }[]; parent?: string }[] }).layers;
    assert.ok(storyFor(bot.id, { ...base, layers }), p.id + " saves");
    const g = layers[0] as typeof layers[0] & { scale?: number };
    if (p.place !== "full") {
      const ex = p.extent[0] * (g.scale ?? 1), ey = p.extent[1] * (g.scale ?? 1);
      assert.ok((g.x ?? 0.5) - ex >= safe.left - 2e-3 && (g.x ?? 0.5) + ex <= 1 - safe.right + 2e-3, p.id + " x safe");
      assert.ok((g.y ?? 0.5) - ey >= safe.top - 2e-3 && (g.y ?? 0.5) + ey <= 1 - safe.bottom + 2e-3, p.id + " y safe");
    }
    // Longer: the entrance keys stay where they were; the exit keys move by the same amount as the end.
    const long = (buildPreset({ id: p.id, start: 0.5, length: p.length + 2 }, "g", safe) as { layers: typeof layers }).layers;
    const enter = (ls: typeof layers) => ls.flatMap(l => (l.keys ?? []).filter(k => k.t <= p.enter + 1e-6).map(k => k.p + "@" + k.t)).sort();
    assert.deepEqual(enter(long), enter(layers), p.id + " entrance unchanged");
    const exit = (ls: typeof layers, len: number) => ls.flatMap(l => (l.keys ?? []).filter(k => k.t >= len - p.exit - 1e-6).map(k => k.p + "@" + (len - k.t).toFixed(3))).sort();
    assert.deepEqual(exit(long, p.length + 2), exit(layers, p.length), p.id + " exit unchanged");
  }
  assert.ok("error" in presetValues(motionPresets[0], { nope: 1 }));
  assert.ok("error" in presetValues(motionPresets[0], { title: "x".repeat(400) }));
});

test("bot operations: a scripted session of 30 operations rebuilds the same montage as by hand", () => {
  const ops = [
    { op: "add_shot", text: "Deux", seconds: 4 },
    { op: "update", id: "shot-2", set: { transition: "wipe-circle" } },
    { op: "add_layer", layer: { id: "title", kind: "text", start: 1, length: 3, text: "Bonjour", size: 0.08 } },
    { op: "update", id: "title", set: { color: "#ffd23f" } },
    { op: "keyframe", id: "title", property: "scale", at: 1, value: 0.5, ease: "back" },
    { op: "keyframe", id: "title", property: "scale", at: 1.5, value: 1 },
    { op: "keyframe", id: "title", property: "opacity", at: 3.6, value: 1 },
    { op: "keyframe", id: "title", property: "opacity", at: 4, value: 0 },
    { op: "add_layer", layer: { id: "box", kind: "shape", shape: "rect", start: 0, length: 6, fill: "@1", w: 0.5, h: 0.1 } },
    { op: "order", id: "box", to: "back" },
    { op: "add_layer", layer: { id: "blur", kind: "adjust", start: 0, length: 2 } },
    { op: "effect_add", target: "blur", effect: "blur", amount: 0.3, seed: 5 },
    { op: "effect_add", target: "film", effect: "grain", seed: 2 },
    { op: "effect_set", target: "film", index: 0, amount: 0.2 },
    { op: "preset", preset: "lower-bar", start: 2, group_id: "lt", values: { name: "Camille" } },
    { op: "preset_update", id: "lt", length: 5 },
    { op: "duplicate", id: "box", start: 6 },
    { op: "trim", id: "box", start: 0.5, end: 5 },
    { op: "split", id: "title", at: 2.5 },
    { op: "move", id: "box", start: 1 },
    { op: "brand", colors: ["#101010", "#ff3366", "#fafafa"] },
    { op: "batch", kind: "text", set: { font: "rounded" } },
    { op: "film", set: { look: "warm" } },
    { op: "move_keyframe", id: "title", property: "scale", at: 1.5, to: 1.7 },
    { op: "delete_keyframe", id: "title", property: "scale", at: 1.7 },
    { op: "add_layer", layer: { id: "bg", kind: "background", bg: "waves", start: 8, length: 4 } },
    { op: "order", id: "bg", to: "back" },
    { op: "effect_add", target: "bg", effect: "vignette", seed: 1 },
    { op: "effect_remove", target: "bg", index: 0 },
    { op: "break_apart", id: "lt" },
  ];
  assert.equal(ops.length, 30);
  const result = applyOps(storyFor(bot.id, base)!, ops, ids);
  const saved = storyFor(bot.id, result.story);
  assert.ok(saved, "the result passes the editor's validation");
  assert.equal(result.done.length, 30);
  // By hand: the same project written directly.
  const hand = JSON.parse(JSON.stringify(saved));
  assert.deepEqual(storyFor(bot.id, hand), saved);
  assert.equal(saved!.scenes[1].transition, "wipe-circle");
  assert.equal(saved!.look, "warm");
  assert.equal(saved!.layers![0].id, "bg");
  assert.ok(saved!.layers!.every(l => l.kind !== "text" || l.font === "rounded"));
  assert.equal(saved!.layers!.find(l => l.id === "lt")!.preset, undefined);
  assert.equal(saved!.layers!.find(l => l.id === "lt")!.length, 5);
  const title = saved!.layers!.find(l => l.id === "title")!;
  assert.equal(title.length, 1.5, "split at 2.5 s");
  assert.deepEqual(title.keys!.filter(k => k.p === "scale").map(k => k.t), [0]);
  // Errors name the operation and change nothing.
  const before = JSON.stringify(saved);
  assert.throws(() => applyOps(saved!, [{ op: "update", id: "title", set: { color: "#000000" } }, { op: "delete", id: "ghost" }], ids), (e: Error) => e instanceof OpError && /Operation 2 \(delete\): Not found: ghost/.test(e.message));
  assert.equal(JSON.stringify(saved), before);
  assert.throws(() => applyOps(saved!, [{ op: "add_layer", layer: { kind: "text", start: 11, length: 5 } }], ids), /cannot make the film longer/);
  assert.throws(() => applyOps(saved!, [{ op: "update", id: "title", set: { volume: 1 } }], ids), /no settable property "volume"/);
  assert.throws(() => applyOps(saved!, [{ op: "eval", code: "1" }], ids), /Unknown operation/);
});

test("video_studio_edit: one version per call, stale versions refused, invalid results refused, read and catalogue answer", async () => {
  const created = await videoStudioTool.run({ title: "Bot", aspect: "vertical", scenes: [{ text: "Un", seconds: 6, style: "type" }] }, context);
  const name = String(created.content).match(/artifact-video-[a-f0-9-]{36}/)![0];
  const path = "artifacts/" + name + ".html";
  const read = JSON.parse(String((await studioReadTool.run({ name }, context)).content));
  assert.equal(read.seconds, 6);
  const count = pageVersions.list(bot.id, path).length;
  const edit = await studioEditTool.run({ name, version: read.version, operations: [
    { op: "preset", preset: "title-pop", start: 0.5, values: { title: "Bonjour" } },
    { op: "effect_add", target: "film", effect: "leaks" },
  ] }, context);
  assert.equal(edit.isError, undefined, String(edit.content));
  assert.equal(pageVersions.list(bot.id, path).length, count + 1, "one version for the whole call");
  const film = JSON.parse(pageFiles.get(bot.id, path, "studio.json")!);
  assert.equal(film.layers[0].preset.id, "title-pop");
  assert.equal(film.effects[0].id, "leaks");
  const stale = await studioEditTool.run({ name, version: read.version, operations: [{ op: "film", set: { title: "X" } }] }, context);
  assert.ok(stale.isError && /has changed/.test(String(stale.content)));
  const head = pageVersions.list(bot.id, path)[0].id;
  const bad = await studioEditTool.run({ name, version: head, operations: [{ op: "add_layer", layer: { kind: "text", start: 0, length: 1, size: 9 } }] }, context);
  assert.ok(bad.isError && /refused/.test(String(bad.content)));
  assert.equal(pageVersions.list(bot.id, path)[0].id, head, "nothing saved");
  const notOwner = await studioEditTool.run({ name, version: head, operations: [{ op: "film", set: { title: "X" } }] }, { ...context, origin: "routine" as const });
  assert.ok(notOwner.isError);
  const catalog = JSON.parse(String((await studioCatalogTool.run({ category: "data" }, context)).content));
  assert.ok(catalog.presets.length >= 4 && catalog.presets.every((p: { category: string }) => p.category === "data"));
});

test("delete with ripple closes the gap like the editor; subtitle cues can be corrected and removed", () => {
  const film = {
    ...base, scenes: [3, 2, 3].map(seconds => ({ text: "", seconds, style: "capture", media: "" })),
    captions: [{ start: 0.5, end: 1.5, text: "Un" }, { start: 3.2, end: 4.2, text: "Deux" }, { start: 5.5, end: 6.5, text: "Trois" }],
    markers: [1, 4, 6], layers: [{ id: "t", kind: "text", start: 5.2, length: 2, text: "Fin" }],
  };
  const plain = applyOps(structuredClone(film) as never, [{ op: "delete", id: "shot-2" }], ids).story;
  assert.equal(plain.scenes.length, 2);
  assert.deepEqual(plain.captions, film.captions, "without ripple, everything laid over the shots stays where it was");
  const { story, done } = applyOps(structuredClone(film) as never, [{ op: "delete", id: "shot-2", ripple: true }], ids);
  assert.match(done[0], /closed the gap/);
  assert.deepEqual(story.captions!.map(c => [c.text, c.start, c.end]), [["Un", 0.5, 1.5], ["Trois", 3.5, 4.5]]);
  assert.deepEqual(story.markers, [{ t: 1 }, { t: 3 }, { t: 4 }], "plain-number markers normalize to objects when shifted");
  assert.equal(story.layers![0].start, 3.2);
  assert.ok(storyFor(bot.id, story), "the rippled film is valid");

  const fixed = applyOps(structuredClone(film) as never, [{ op: "caption_set", index: 2, text: "Deux !", end: 4.5 }], ids).story;
  assert.deepEqual(fixed.captions![1], { start: 3.2, end: 4.5, text: "Deux !" });
  assert.equal(applyOps(structuredClone(film) as never, [{ op: "caption_delete", index: 1 }], ids).story.captions!.length, 2);
  assert.throws(() => applyOps(structuredClone(film) as never, [{ op: "caption_set", index: 9, text: "x" }], ids), OpError);
  assert.throws(() => applyOps(structuredClone(film) as never, [{ op: "caption_set", index: 1, text: " " }], ids), OpError);
});

test("captions_import reads SRT and VTT and refuses cues that overlap or leave the film", () => {
  const film = { ...base, scenes: [{ text: "", seconds: 8, style: "capture", media: "" }] };
  const srt = "1\n00:00:01,000 --> 00:00:03,500\nBonjour\n\n2\n00:00:04,000 --> 00:00:06,250\n<i>Le</i> monde\nentier\n";
  const imported = applyOps(structuredClone(film) as never, [{ op: "captions_import", text: srt }], ids).story;
  assert.deepEqual(imported.captions, [{ start: 1, end: 3.5, text: "Bonjour" }, { start: 4, end: 6.25, text: "Le monde entier" }]);
  assert.ok(storyFor(bot.id, imported));
  const vtt = "WEBVTT\n\n00:01.000 --> 00:02.000\nUn\n\n00:02.500 --> 00:03.000\nDeux\n";
  assert.equal(applyOps(structuredClone(film) as never, [{ op: "captions_import", text: vtt }], ids).story.captions!.length, 2);
  for (const bad of ["rien", "00:00:01,000 --> 00:00:03,000\nA\n\n00:00:02,000 --> 00:00:04,000\nB", "00:00:07,000 --> 00:00:09,000\nHors film"])
    assert.throws(() => applyOps(structuredClone(film) as never, [{ op: "captions_import", text: bad }], ids), OpError, bad);
});

test("subtitle export (SRT and VTT, as the editor writes them) reads back identically through the shared parser", async () => {
  const { studioSubtitles } = await import("../../web/src/lib/studioSubtitles.js");
  const { parseSubtitleText } = await import("../src/studiosubtitleparse.js");
  const captions = [{ start: 0.5, end: 1.25, text: "Un" }, { start: 2, end: 3.999, text: "Deux & trois" }, { start: 3600.5, end: 3601, text: "Une heure" }];
  for (const format of ["srt", "vtt"] as const)
    assert.deepEqual(parseSubtitleText(studioSubtitles({ scenes: [], captions }, format)).map(c => ({ ...c, text: c.text.replace("&amp;", "&") })), captions, format);
  assert.throws(() => parseSubtitleText("rien ici"));
});

test("restore brings an old version back as the newest, the library lists the bot's own media, the catalogue gives the export presets", async () => {
  storeBytes(bot.id, "audio", "boucle.mp3", Buffer.from("mp3"));
  const created = await videoStudioTool.run({ title: "Retour", aspect: "vertical", scenes: [{ text: "Un", seconds: 6, style: "type" }] }, context);
  const name = String(created.content).match(/artifact-video-[a-f0-9-]{36}/)![0], path = "artifacts/" + name + ".html";
  const first = pageVersions.list(bot.id, path)[0].id;
  const edit = await studioEditTool.run({ name, version: first, operations: [{ op: "film", set: { title: "Changé" } }] }, context);
  assert.equal(edit.isError, undefined, String(edit.content));
  const head = pageVersions.list(bot.id, path)[0].id;
  assert.equal(JSON.parse(pageFiles.get(bot.id, path, "studio.json")!).title, "Changé");
  const stale = await studioRestoreTool.run({ name, version: first, current: first }, context);
  assert.ok(stale.isError && /has changed/.test(String(stale.content)));
  const back = await studioRestoreTool.run({ name, version: first, current: head }, context);
  assert.equal(back.isError, undefined, String(back.content));
  assert.equal(JSON.parse(pageFiles.get(bot.id, path, "studio.json")!).title, "Retour");
  assert.equal(pageVersions.list(bot.id, path).length, 3, "the old version is saved again; nothing is lost");
  assert.ok((await studioRestoreTool.run({ name, version: 999, current: pageVersions.list(bot.id, path)[0].id }, context)).isError);
  assert.ok((await studioRestoreTool.run({ name, version: first, current: head }, { ...context, origin: "routine" as const })).isError);

  const library = JSON.parse(String((await studioLibraryTool.run({}, context)).content));
  assert.ok(library.files.some((f: { path: string }) => f.path === "uploads/plage.jpg") && library.files.some((f: { path: string }) => f.path === "audio/boucle.mp3"));
  assert.deepEqual(JSON.parse(String((await studioLibraryTool.run({ folder: "audio" }, context)).content)).files.map((f: { path: string }) => f.path), ["audio/boucle.mp3"]);
  assert.ok((await studioLibraryTool.run({}, { ...context, origin: "routine" as const })).isError);

  const catalog = JSON.parse(String((await studioCatalogTool.run({}, context)).content));
  assert.equal(catalog.platforms.tiktok.size, "1080x1920");
  assert.equal(catalog.platforms.portrait.size, "1080x1350");
  assert.equal(catalog.platforms.youtube.loudnessLufs, -14);
  assert.deepEqual(catalog.unavailable.map((u: { id: string }) => u.id), ["mix-advanced", "speed-curve", "export-free"]);
  assert.ok(catalog.unavailable.every((u: { available: boolean; reason: string }) => u.available === false && u.reason.length > 30), "each says why");
  const wrong = await studioEditTool.run({ name: "x", version: 1, operations: [{ op: "aspect", value: "4:5" }] }, context);
  assert.ok(wrong.isError, "an operation for a missing engine does not exist");
});

test("extract sound: a video layer gets a sound track on the same passage and speed; a picture does not", async () => {
  const { extractSound } = await import("../../web/src/lib/studioTimelineEdit.js");
  storeBytes(bot.id, "uploads", "rush.mp4", Buffer.from("mp4"));
  const film = { ...base, clips: [
    { id: "v", kind: "visual", name: "rush.mp4", path: "uploads/rush.mp4", start: 1, inPoint: 2, outPoint: 6, speed: 2 },
    { id: "p", kind: "visual", name: "plage.jpg", path: "uploads/plage.jpg", start: 0, inPoint: 0, outPoint: 3 },
  ] };
  const out = extractSound(film as never, "v")!;
  assert.ok(out);
  const sound = out.story.clips!.find(c => c.id === out.id)!;
  assert.deepEqual([sound.kind, sound.path, sound.start, sound.inPoint, sound.outPoint, sound.speed], ["audio", "uploads/rush.mp4", 1, 2, 6, 2]);
  assert.equal(out.story.clips!.length, 3);
  assert.ok(storyFor(bot.id, out.story as never), "the server accepts the result");
  assert.equal(extractSound(film as never, "p"), null);
  assert.equal(extractSound(film as never, "nobody"), null);
});

test("platform op: sets the export preset and the picture format, refuses an unknown one, null clears it", () => {
  const film = { ...base, scenes: [{ text: "", seconds: 8, style: "capture", media: "" }] };
  const wide = applyOps(film as never, [{ op: "platform", platform: "youtube" }], ids);
  assert.equal(wide.story.platform, "youtube");
  assert.equal(wide.story.aspect, "wide");
  assert.ok(storyFor(bot.id, wide.story as never), "the server accepts the result");
  const tall = applyOps(wide.story as never, [{ op: "platform", platform: "tiktok" }], ids);
  assert.deepEqual([tall.story.platform, tall.story.aspect], ["tiktok", "vertical"]);
  assert.throws(() => applyOps(film as never, [{ op: "platform", platform: "myspace" }], ids), OpError);
  const none = applyOps(tall.story as never, [{ op: "platform", platform: null }], ids);
  assert.equal(none.story.platform, undefined);
  assert.equal(none.story.aspect, "vertical");
});

test("bot quality check: reads the timeline, names the fix, and the platform op clears the missing-preset note", async () => {
  const created = await videoStudioTool.run({ title: "Contrôle", aspect: "vertical", scenes: [{ text: "", seconds: 5, style: "capture" }] }, context);
  const name = String(created.content).match(/artifact-video-[a-f0-9-]{36}/)![0];
  const first = JSON.parse(String((await studioCheckTool.run({ name }, context)).content));
  const kinds = first.problems.map((p: { kind: string }) => p.kind);
  assert.ok(kinds.includes("hook") && kinds.includes("loudness"), kinds.join());
  assert.match(first.problems.find((p: { kind: string }) => p.kind === "loudness").fix, /"op":"platform"|op:"platform"/);
  assert.ok(first.notChecked.includes("black pictures"), "what it cannot see is said");
  const edit = await studioEditTool.run({ name, version: first.version, operations: [{ op: "platform", platform: "tiktok" }] }, context);
  assert.ok(!edit.isError, String(edit.content));
  const second = JSON.parse(String((await studioCheckTool.run({ name }, context)).content));
  assert.ok(!second.problems.some((p: { kind: string }) => p.kind === "loudness"));
  assert.ok((await studioCheckTool.run({ name: "artifact-video-none" }, context)).isError);
});

test("grade effect: bot adds and merges sliders, bad values are refused, a project without grade reads back unchanged", () => {
  const film = storyFor(bot.id, base)!;
  assert.equal(JSON.stringify(storyFor(bot.id, base)), JSON.stringify(base), "old project untouched");
  const added = applyOps(film, [{ op: "effect_add", target: "film", effect: "grade", grade: { exposure: 0.3, contrast: 0.2 } }], ids);
  assert.deepEqual(added.story.effects![0].grade, { exposure: 0.3, contrast: 0.2 });
  assert.ok(storyFor(bot.id, added.story as never), "the server accepts it");
  const merged = applyOps(added.story as never, [{ op: "effect_set", target: "film", index: 0, grade: { contrast: 0, temperature: -0.4 } }], ids);
  assert.deepEqual(merged.story.effects![0].grade, { exposure: 0.3, temperature: -0.4 }, "0 resets a slider");
  const cleared = applyOps(merged.story as never, [{ op: "effect_set", target: "film", index: 0, grade: { exposure: 0, temperature: 0 } }], ids);
  assert.equal(cleared.story.effects![0].grade, undefined);
  for (const bad of [{ exposure: 2 }, { glow: 0.5 }, { tint: "x" }, [1]])
    assert.throws(() => applyOps(film, [{ op: "effect_add", target: "film", effect: "grade", grade: bad }], ids), OpError);
  const other = applyOps(film, [{ op: "effect_add", target: "film", effect: "grain" }], ids);
  assert.throws(() => applyOps(other.story as never, [{ op: "effect_set", target: "film", index: 0, grade: { exposure: 0.1 } }], ids), OpError);
  assert.equal(storyFor(bot.id, { ...base, effects: [{ id: "grain", amount: 0.3, seed: 1, grade: { exposure: 0.1 } }] } as never), null, "grade belongs to the grade effect");
});

test("grade phase 2: curves, hsl and wheels merge by part, identity parts disappear, bad shapes are refused", () => {
  const film = storyFor(bot.id, base)!;
  const added = applyOps(film, [{ op: "effect_add", target: "film", effect: "grade", grade: {
    curves: { master: [[0, 0], [0.5, 0.62], [1, 1]] }, hsl: { red: { s: 0.4 }, blue: { h: -0.3, l: 0.2 } }, wheels: { lift: { r: 0.3 }, gain: { l: 0.2 } } } }], ids);
  const g = () => added.story.effects![0].grade!;
  assert.deepEqual(g().curves, { master: [[0, 0], [0.5, 0.62], [1, 1]] });
  assert.ok(storyFor(bot.id, added.story as never), "the server accepts it");
  const more = applyOps(added.story as never, [{ op: "effect_set", target: "film", index: 0, grade: { curves: { r: [[0, 0.1], [1, 0.9]] }, hsl: { red: { s: 0 } }, wheels: { lift: { r: 0 } } } }], ids);
  const m = more.story.effects![0].grade!;
  assert.deepEqual(Object.keys(m.curves!).sort(), ["master", "r"], "a new channel is added next to the master curve");
  assert.deepEqual(Object.keys(m.hsl!), ["blue"], "a band set to 0 disappears");
  assert.deepEqual(Object.keys(m.wheels!), ["gain"], "a neutral wheel disappears");
  const straight = applyOps(more.story as never, [{ op: "effect_set", target: "film", index: 0, grade: { curves: { master: [[0, 0], [1, 1]], r: [[0, 0], [1, 1]] } } }], ids);
  assert.equal(straight.story.effects![0].grade!.curves, undefined, "a straight curve is no curve");
  for (const bad of [{ curves: { master: [[0, 0]] } }, { curves: { master: [[0, 0], [0, 1]] } }, { curves: { x: [[0, 0], [1, 1]] } }, { curves: { master: [[0, 0], [1, 2]] } },
    { hsl: { pink: { h: 0.1 } } }, { hsl: { red: { q: 1 } } }, { wheels: { lift: { r: 2 } } }, { wheels: { mid: {} } }, { lut: { path: "uploads/none.cube" } }])
    assert.throws(() => applyOps(film, [{ op: "effect_add", target: "film", effect: "grade", grade: bad }], ids), OpError, JSON.stringify(bad));
  const nine = Array.from({ length: 9 }, (_, i) => [i / 8, i / 8]);
  assert.throws(() => applyOps(film, [{ op: "effect_add", target: "film", effect: "grade", grade: { curves: { master: nine } } }], ids), OpError);
});

test("grade phase 3: the bot reads a .cube file of the library, refuses bad ones, and a lut can be dosed and removed", async () => {
  const cube = (f: (v: number) => number) => ["TITLE \"Inverse\"", "LUT_3D_SIZE 2", ...[0, 1].flatMap(b => [0, 1].flatMap(g => [0, 1].map(r => [f(r), f(g), f(b)].join(" "))))].join("\n");
  storeBytes(bot.id, "uploads", "inverse.cube", Buffer.from(cube(v => 1 - v)));
  storeBytes(bot.id, "uploads", "cassee.cube", Buffer.from("LUT_3D_SIZE 2\n0 0 0"));
  const created = await videoStudioTool.run({ title: "Look", aspect: "vertical", scenes: [{ text: "Un", seconds: 6, style: "type" }] }, context);
  const name = String(created.content).match(/artifact-video-[a-f0-9-]{36}/)![0];
  const head = async () => JSON.parse(String((await studioReadTool.run({ name }, context)).content)).version;
  const edit = async (operations: object[]) => studioEditTool.run({ name, version: await head(), operations }, context);
  const ok = await edit([{ op: "effect_add", target: "film", effect: "grade", grade: { lut: { path: "uploads/inverse.cube", amount: 0.8 } } }]);
  assert.ok(!ok.isError, String(ok.content));
  const read = JSON.parse(String((await studioReadTool.run({ name }, context)).content));
  const stored = pageFiles.get(bot.id, "artifacts/" + name + ".html", "studio.json")!;
  const lut = JSON.parse(stored).effects[0].grade.lut;
  assert.deepEqual([lut.name, lut.size, lut.amount], ["Inverse", 17, 0.8]);
  assert.ok(read.version);
  const bad1 = await edit([{ op: "effect_set", target: "film", index: 0, grade: { lut: { path: "uploads/cassee.cube" } } }]);
  assert.ok(bad1.isError && /announces 8/.test(String(bad1.content)), String(bad1.content));
  const bad2 = await edit([{ op: "effect_set", target: "film", index: 0, grade: { lut: { path: "uploads/absent.cube" } } }]);
  assert.ok(bad2.isError && /not found/.test(String(bad2.content)), String(bad2.content));
  const bad3 = await edit([{ op: "effect_set", target: "film", index: 0, grade: { lut: { path: "../secret.txt" } } }]);
  assert.ok(bad3.isError && /not a .cube file/.test(String(bad3.content)), String(bad3.content));
  const dose = await edit([{ op: "effect_set", target: "film", index: 0, grade: { lut: { path: "uploads/inverse.cube", amount: 0.3 } } }]);
  assert.ok(!dose.isError);
  assert.equal(JSON.parse(pageFiles.get(bot.id, "artifacts/" + name + ".html", "studio.json")!).effects[0].grade.lut.amount, 0.3);
  const off = await edit([{ op: "effect_set", target: "film", index: 0, grade: { lut: null } }]);
  assert.ok(!off.isError, String(off.content));
  assert.equal(JSON.parse(pageFiles.get(bot.id, "artifacts/" + name + ".html", "studio.json")!).effects[0].grade, undefined);
});


test("chat creation and edit offer the same saved private project; stale edits offer no new card", async () => {
  const cards=()=>rows.all(bot.id,bot.generation).flatMap(r=>r.body.kind==="card" && r.body.card.type==="project_handoff" && r.body.card.project.studio==="video" ? [r.body.card.project] : []);
  const before=cards().length;
  const created=await videoStudioTool.run({title:"Handoff exact",aspect:"portrait",scenes:[{text:"Test",seconds:3,style:"type"}]},context);
  assert.equal(created.isError,undefined);
  const name=String(created.content).match(/artifact-video-[a-f0-9-]{36}/)![0],path="artifacts/"+name+".html";
  const first=cards().at(-1)!;
  assert.equal(cards().length,before+1);
  assert.equal(first.ownerId,owner.id);
  assert.deepEqual(first.version,{kind:"revision",value:pageVersions.list(bot.id,path)[0]!.id});
  const edited=await studioEditTool.run({name,version:pageVersions.list(bot.id,path)[0]!.id,operations:[{op:"film",set:{title:"Updated same montage"}}]},context);
  assert.equal(edited.isError,undefined);
  const second=cards().at(-1)!;
  assert.equal(cards().length,before+2);
  assert.equal(second.projectId,first.projectId,"no copy or new document token");
  assert.deepEqual(second.version,{kind:"revision",value:pageVersions.list(bot.id,path)[0]!.id});
  const stale=await studioEditTool.run({name,version:first.version.kind==="revision"?first.version.value:0,operations:[{op:"film",set:{title:"Wrong"}}]},context);
  assert.ok(stale.isError);
  assert.equal(cards().length,before+2);
});
