// Editing several items (web/src/lib/studioTimelineEdit.ts): multi-select, delete with or without closing the gap,
// copy / paste / duplicate, markers, layer animation steps (keyframes) and layers switched off — every result stays a
// valid montage for the server (validClips, validMarkers) and the editor (validStory, validCaptions). Then the real
// editor in a browser: the media bin, the track headers, the cutter, Shift-click, Ctrl+C / Ctrl+V, M and J/K/L.
import assert from "node:assert/strict";
import { test } from "node:test";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { mustRun } from "./require-env.mjs";
import {
  allItems, copyItems, cutOverlays, duplicateItems, hasSel, itemsIn, laneOf, nextStop, pasteItems, removeKey, removeMany,
  renameMarker, setClipOff, setKey, toggleMarker, toggleSel,
} from "../src/lib/studioTimelineEdit.ts";
import { clipPose, duration, validStory } from "../src/lib/studioStory.ts";
import { validCaptions } from "../../server/src/studiocaptions.ts";
import { playable, validClips, validMarkers } from "../../server/src/studioclips.ts";
import { timecode } from "../src/lib/studioTimecode.ts";

const film = () => ({
  title: "Été", aspect: "vertical", audio: "uploads/musique.mp3", offset: 0, muted: false, markers: [{ t: 1 }, { t: 5.5, name: "Fin", color: "#ff8a3d" }],
  scenes: [
    { text: "Un", seconds: 2, style: "capture", media: "uploads/a.jpg" },
    { text: "Deux", seconds: 3, style: "capture", media: "uploads/b.jpg" },
    { text: "Trois", seconds: 2, style: "capture", media: "" },
  ],
  clips: [
    { id: "logo", kind: "visual", name: "Logo", path: "uploads/logo.png", start: 5.5, inPoint: 0, outPoint: 1 },
    { id: "son", kind: "audio", name: "Son", path: "uploads/son.mp3", start: 0, inPoint: 0, outPoint: 1 },
  ],
  captions: [{ start: 0.2, end: 1.8, text: "Bonjour" }, { start: 2.5, end: 4.5, text: "Au milieu" }, { start: 5.2, end: 6.8, text: "Fin" }],
  motion: { type: "timeline", start: 5, end: 7, title: "Étapes", steps: ["Un", "Deux"] },
});
const valid = (s) => validStory(s) && validCaptions(s.captions, duration(s)) && validClips(s.clips) && validMarkers(s.markers, duration(s));

test("selection helpers: Shift-click toggles, a box picks what it crosses, every item has its track", () => {
  const s = film();
  const shot = { kind: "shot", index: 1 };
  assert.deepEqual(toggleSel([shot], shot), []);
  assert.equal(toggleSel([], shot).length, 1);
  assert.ok(hasSel([{ kind: "clip", id: "logo" }], { kind: "clip", id: "logo" }));
  assert.equal(allItems(s).length, 3 + 2 + 3 + 1 + 1);
  const caps = s.captions.map((_, index) => ({ kind: "caption", index }));
  assert.deepEqual(itemsIn(s, caps, 2, 3), [{ kind: "caption", index: 1 }]);
  assert.deepEqual(itemsIn(s, caps, 6, 1).length, 3, "a box drawn backwards works too");
  assert.deepEqual([shot, { kind: "clip", id: "x" }, caps[0], { kind: "motion" }, { kind: "music" }].map(laneOf), ["shots", "x", "captions", "titles", "music"]);
});

test("ripple delete: deleting a shot moves back what follows it; without ripple the layers stay where they were", () => {
  const s = film();
  const rippled = removeMany(s, [{ kind: "shot", index: 1 }], true);
  assert.deepEqual(rippled.scenes.map(c => c.text), ["Un", "Trois"]);
  assert.equal(rippled.clips[0].start, 2.5, "the logo moves back 3 s with the shot it followed");
  assert.equal(rippled.clips[1].start, 0, "what was before stays");
  assert.deepEqual(rippled.captions.map(c => [c.start, c.end]), [[0.2, 1.8], [2.2, 3.8]], "the subtitle inside the shot goes, the next one moves back");
  assert.deepEqual(rippled.markers, [{ t: 1 }, { t: 2.5, name: "Fin", color: "#ff8a3d" }], "markers keep name and colour when shifted");
  assert.deepEqual([rippled.motion.start, rippled.motion.end], [2, 4]);
  assert.ok(valid(rippled));
  const plain = removeMany(s, [{ kind: "shot", index: 1 }], false);
  assert.equal(plain.clips[0].start, 5.5);
  assert.ok(valid(plain));
  // Several items at once, indexes taken from the highest down; the last shot can never go.
  const many = removeMany(s, [{ kind: "caption", index: 0 }, { kind: "caption", index: 2 }, { kind: "clip", id: "son" }]);
  assert.deepEqual(many.captions.map(c => c.text), ["Au milieu"]);
  assert.deepEqual(many.clips.map(c => c.id), ["logo"]);
  const one = { ...s, scenes: [s.scenes[0]], clips: undefined, captions: undefined, motion: undefined, markers: undefined };
  assert.equal(removeMany(one, [{ kind: "shot", index: 0 }]), null);
  assert.deepEqual(s, film(), "nothing is mutated");
});

test("cutting a range out of the overlays collapses times inside it and never makes subtitles overlap", () => {
  const s = cutOverlays(film(), 1, 5.3);
  assert.deepEqual(s.captions.map(c => [c.start, c.end]), [[0.2, 1], [1, 2.5]]);
  assert.ok(validCaptions(s.captions, 10));
});

test("copy, paste and duplicate: new layer ids, shots after the current shot, overlapping subtitles left out", () => {
  const s = film();
  const board = copyItems(s, [{ kind: "clip", id: "logo" }, { kind: "caption", index: 2 }]);
  assert.equal(board.length, 1.6);
  assert.deepEqual(board.clips.map(c => c.start), [0.3]);
  const pasted = pasteItems(s, board, 0.5);
  assert.equal(pasted.story.clips.length, 3);
  const copy = pasted.story.clips.at(-1);
  assert.equal(copy.id, "logo-copie");
  assert.equal(copy.start, 0.8);
  assert.equal(pasted.story.captions.length, 3, "the subtitle would overlap « Bonjour »: left out");
  assert.ok(valid(pasted.story));
  const again = pasteItems(pasted.story, board, 0.5);
  assert.equal(again.story.clips.at(-1).id, "logo-copie-2");
  // Shots: inserted after the shot under the playhead.
  const shots = pasteItems(s, copyItems(s, [{ kind: "shot", index: 0 }]), 2.5);
  assert.deepEqual(shots.story.scenes.map(c => c.text), ["Un", "Deux", "Un", "Trois"]);
  assert.deepEqual(shots.selection, [{ kind: "shot", index: 2 }]);
  const dup = duplicateItems(s, [{ kind: "caption", index: 0 }]);
  assert.deepEqual(dup.story.captions[1], { start: 1.8, end: 2.5, text: "Bonjour" }, "cut to the room before the next subtitle");
  const dupShot = duplicateItems(s, [{ kind: "shot", index: 2 }]);
  assert.deepEqual(dupShot.story.scenes.map(c => c.text), ["Un", "Deux", "Trois", "Trois"]);
  assert.ok(valid(dup.story) && valid(dupShot.story));
  assert.equal(pasteItems(s, { shots: [], clips: [], captions: [{ start: 0, end: 1, text: "x" }], length: 1 }, 0.5), null, "nothing fits: no change");
});

test("markers: M adds one, M on it again takes it away; ↑ ↓ jump between cuts and markers", () => {
  const s = film();
  const added = toggleMarker(s, 3.2);
  assert.deepEqual(added.markers, [{ t: 1 }, { t: 3.2 }, { t: 5.5, name: "Fin", color: "#ff8a3d" }]);
  assert.deepEqual(toggleMarker(added, 3.21).markers, [{ t: 1 }, { t: 5.5, name: "Fin", color: "#ff8a3d" }], "within one frame: removed");
  const named = renameMarker(added, 3.2, { name: "  Chapitre   un ", color: "#00ff00" });
  assert.deepEqual(named.markers[1], { t: 3.2, name: "Chapitre un", color: "#00ff00" }, "name cleaned, colour kept");
  const unnamed = renameMarker(named, 3.2, { name: "", color: "" });
  assert.deepEqual(unnamed.markers[1], { t: 3.2 }, "empty name and colour are dropped");
  assert.ok(valid(named) && valid(unnamed));
  const none = toggleMarker(toggleMarker(s, 1), 5.5);
  assert.equal("markers" in none, false, "no empty list is saved");
  assert.equal(nextStop(s, 1.2, 1), 2);
  assert.equal(nextStop(s, 5, 1), 5.5);
  assert.equal(nextStop(s, 5.5, -1), 5);
  assert.ok(valid(added));
  assert.equal(validMarkers([2, 1], 10), false, "unsorted markers are refused");
  assert.equal(validMarkers([11], 10), false);
});

test("animation steps: smooth between steps, held outside, kept on the footage when the layer is trimmed", () => {
  let s = film();
  s = setKey(s, "logo", 5.5, { x: 0.2, opacity: 0 });
  s = setKey(s, "logo", 6.5, { x: 0.8, opacity: 1 });
  const logo = s.clips[0];
  assert.deepEqual(logo.keys.map(k => k.t), [0, 1]);
  assert.equal(logo.keys[0].scale, 0.5, "the first step records the current size");
  assert.ok(validClips(s.clips));
  assert.equal(clipPose(logo, -1).x, 0.2);
  assert.equal(clipPose(logo, 2).x, 0.8);
  assert.equal(clipPose(logo, 0.5).x, 0.5, "half way, half the move");
  assert.ok(clipPose(logo, 0.25).x < 0.35, "eased: it starts gently");
  // Changing the step under the playhead does not add one.
  const changed = setKey(s, "logo", 6.5, { scale: 0.9 });
  assert.equal(changed.clips[0].keys.length, 2);
  assert.equal(changed.clips[0].keys[1].scale, 0.9);
  const gone = removeKey(removeKey(s, "logo", 1), "logo", 0);
  assert.equal("keys" in gone.clips[0], false);
  assert.equal(gone.clips[0].x, 0.2, "the layer keeps the values of its last step");
  assert.equal(validClips([{ ...logo, keys: [{ t: 1 }, { t: 0.5 }] }]), false, "steps must be in order");
  assert.equal(validClips([{ ...s.clips[1], keys: [{ t: 0 }] }]), false, "a sound has no steps");
  assert.equal(setKey(film(), "son", 0.5, { x: 1 }).clips[1].keys, undefined);
});

test("a layer switched off is neither drawn nor heard, in the preview and in the export", () => {
  const s = setClipOff(setClipOff(film(), "son", true), "logo", true);
  assert.equal(s.clips[1].off, true);
  assert.ok(validClips(s.clips));
  assert.equal(validClips([{ ...s.clips[1], off: false }]), false, "only « true » is saved");
  assert.equal(playable(s).clips, undefined, "the export leaves out every layer switched off");
  assert.equal(setClipOff(s, "son", false).clips[1].off, undefined);
});

test("timecodes read hours, minutes, seconds and images at 25 images per second", () => {
  assert.equal(timecode(0), "00:00:00:00");
  assert.equal(timecode(65.48), "00:01:05:12");
  assert.equal(timecode(3725), "01:02:05:00");
  assert.equal(timecode(12, false, true), "0:12");
  assert.equal(timecode(12.2, true, true), "0:12:05");
});

// The real editor in a browser (dev gallery, section=studio).
let chromium;
try { ({ chromium } = await import("playwright")); } catch { /* optional outside CI */ }
test("in the editing room: media bin, track headers, cutter, Shift-click, copy/paste, markers and J/K/L", {
  skip: mustRun("SKLUBOT_REQUIRE_BROWSER", !chromium && "Playwright is not installed"), timeout: 120_000,
}, async (t) => {
  const { createServer } = await import("vite");
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const server = await createServer({ root, logLevel: "error", server: { port: 0, strictPort: false } });
  await server.listen();
  const browser = await chromium.launch({ executablePath: process.env.SKLUBOT_CHROMIUM_EXECUTABLE });
  t.after(async () => { await browser.close(); await server.close(); });
  const base = server.resolvedUrls?.local?.[0] ?? `http://localhost:${server.config.server.port}/`;
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 960 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.goto(`${base}?dev=gallery&embed=1&section=studio&lang=fr`);
  const lane = (name) => page.locator(`.studio-lane[aria-label="${name}"] [data-seg]`);
  await lane("Vidéo").first().waitFor({ timeout: 30_000 });
  // Wide room: media bin on the left with the montage's files, viewer, inspector, timeline; nothing scrolls like a page.
  await page.locator(".studio-room.is-wide .studio-bin-col .studio-bin-item").first().waitFor();
  assert.ok(await page.locator(".studio-bin-item").count() >= 6);
  assert.equal(await page.evaluate(() => document.scrollingElement.scrollHeight <= innerHeight + 1), true, "the room fits the window");
  const counts = async () => page.evaluate(() => Object.fromEntries([...document.querySelectorAll(".studio-lane[aria-label]")]
    .map(l => [l.getAttribute("aria-label"), l.querySelectorAll("[data-seg]").length])));
  // Shift-click two subtitles, copy, move the playhead to the end, paste: two more subtitles; undo removes both at once.
  const caps = lane("Sous-titres");
  await caps.nth(0).click();
  await caps.nth(1).click({ modifiers: ["Shift"] });
  await page.waitForFunction(() => /2 éléments/.test(document.querySelector(".studio-timeline-foot")?.textContent ?? ""));
  await page.keyboard.press("Control+c");
  await page.keyboard.press("End");
  await page.keyboard.press("ArrowUp"); // back to the last cut (11 s)
  await page.keyboard.press("Control+v");
  // Pasted at 11 s: the first subtitle fits before the end of the film, the second would start after it.
  await page.waitForFunction(() => document.querySelectorAll('.studio-lane[aria-label="Sous-titres"] [data-seg]').length === 4);
  await page.keyboard.press("Control+z");
  await page.waitForFunction(() => document.querySelectorAll('.studio-lane[aria-label="Sous-titres"] [data-seg]').length === 3);
  // M puts a marker at the playhead; M again takes it away.
  const markers = () => page.locator(".studio-ruler .studio-marker").count();
  const before = await markers();
  await page.keyboard.press("Home");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("m");
  await page.waitForFunction(n => document.querySelectorAll(".studio-ruler .studio-marker").length === n + 1, before);
  await page.keyboard.press("m");
  await page.waitForFunction(n => document.querySelectorAll(".studio-ruler .studio-marker").length === n, before);
  // The cutter (C) splits the shot where it is clicked; V goes back to selecting.
  await page.keyboard.press("c");
  const second = lane("Vidéo").nth(1);
  const box = await second.boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForFunction(() => document.querySelectorAll('.studio-lane[aria-label="Vidéo"] [data-seg]').length === 6);
  await page.keyboard.press("v");
  // Locking the subtitles track keeps Delete from removing its items.
  await page.getByRole("button", { name: "Verrouiller Sous-titres" }).click();
  await caps.nth(0).click();
  await page.keyboard.press("Delete");
  await page.waitForTimeout(200);
  assert.equal((await counts())["Sous-titres"], 3);
  // Hiding the layer switches it off (striped), and is one undo step.
  await page.getByRole("button", { name: "Masquer Superposition" }).click();
  await page.locator('.studio-lane[aria-label="Superposition"] .studio-seg.is-off').waitFor();
  await page.keyboard.press("Control+z");
  await page.waitForFunction(() => !document.querySelector('.studio-lane[aria-label="Superposition"] .studio-seg.is-off'));
  // L plays (then fast-forwards), K stops, J goes backwards: the timecode moves each way.
  const code = () => page.locator(".studio-timecode").textContent();
  await page.keyboard.press("End");
  await page.keyboard.press("j");
  await page.waitForTimeout(400);
  await page.keyboard.press("k");
  assert.notEqual(await code(), "0:13 / 0:13");
  // The waveform of the music is drawn, and the timeline zoom slider zooms.
  await page.locator('.studio-lane[aria-label="Musique"] canvas.studio-wave').waitFor({ timeout: 15_000 });
  const width = async () => page.locator(".studio-timeline-content").evaluate(el => el.getBoundingClientRect().width);
  const w1 = await width();
  await page.locator(".studio-zoom-range").fill("50");
  assert.ok(await width() > w1 * 2);
  await page.getByRole("button", { name: "Voir tout le film" }).click();
  // The panels resize with the keyboard on their bars.
  const tl = page.getByRole("separator", { name: "Hauteur de la frise" });
  const h1 = await page.locator(".studio-timeline").evaluate(el => el.getBoundingClientRect().height);
  await tl.focus();
  await page.keyboard.press("ArrowUp"); await page.keyboard.press("ArrowUp");
  assert.ok(await page.locator(".studio-timeline").evaluate(el => el.getBoundingClientRect().height) > h1 + 20);
  await ctx.close();
  assert.deepEqual(errors, []);
});

test("« + Texte » puts a text at the playhead, else in the next free moment, and keeps the subtitles valid", async () => {
  const { captionAt } = await import("../src/lib/studioQuickAdd.ts");
  const { validCaptions } = await import("../../server/src/studiocaptions.ts");
  const { duration } = await import("../src/lib/studioStory.ts");
  const film = { title: "T", aspect: "vertical", audio: "", offset: 0, muted: false,
    scenes: [{ text: "", seconds: 10, style: "capture", media: "" }],
    captions: [{ start: 1, end: 3, text: "A" }, { start: 3.2, end: 5, text: "B" }, { start: 8, end: 9, text: "C" }] };
  const at = (t) => captionAt(film, t, "Ton texte");
  assert.deepEqual(at(0).story.captions[0], { start: 0, end: 1, text: "Ton texte" }, "up to the next text");
  assert.equal(at(0).index, 0);
  assert.deepEqual(at(2).story.captions[2], { start: 5, end: 7, text: "Ton texte" }, "no room at 2 s: the next free moment");
  assert.deepEqual(at(6).story.captions[2], { start: 6, end: 8, text: "Ton texte" });
  assert.deepEqual(at(9.8).story.captions[3], { start: 9, end: 10, text: "Ton texte" }, "near the end: the last free moment");
  for (const t of [0, 2, 6, 9.8]) assert.ok(validCaptions(at(t).story.captions, duration(film)));
  assert.equal(captionAt({ ...film, captions: [{ start: 0, end: 10, text: "Plein" }] }, 2, "x"), null);
  assert.deepEqual(captionAt({ ...film, captions: undefined }, 4, "x").story.captions, [{ start: 4, end: 6, text: "x" }]);
});
