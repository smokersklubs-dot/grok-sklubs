// Premium presets (web/src/lib/studioPresets.ts): the editor knows the same preset names as the server, and in a real
// Chromium the export module (the one server/src/studiocanvassource.ts builds) draws exactly the same pixels for
// the same instant, whatever was drawn before — the guarantee that the MP4 matches the preview.
import assert from "node:assert/strict";
import { test } from "node:test";
import { presetIds, transitionAt, transitionLength, ease } from "../src/lib/studioPresets.ts";
import { validStory, visualTimes } from "../src/lib/studioStory.ts";
import { studioCameras, studioLooks, studioTextStyles, studioTransitions } from "../../server/src/studiopresets.ts";
import { studioCanvasSource } from "../../server/src/studiocanvassource.ts";
import { mustRun } from "./require-env.mjs";

let chromium = null;
try { ({ chromium } = await import("playwright")); } catch { /* not installed */ }

test("the editor and the server accept the same presets, and the editor rejects unknown ones", () => {
  assert.deepEqual(presetIds.transition, [...studioTransitions]);
  assert.deepEqual(presetIds.camera, [...studioCameras]);
  assert.deepEqual(presetIds.textStyle, [...studioTextStyles]);
  assert.deepEqual(presetIds.look, [...studioLooks]);
  const shot = { text: "A", seconds: 2, style: "capture", media: "" };
  const film = { title: "T", aspect: "square", audio: "", offset: 0, muted: false, scenes: [shot] };
  assert.ok(validStory({ ...film, look: "cine", beats: [0.5, 1], scenes: [{ ...shot, transition: "zoom", camera: "parallax", textStyle: "mask", focus: { x: 0.2, y: 0.8 }, mediaIn: 2 }] }));
  for (const bad of [{ transition: "wipe" }, { camera: "drone" }, { textStyle: "glow" }, { focus: { x: -1, y: 0 } }, { mediaIn: Number.NaN }])
    assert.equal(validStory({ ...film, scenes: [{ ...shot, ...bad }] }), false, JSON.stringify(bad));
  assert.equal(validStory({ ...film, look: "vhs" }), false);
  assert.equal(validStory({ ...film, beats: [1, 1] }), false);
});

test("transitions start at the cut, fit short shots, and keep the outgoing rush running", () => {
  const scenes = [{ seconds: 1, media: "uploads/a.mp4", mediaIn: 2 }, { seconds: 3, media: "uploads/b.mp4", transition: "fade" }];
  assert.equal(transitionLength("fade", 1, 3), 0.45);
  assert.deepEqual(transitionAt(scenes, 1, 0.1), { kind: "fade", p: 0.1 / 0.45 });
  assert.equal(transitionAt(scenes, 1, 0.5), null);
  assert.equal(transitionAt(scenes, 0, 0.1), null);
  const times = visualTimes({ scenes }, 1.2);
  assert.ok(Math.abs(times.get("uploads/a.mp4") - 3.2) < 1e-9);
  assert.ok(Math.abs(times.get("uploads/b.mp4") - 0.2) < 1e-9);
  assert.equal(visualTimes({ scenes }, 1.6).has("uploads/a.mp4"), false);
  for (const curve of Object.values(ease)) {
    assert.equal(curve(0) + 0, 0);
    assert.equal(Math.round(curve(1) * 1e9) / 1e9, 1);
    assert.ok(curve(0.01) < 0.1 && curve(0.05) < curve(0.5) && curve(0.5) < curve(0.95), "eased and rising, never a jump");
  }
});

test("in Chromium, the export module draws the same frame for the same instant with every preset", { skip: mustRun("SKLUBOT_REQUIRE_BROWSER", !chromium && "Playwright is not installed") }, async () => {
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
      const assets = new Map([["uploads/wide.png", await picture(320, 180, 20)], ["uploads/tall.png", await picture(180, 320, 200)]]);
      const shot = (o) => ({ text: "Un titre qui bouge", seconds: 2, style: "capture", media: "uploads/wide.png", ...o });
      const story = {
        title: "Essai", aspect: "vertical", audio: "", offset: 0, muted: false, look: "cine",
        captions: [{ start: 0.2, end: 7.5, text: "Sous-titre" }],
        scenes: [
          shot({ camera: "ken-burns", textStyle: "words" }),
          shot({ media: "uploads/tall.png", transition: "fade", camera: "push-in", textStyle: "mask" }),
          shot({ transition: "slide", camera: "parallax", textStyle: "letters", focus: { x: 0.2, y: 0.5 } }),
          shot({ media: "uploads/tall.png", transition: "zoom", textStyle: "lower-third" }),
          shot({ transition: "blur", camera: "ken-burns" }),
          shot({ transition: "fade-black", media: "", style: "editorial" }),
        ],
      };
      const canvas = document.createElement("canvas"); canvas.width = 144; canvas.height = 256;
      const grab = (s, t) => { timeline.drawFrame(canvas, s, assets, t); return canvas.getContext("2d").getImageData(0, 0, 144, 256).data.join(","); };
      const times = [0, 0.37, 2.1, 2.25, 3.5, 4.12, 6.2, 8.15, 8.3, 10.4, 10.6, 11.99];
      const first = times.map(t => grab(story, t));
      const again = [...times].reverse().map(t => grab(story, t)).reverse();
      const neutral = grab({ ...story, look: undefined }, 3.5);
      const cut = grab({ ...story, scenes: story.scenes.map(({ transition: _t, ...s }) => s) }, 2.1);
      return { same: first.map((f, i) => f === again[i]), lookChanges: neutral !== first[4], transitionChanges: cut !== first[2], distinct: new Set(first).size };
    }, module);
    assert.deepEqual(result.same, result.same.map(() => true), "same instant → same pixels");
    assert.ok(result.lookChanges, "the look changes the picture");
    assert.ok(result.transitionChanges, "a transition differs from a straight cut");
    assert.equal(result.distinct, 12, "the film moves");
  } finally { await browser.close(); }
});
