// Phase 2 of the studio (docs/STUDIO-VIDEO.md): in a real Chromium, with the module the Linux export uses, motion
// layers, preset groups, effects and stylised transitions draw the same pixels for the same instant whatever was drawn
// before, effects follow their seed, and a project without the new fields draws exactly as before.
import assert from "node:assert/strict";
import { test } from "node:test";
import { validStory } from "../src/lib/studioStory.ts";
import { valueAt } from "../src/lib/studioLayers.ts";
import { studioCanvasSource } from "../../server/src/studiocanvassource.ts";
import { motionPresets, buildPreset } from "../../server/src/studiomotionpresets.ts";
import { studioEffectIds, stylizedTransitions, newEffect } from "../../server/src/studioeffects.ts";
import { mustRun } from "./require-env.mjs";

let chromium = null;
try { ({ chromium } = await import("playwright")); } catch { /* not installed */ }

const safe = { top: 0.09, bottom: 0.2, left: 0.05, right: 0.15 };
const shot = (o) => ({ text: "", seconds: 2, style: "capture", media: "uploads/a.png", ...o });

test("keyframes: easing, holding before and after, colours, and brand tokens", () => {
  const layer = { id: "t", kind: "text", start: 0, length: 4, color: "@2",
    keys: [{ p: "x", t: 1, v: 0.2 }, { p: "x", t: 3, v: 0.8 }, { p: "color", t: 0, v: "#000000" }, { p: "color", t: 2, v: "#ffffff" }] };
  const brand = { colors: ["#112233", "#445566", "#778899"] };
  assert.equal(valueAt(layer, "x", 0, brand, 0.5), 0.2, "holds the first key before it");
  assert.equal(valueAt(layer, "x", 4, brand, 0.5), 0.8, "holds the last key after it");
  assert.ok(Math.abs(valueAt(layer, "x", 2, brand, 0.5) - 0.5) < 1e-9, "linear by default");
  assert.equal(valueAt(layer, "color", 2, brand, "#000"), "#ffffff");
  assert.match(String(valueAt(layer, "color", 1, brand, "#000")), /^rgb\(([1-9]\d{0,2}),\1,\1\)$/, "colours mix between keys");
  assert.equal(valueAt({ ...layer, keys: [] }, "color", 1, brand, "#000"), "#445566", "@2 is the second brand colour");
  assert.equal(valueAt(layer, "opacity", 1, brand, 1), 1, "a property without keys keeps its value");
});

test("every preset and effect is accepted by the editor's checker", () => {
  const film = { title: "T", aspect: "vertical", audio: "", offset: 0, muted: false, scenes: [shot({ seconds: 30, media: "" })] };
  for (const p of motionPresets) {
    const built = buildPreset({ id: p.id, start: 0.5 }, "g", safe);
    assert.ok(validStory({ ...film, layers: built.layers }), p.id);
  }
  assert.ok(validStory({ ...film, effects: studioEffectIds.slice(0, 6).map((id, i) => newEffect(id, i + 1)) }));
  assert.ok(!validStory({ ...film, effects: [{ id: "smoke", amount: 1, seed: 1 }] }));
  assert.ok(validStory({ ...film, scenes: [shot({}), ...stylizedTransitions.map(transition => shot({ transition }))] }));
});

test("in Chromium, layers, presets, effects and stylised transitions draw the same frame for the same instant", { skip: mustRun("SKLUBOT_REQUIRE_BROWSER", !chromium && "Playwright is not installed") }, async () => {
  const presets = motionPresets.filter((_, i) => i % 4 === 0)
    .flatMap((p, i) => buildPreset({ id: p.id, start: Math.max(0, Math.min(i * 0.6, 6 - p.length - 0.01)) }, "p" + i, safe).layers);
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.setContent("<!doctype html><body></body>");
    const module = "data:text/javascript;base64," + Buffer.from(studioCanvasSource()).toString("base64");
    const result = await page.evaluate(async ({ src, presets, effectIds, stylized }) => {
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
      const fx = (id, seed) => ({ id, amount: 0.8, seed });
      const legacy = { title: "Essai", aspect: "vertical", audio: "", offset: 0, muted: false,
        scenes: [shot({ text: "Bonjour" }), shot({ media: "uploads/b.png", transition: "slide-up" }), shot({ transition: "fade-white" })] };
      const story = {
        ...legacy, brand: { colors: ["#e8473c", "#ffd23f", "#ffffff"] },
        effects: [fx("grain", 3), fx("vignette", 1)],
        clips: [{ id: "z", name: "Calque", kind: "visual", path: "uploads/b.png", start: 0.5, inPoint: 0, outPoint: 3, effects: [fx("duotone", 2)] }],
        layers: [
          { id: "bg", kind: "background", start: 0, length: 1, bg: "clouds", opacity: 0.5 },
          { id: "t", kind: "text", start: 0.2, length: 3, text: "Titre animé", color: "@2", reveal: "letters", effects: [fx("shadow", 4)],
            keys: [{ p: "y", t: 0, v: 0.6 }, { p: "y", t: 0.8, v: 0.4, e: "spring" }] },
          { id: "s", kind: "shape", shape: "star", start: 1, length: 2, fill: "@1", blend: "screen", keys: [{ p: "rotation", t: 0, v: 0 }, { p: "rotation", t: 2, v: 180, e: "back" }] },
          { id: "adj", kind: "adjust", start: 4, length: 1.5, effects: [fx("mono", 1)] },
          ...presets,
        ],
      };
      const canvas = document.createElement("canvas"); canvas.width = 144; canvas.height = 256;
      const grab = (s, t) => { timeline.drawFrame(canvas, s, assets, t); return canvas.getContext("2d").getImageData(0, 0, 144, 256).data.join(","); };
      const times = [0.1, 0.5, 0.9, 1.3, 2.1, 2.4, 3.3, 4.2, 4.6, 5.5];
      const first = times.map(t => grab(story, t));
      const again = [...times].reverse().map(t => grab(story, t)).reverse();
      // Every effect alone, twice with the same seed and once with another seed.
      const effects = effectIds.map(id => {
        const a = grab({ ...legacy, effects: [fx(id, 5)] }, 0.7), b = grab({ ...legacy, effects: [fx(id, 5)] }, 0.7), c = grab({ ...legacy, effects: [fx(id, 6)] }, 0.7);
        return { id, same: a === b, shows: a !== grab(legacy, 0.7), seeded: a !== c };
      });
      // Every stylised transition, in the middle of its run, drawn twice in a different order.
      const transitions = stylized.map(transition => {
        const s = { ...legacy, scenes: [shot({}), shot({ media: "uploads/b.png", transition })] };
        const mid = grab(s, 2.1), other = grab(s, 2.25);
        return { transition, same: mid === grab(s, 2.1), moves: mid !== other, shows: mid !== grab({ ...s, scenes: [shot({}), shot({ media: "uploads/b.png" })] }, 2.1) };
      });
      const plain = times.map(t => grab(legacy, t));
      const empty = times.map(t => grab({ ...legacy, layers: [], effects: [] }, t));
      return { same: first.map((f, i) => f === again[i]), distinct: new Set(first).size, effects, transitions, emptySame: plain.every((p, i) => p === empty[i]) };
    }, { src: module, presets, effectIds: studioEffectIds.filter(id => id !== "shadow"), stylized: stylizedTransitions });
    assert.deepEqual(result.same, result.same.map(() => true), "same instant → same pixels");
    assert.equal(result.distinct, 10, "the film moves");
    for (const e of result.effects) {
      assert.ok(e.same, e.id + ": same seed → same pixels");
      assert.ok(e.shows, e.id + ": the effect changes the picture");
    }
    assert.ok(result.effects.filter(e => e.seeded).length >= 4, "the noisy effects follow their seed");
    for (const t of result.transitions) {
      assert.ok(t.same && t.moves && t.shows, JSON.stringify(t));
    }
    assert.ok(result.emptySame, "a project without the new fields draws exactly as before");
  } finally { await browser.close(); }
});
