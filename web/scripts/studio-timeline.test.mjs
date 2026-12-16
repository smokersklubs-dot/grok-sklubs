// Timeline editing (web/src/lib/studioTimelineOps.ts): trim, split, move, delete, snapping and undo/redo keep a
// montage valid (validStory, validCaptions, validClips) and never touch what was not edited.
import assert from "node:assert/strict";
import { test } from "node:test";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { mustRun } from "./require-env.mjs";
import {
  FRAME, beatTimes, cutPoints, emptyHistory, moveItem, moveShot, record, redo, removeItem, snap, snapTargets, span,
  splitAt, trimItem, trimShot, undo,
} from "../src/lib/studioTimelineOps.ts";
import { duration, validStory } from "../src/lib/studioStory.ts";
import { validCaptions } from "../../server/src/studiocaptions.ts";
import { validClips } from "../../server/src/studioclips.ts";

const film = () => ({
  title: "Été", aspect: "vertical", audio: "uploads/musique.mp3", offset: 0.5, muted: false, beats: [0.5, 1, 1.5, 2, 2.5],
  scenes: [
    { text: "Ouverture", seconds: 2, style: "capture", media: "uploads/plage.jpg", camera: "ken-burns" },
    { text: "", seconds: 3, style: "capture", media: "uploads/rush.mp4", transition: "fade", mediaIn: 1 },
    { text: "Fin", seconds: 2, style: "capture", media: "" },
  ],
  clips: [{ id: "logo", kind: "visual", name: "Logo", path: "uploads/logo.png", start: 1, inPoint: 0, outPoint: 2 }],
  captions: [{ start: 0.5, end: 1.5, text: "Bonjour à tous" }, { start: 2, end: 6.5, text: "On part à la plage" }],
  motion: { type: "timeline", start: 4, end: 6.5, title: "Étapes", steps: ["Un", "Deux"] },
});
const valid = (s) => validStory(s) && validCaptions(s.captions, duration(s)) && validClips(s.clips);

test("trimming a shot by its end ripples the film, keeps half a second, and cuts subtitles past the new end", () => {
  const s = film();
  const longer = trimShot(s, 0, "end", 0.75);
  assert.equal(longer.scenes[0].seconds, 2.75);
  assert.deepEqual(cutPoints(longer), [0, 2.75, 5.75, 7.75]);
  assert.equal(trimShot(s, 0, "end", -10).scenes[0].seconds, 0.5);
  const shorter = trimShot(s, 2, "end", -1.5);
  assert.equal(duration(shorter), 5.5);
  assert.equal(shorter.captions[1].end, 5.5);
  assert.deepEqual(span(shorter, { kind: "motion" }), { start: 4, end: 5.5 });
  assert.ok(valid(shorter) && valid(longer));
  assert.deepEqual(s, film(), "the original montage is not mutated");
});

test("trimming a video shot by its start moves its in-point; a still just gets shorter", () => {
  const s = film();
  const video = trimShot(s, 1, "start", 0.8);
  assert.equal(video.scenes[1].seconds, 2.2);
  assert.equal(video.scenes[1].mediaIn, 1.8);
  assert.equal(trimShot(s, 1, "start", -5).scenes[1].mediaIn, undefined, "cannot start before the beginning of the rush");
  assert.equal(trimShot(s, 1, "start", -5).scenes[1].seconds, 4);
  const still = trimShot(s, 0, "start", 0.5);
  assert.equal(still.scenes[0].seconds, 1.5);
  assert.equal(still.scenes[0].mediaIn, undefined);
  assert.ok(valid(video) && valid(still));
});

test("splitting at the playhead makes two shots that play the same footage, with the title kept once", () => {
  const s = film();
  const cut = splitAt(s, { kind: "shot", index: 1 }, 3.25);
  assert.ok(cut);
  assert.deepEqual(cut.selection, { kind: "shot", index: 2 });
  const [a, b] = cut.story.scenes.slice(1, 3);
  assert.equal(a.seconds, 1.25);
  assert.equal(a.transition, "fade");
  assert.deepEqual({ seconds: b.seconds, mediaIn: b.mediaIn, transition: b.transition, text: b.text }, { seconds: 1.75, mediaIn: 2.25, transition: undefined, text: "" });
  assert.equal(duration(cut.story), duration(s));
  assert.equal(splitAt(s, { kind: "shot", index: 1 }, 2.2), null, "too close to the cut");
  const clip = splitAt(s, { kind: "clip", id: "logo" }, 1.5);
  assert.deepEqual(clip.story.clips.map(c => [c.id, c.start, c.inPoint, c.outPoint]), [["logo", 1, 0, 0.5], ["logo-2", 1.5, 0.5, 2]]);
  const caption = splitAt(s, { kind: "caption", index: 1 }, 4.25);
  assert.deepEqual(caption.story.captions.slice(1).map(c => c.text), ["On part à", "la plage"]);
  for (const r of [cut, clip, caption]) assert.ok(valid(r.story));
});

test("moving: shots reorder, other items slide in time without overlapping their neighbours", () => {
  const s = film();
  assert.deepEqual(moveShot(s, 0, 2).scenes.map(c => c.text), ["", "Fin", "Ouverture"]);
  assert.equal(moveItem(s, { kind: "clip", id: "logo" }, 2.5).clips[0].start, 3.5);
  assert.equal(moveItem(s, { kind: "clip", id: "logo" }, -9).clips[0].start, 0);
  const cue = moveItem(s, { kind: "caption", index: 0 }, 5);
  assert.deepEqual(cue.captions[0], { start: 1, end: 2, text: "Bonjour à tous" }, "stops at the next subtitle");
  assert.deepEqual(span(moveItem(s, { kind: "motion" }, -1), { kind: "motion" }), { start: 3, end: 5.5 });
  assert.equal(moveItem(s, { kind: "music" }, 1.25).offset, 1.75);
  assert.deepEqual(beatTimes(moveItem(s, { kind: "music" }, 1)), [2, 2.5, 3, 3.5, 4]);
  assert.ok(valid(cue));
});

test("edge trims of clips, subtitles and the animated timeline stay inside their limits", () => {
  const s = film();
  const clip = trimItem(s, { kind: "clip", id: "logo" }, "start", 0.5).clips[0];
  assert.deepEqual([clip.start, clip.inPoint, clip.outPoint], [1.5, 0.5, 2]);
  assert.equal(trimItem(s, { kind: "clip", id: "logo" }, "start", -3).clips[0].start, 1, "no in-point before the file start");
  assert.equal(trimItem(s, { kind: "clip", id: "logo" }, "end", -5).clips[0].outPoint, 0.04);
  assert.equal(trimItem(s, { kind: "caption", index: 0 }, "end", 3).captions[0].end, 2);
  assert.equal(trimItem(s, { kind: "caption", index: 1 }, "start", -3).captions[1].start, 1.5);
  assert.deepEqual(span(trimItem(s, { kind: "motion" }, "start", 9), { kind: "motion" }), { start: 6, end: 6.5 });
});

test("snapping finds cuts, beats and the playhead within the tolerance only", () => {
  const s = film();
  const targets = snapTargets(s, 3.3, { kind: "clip", id: "logo" });
  for (const t of [0, 2, 5, 7, 1, 3, 3.3, 0.5, 1.5, 4]) assert.ok(targets.includes(t), String(t));
  assert.equal(snap(2.04, targets, 0.1), 2);
  assert.equal(snap(3.27, targets, 0.1), 3.3);
  assert.equal(snap(2.8, targets, 0.1), 2.8);
  assert.equal(FRAME, 0.04);
});

test("delete keeps one shot, and undo/redo walk back and forth through the edits", () => {
  const s = film();
  assert.equal(removeItem({ ...s, scenes: [s.scenes[0]] }, { kind: "shot", index: 0 }), null);
  const fewer = removeItem(s, { kind: "shot", index: 1 });
  assert.equal(fewer.scenes.length, 2);
  assert.ok(valid(fewer));
  assert.equal(removeItem(s, { kind: "clip", id: "logo" }).clips, undefined);
  const silent = removeItem(s, { kind: "music" });
  assert.deepEqual([silent.audio, silent.offset, silent.beats], ["", 0, undefined]);
  let history = emptyHistory(), now = s;
  for (const next of [trimShot(now, 0, "end", 1), fewer]) { history = record(history, now); now = next; }
  const back = undo(history, now);
  assert.equal(back.story.scenes[0].seconds, 3);
  const first = undo(back.history, back.story);
  assert.deepEqual(first.story, s);
  assert.equal(undo(first.history, first.story), null);
  const again = redo(first.history, first.story);
  assert.equal(again.story.scenes[0].seconds, 3);
  assert.equal(record(again.history, again.story).future.length, 0, "a new edit clears the redo list");
});

// The real editor in a browser (dev gallery, section=studio): keyboard and touch edit the timeline, undo restores it.
let chromium;
try { ({ chromium } = await import("playwright")); } catch { /* optional outside CI */ }
test("in the editor, S splits the selected shot, Ctrl+Z / Ctrl+Shift+Z undo and redo, arrows step one frame, touch selects", {
  skip: mustRun("SKLUBOT_REQUIRE_BROWSER", !chromium && "Playwright is not installed"), timeout: 120_000,
}, async (t) => {
  const { createServer } = await import("vite");
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const server = await createServer({ root, logLevel: "error", server: { port: 0, strictPort: false } });
  await server.listen();
  const browser = await chromium.launch({ executablePath: process.env.SKLUBOT_CHROMIUM_EXECUTABLE });
  t.after(async () => { await browser.close(); await server.close(); });
  const base = server.resolvedUrls?.local?.[0] ?? `http://localhost:${server.config.server.port}/`;
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.goto(`${base}?dev=gallery&embed=1&section=studio&lang=fr`);
  const shots = page.locator('.studio-lane[aria-label="Vidéo"] [data-seg]');
  await shots.first().waitFor({ timeout: 30_000 });
  assert.equal(await shots.count(), 5);
  // The friendly time is shown once, under the preview; the frame-accurate timecode is its tooltip.
  const exact = () => page.locator(".studio-timecode").getAttribute("title");
  // Seek to 1.5 s with the playhead slider, select the first shot, split it with S.
  // The timeline is the scrub bar: a click on the ruler at 1.5 s.
  const ruler = await page.locator(".studio-ruler").boundingBox();
  const total = await page.evaluate(() => Number(document.querySelector(".studio-timecode")?.getAttribute("title")?.split("/ ")[1]?.split(":").slice(1, 3).reduce((m, x) => m * 60 + Number(x), 0)) || 13);
  await page.keyboard.press("n"); // no snapping, so the click lands where it is
  await page.mouse.click(ruler.x + ruler.width * 1.5 / total, ruler.y + ruler.height / 2);
  await page.keyboard.press("n");
  await shots.first().click();
  await page.locator("body").click({ position: { x: 2, y: 2 } }).catch(() => {});
  await page.keyboard.press("s");
  await page.waitForFunction(() => document.querySelectorAll('.studio-lane[aria-label="Vidéo"] [data-seg]').length === 6);
  await page.keyboard.press("Control+z");
  await page.waitForFunction(() => document.querySelectorAll('.studio-lane[aria-label="Vidéo"] [data-seg]').length === 5);
  await page.keyboard.press("Control+Shift+z");
  await page.waitForFunction(() => document.querySelectorAll('.studio-lane[aria-label="Vidéo"] [data-seg]').length === 6);
  await page.keyboard.press("Control+z");
  // The right arrow steps one frame (1/25 s).
  const before = await exact();
  await page.keyboard.press("ArrowRight"); await page.keyboard.press("ArrowRight"); await page.keyboard.press("ArrowRight");
  await page.waitForFunction(b => document.querySelector(".studio-timecode")?.getAttribute("title") !== b, before);
  assert.match(await exact(), /^00:00:01:(15|16) \//);
  assert.match(await page.locator(".studio-timecode b").textContent(), /^0:01\.[56]$/, "paused between two seconds: tenths");
  // The delete button removes the selected subtitle; undo brings it back.
  const captions = page.locator('.studio-lane[aria-label="Sous-titres"] [data-seg]');
  assert.equal(await captions.count(), 3);
  await captions.nth(1).click();
  await page.getByRole("button", { name: "Supprimer", exact: true }).first().click();
  await page.waitForFunction(() => document.querySelectorAll('.studio-lane[aria-label="Sous-titres"] [data-seg]').length === 2);
  await page.getByRole("button", { name: "Annuler", exact: true }).first().click();
  await page.waitForFunction(() => document.querySelectorAll('.studio-lane[aria-label="Sous-titres"] [data-seg]').length === 3);
  await ctx.close();
  // On a phone, every control is at least 44 px; a tap selects a shot, and its bottom bar opens its settings.
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const mobile = await phone.newPage();
  mobile.on("pageerror", e => errors.push(e.message));
  await mobile.goto(`${base}?dev=gallery&embed=1&section=studio&lang=fr`);
  const tiles = mobile.locator('.studio-lane[aria-label="Vidéo"] [data-seg]');
  await tiles.first().waitFor({ timeout: 30_000 });
  const small = await mobile.evaluate(() => [...document.querySelectorAll(".studio-tool, .studio-player-key, .studio-tabs button, .studio-phone-bar button")]
    .map(b => b.getBoundingClientRect()).filter(r => r.width && (r.width < 44 || r.height < 44)).length);
  assert.equal(small, 0, "touch targets under 44 px");
  await tiles.nth(2).locator(".studio-seg-body").tap();
  await mobile.locator('.studio-lane[aria-label="Vidéo"] .studio-seg.is-selected').waitFor();
  await mobile.locator('.studio-phone-bar [data-action="animation"]').tap();
  await mobile.waitForFunction(() => /Plan 3/.test(document.querySelector(".studio-sheet")?.textContent ?? ""));
  await phone.close();
  assert.deepEqual(errors, []);
});
