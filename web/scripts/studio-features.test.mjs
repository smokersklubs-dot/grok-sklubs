// New studio tools (docs/STUDIO-VIDEO.md): motion maths, automatic punch-ins, clip speed, the quality check, and — in
// a real Chromium, with the module the Linux export uses — word captions, clip zooms and the new transitions drawing
// the same pixels for the same instant, whatever was drawn before.
import assert from "node:assert/strict";
import { test } from "node:test";
import { easings, frameAt, interpolate, series, spring, mixColor, fitText, templateValues, steps } from "../src/lib/studioMotionMath.ts";
import { punchIns, zoomAt, PUNCH_GAP } from "../src/lib/studioClipZoom.ts";
import { setClipSpeed, snapSpeed } from "../src/lib/studioSpeed.ts";
import { checkFrames, checkMontage, slideshowScore, addCameraMoves } from "../src/lib/studioQuality.ts";
import { duration, fitWords, validStory } from "../src/lib/studioStory.ts";
import { transitionLength } from "../src/lib/studioPresets.ts";
import { studioCanvasSource } from "../../server/src/studiocanvassource.ts";
import { mustRun } from "./require-env.mjs";

let chromium = null;
try { ({ chromium } = await import("playwright")); } catch { /* not installed */ }

const film = { title: "T", aspect: "vertical", audio: "", offset: 0, muted: false, scenes: [{ text: "", seconds: 10, style: "capture", media: "" }] };

test("motion maths: frames, interpolation, springs, colours, fitting text and template values", () => {
  assert.equal(frameAt(1, 30), 30);
  assert.equal(frameAt(2.3, 10), 23, "float noise does not lose a frame");
  assert.equal(interpolate(5, [0, 10], [0, 100]), 50);
  assert.equal(interpolate(20, [0, 10], [0, 100]), 100, "clamped by default");
  assert.equal(interpolate(20, [0, 10], [0, 100], { extrapolate: "extend" }), 200);
  assert.equal(interpolate(5, [0, 10], [0, 100], { easing: steps(2) }), 50);
  assert.deepEqual(series([10, 20, 5], [0, 4]), [0, 10, 26]);
  for (const curve of Object.values(easings)) assert.ok(Math.abs(curve(1) - 1) < 1e-9 && Math.abs(curve(0)) < 1e-9);
  assert.equal(spring(0, 30), 0);
  assert.ok(Math.abs(spring(30 * 5, 30) - 1) < 0.005, "a spring settles");
  assert.equal(spring(12, 30), spring(12, 30), "pure");
  assert.equal(mixColor("#000000", "#ffffff", 0), "rgb(0,0,0)");
  assert.equal(mixColor("#000000", "#ffffff", 1), "rgb(255,255,255)");
  assert.equal(fitText(size => size * 10, 300, 80, 12), 30);
  assert.equal(fitText(size => size * 10, 50, 80, 12), 12, "never under the minimum");
  const schema = { title: { kind: "text", default: "Salut", max: 10 }, size: { kind: "number", default: 3, min: 1, max: 5 } };
  assert.deepEqual(templateValues(schema, {}), { values: { title: "Salut", size: 3 } });
  assert.ok("error" in templateValues(schema, { title: "x".repeat(40) }));
  assert.ok("error" in templateValues(schema, { other: 1 }));
});

test("automatic punch-ins zoom on important words, two seconds apart at least, inside the clip", () => {
  const words = [0, 0.5, 1, 4, 4.5, 9].map((t, i) => ({ start: t, end: t + 0.3, text: "mot" + i, ...(i !== 2 ? { em: true } : {}) }));
  const keys = punchIns(words, t => t < 8 ? t + 1 : null);
  assert.ok(keys.length > 0);
  for (let i = 1; i < keys.length; i++) assert.ok(keys[i].t > keys[i - 1].t);
  const peaks = keys.filter(k => k.scale > 1.01).map(k => k.t);
  const starts = peaks.filter((t, i) => i === 0 || t - peaks[i - 1] > 0.5);
  for (let i = 1; i < starts.length; i++) assert.ok(starts[i] - starts[i - 1] >= PUNCH_GAP - 1e-6);
  assert.ok(keys.every(k => k.t >= 0 && k.t <= 9.5), "the word at 9 s is outside the clip");
  assert.deepEqual(zoomAt([], 3), { scale: 1, x: 0.5, y: 0.5 });
  const mid = zoomAt([{ t: 0, scale: 1, x: 0.5, y: 0.5, ease: "linear" }, { t: 2, scale: 2, x: 0.5, y: 0.5 }], 1);
  assert.ok(Math.abs(mid.scale - 1.5) < 1e-9);
});

test("clip speed: snapping, ripple, keep length, and words follow the clip", () => {
  assert.equal(snapSpeed(1.27), 1.25);
  assert.equal(snapSpeed(9), 4);
  const clip = { id: "v", name: "Rush", kind: "visual", path: "uploads/r.mp4", start: 0, inPoint: 0, outPoint: 4 };
  const after = { ...clip, id: "w", start: 4, inPoint: 4, outPoint: 6 };
  const story = { ...film, clips: [clip, after], words: [{ start: 2, end: 2.4, text: "milieu" }] };
  const fast = setClipSpeed(story, "v", 2);
  assert.ok(fast && validStory(fast));
  const v = fast.clips.find(c => c.id === "v");
  assert.equal(v.speed, 2);
  assert.ok(Math.abs(fast.clips.find(c => c.id === "w").start - 2) < 1e-9, "the next clip moves back");
  assert.ok(Math.abs(fast.words[0].start - 1) < 1e-9, "the words follow the faster clip");
  const kept = setClipSpeed(story, "v", 2, { keepLength: true });
  assert.ok(kept);
  assert.ok(Math.abs(kept.clips.find(c => c.id === "w").start - 4) < 1e-9);
  assert.equal(setClipSpeed(story, "v", 1).clips.find(c => c.id === "v").speed, undefined, "×1 writes no field");
});

test("the quality check finds black or frozen pictures, an empty start, a slideshow and a missing platform", () => {
  const samples = [];
  for (let t = 0; t < 10; t += 0.25) samples.push({ t, luma: t >= 2 && t < 3 ? 2 : 120, change: t >= 5 && t < 8 ? 0 : 20, video: true });
  assert.deepEqual(checkFrames(samples).map(p => [p.kind, p.time]), [["black", 2], ["frozen", 5]]);
  const stills = { ...film, scenes: Array.from({ length: 6 }, () => ({ text: "", seconds: 3, style: "capture", media: "uploads/p.png" })) };
  const kinds = checkMontage(stills).map(p => p.kind);
  assert.ok(kinds.includes("hook"));
  assert.ok(kinds.includes("loudness"));
  assert.ok(slideshowScore(stills) > 60 && kinds.includes("slideshow"));
  const moved = addCameraMoves(stills);
  assert.ok(validStory(moved));
  assert.ok(slideshowScore(moved) < slideshowScore(stills));
  assert.equal(duration(moved), duration(stills));
});

test("new fields: the platform must match the format, and transitions follow the platform's length", () => {
  assert.ok(validStory({ ...film, platform: "tiktok" }));
  assert.equal(validStory({ ...film, platform: "youtube" }), false);
  assert.equal(validStory({ ...film, ducking: { db: 50, tracks: ["music"] } }), false);
  assert.ok(validStory({ ...film, words: [{ start: 0, end: 1, text: "un" }], wordStyle: { look: "karaoke", perLine: 2, place: "top", ink: "#ffffff", accent: "#ff0000" } }));
  assert.ok(transitionLength("fade", 3, 3, 0.6) > transitionLength("fade", 3, 3, 0.3));
  // A shorter film keeps its words valid: past the end they go, the last one stops at the end.
  const words = [{ start: 1, end: 2, text: "un" }, { start: 4.5, end: 5.5, text: "deux" }, { start: 6, end: 7, text: "trois" }];
  const short = fitWords({ ...film, scenes: [{ ...film.scenes[0], seconds: 5 }], words });
  assert.deepEqual(short.words, [words[0], { ...words[1], end: 5 }]);
  assert.ok(validStory(short));
  assert.equal(fitWords({ ...film, words }).words, words, "unchanged when it fits");
});

test("in Chromium, word captions, clip zooms and new transitions draw the same frame for the same instant", { skip: mustRun("SKLUBOT_REQUIRE_BROWSER", !chromium && "Playwright is not installed") }, async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.setContent("<!doctype html><body></body>");
    const module = "data:text/javascript;base64," + Buffer.from(studioCanvasSource()).toString("base64");
    const result = await page.evaluate(async (src) => {
      const timeline = await import(src);
      const picture = (w, h, hue) => {
        const c = document.createElement("canvas"); c.width = w; c.height = h;
        const x = c.getContext("2d");
        const g = x.createLinearGradient(0, 0, w, h); g.addColorStop(0, `hsl(${hue} 70% 55%)`); g.addColorStop(1, `hsl(${hue + 90} 60% 25%)`);
        x.fillStyle = g; x.fillRect(0, 0, w, h); x.fillStyle = "#fff"; x.fillRect(w * 0.4, h * 0.3, w * 0.2, h * 0.2);
        const img = new Image(); img.src = c.toDataURL("image/png");
        return img.decode().then(() => img);
      };
      const assets = new Map([["uploads/a.png", await picture(180, 320, 20)], ["uploads/b.png", await picture(180, 320, 200)], ["clip:z", await picture(160, 90, 300)]]);
      const shot = (o) => ({ text: "", seconds: 2, style: "capture", media: "uploads/a.png", ...o });
      const words = ["Voici", "le", "studio", "qui", "parle", "vite."].map((text, i) => ({ start: 0.2 + i * 0.4, end: 0.5 + i * 0.4, text, ...(i === 2 ? { em: true } : {}) }));
      const story = {
        title: "Essai", aspect: "vertical", audio: "", offset: 0, muted: false, platform: "tiktok", words,
        wordStyle: { look: "highlight", perLine: 3, place: "middle", ink: "#ffffff", accent: "#ffd23f", emoji: true },
        clips: [{ id: "z", name: "Zoom", kind: "visual", path: "uploads/b.png", start: 0, inPoint: 0, outPoint: 3,
          zoom: [{ t: 0, scale: 1, x: 0.5, y: 0.5 }, { t: 1, scale: 1.6, x: 0.3, y: 0.4, ease: "bounce" }] }],
        scenes: [shot({}), shot({ media: "uploads/b.png", transition: "slide-up" }), shot({ transition: "blur-dissolve" }),
          shot({ media: "uploads/b.png", transition: "fade-white" }), shot({ transition: "zoom-out" })],
      };
      const canvas = document.createElement("canvas"); canvas.width = 144; canvas.height = 256;
      const grab = (s, t) => { timeline.drawFrame(canvas, s, assets, t); return canvas.getContext("2d").getImageData(0, 0, 144, 256).data.join(","); };
      const times = [0.3, 0.9, 1.5, 2.1, 2.15, 4.1, 4.2, 6.05, 8.1, 9.5];
      const first = times.map(t => grab(story, t));
      const again = [...times].reverse().map(t => grab(story, t)).reverse();
      const looks = ["highlight", "pop", "karaoke", "box", "single", "typewriter"].map(look => grab({ ...story, wordStyle: { ...story.wordStyle, look } }, 0.9));
      const plain = grab({ ...story, wordStyle: undefined }, 0.9);
      const noZoom = grab({ ...story, clips: [{ ...story.clips[0], zoom: undefined }] }, 1.5);
      return { same: first.map((f, i) => f === again[i]), looks: new Set(looks).size, captionsShow: plain !== first[1], zoomShows: noZoom !== first[2], distinct: new Set(first).size };
    }, module);
    assert.deepEqual(result.same, result.same.map(() => true), "same instant → same pixels");
    assert.equal(result.looks, 6, "each caption look draws differently");
    assert.ok(result.captionsShow, "word captions are drawn");
    assert.ok(result.zoomShows, "the clip zoom changes the picture");
    assert.equal(result.distinct, 10, "the film moves");
  } finally { await browser.close(); }
});
