import assert from "node:assert/strict";
import { test } from "node:test";
import { studioTechniques } from "../../server/src/studiotechniques.ts";
import { studioCanvasSource } from "../../server/src/studiocanvassource.ts";
import { techniqueLabels } from "../src/lib/studioTechniques.ts";
import { validStory } from "../src/lib/studioStory.ts";

test("editor and offline player accept all saved shot techniques and legacy stories", async () => {
  const js = studioCanvasSource();
  const native = await import("data:text/javascript;base64," + Buffer.from(js).toString("base64"));
  const shot = { text: "Été", seconds: 3, style: "editorial", media: "" };
  const project = { title: "Essai", aspect: "square", audio: "", offset: 0, muted: false, scenes: [shot] };
  assert.deepEqual(Object.keys(techniqueLabels).sort(), [...studioTechniques].sort());
  assert.equal(typeof native.drawFrame, "function");
  for (const validate of [validStory, native.validStory]) {
    assert.ok(validate(project));
    for (const technique of studioTechniques) assert.ok(validate({ ...project, scenes: [{ ...shot, technique }] }));
    assert.equal(validate({ ...project, scenes: [{ ...shot, technique: "unknown" }] }), false);
  }
});

test("Amethyst covers each phrase in order, even after seeking to the last frame", async () => {
  const { posterWords } = await import("../src/lib/studioAmethyst.ts");
  const { demoVideoTechnique } = await import("../../server/src/studiotechniques.ts");
  assert.equal(demoVideoTechnique("Un clip Améthyste"), "amethyst");
  assert.equal(demoVideoTechnique("A short in Amethyst"), "amethyst");
  assert.equal(demoVideoTechnique("Une affiche"), undefined);
  const text = "Une idée brillante qui prend vie dans un studio ouvert à tous";
  const first = posterWords(text, 0), last = posterWords(text, 1);
  assert.equal(first.display, "brillante");
  assert.equal([first, last].flatMap(p => [p.before, p.display, p.after]).filter(Boolean).join(" "), text);
  assert.equal(posterWords("", .9).display, "");
  assert.equal(posterWords("ÉVÉNEMENT", 1).display, "ÉVÉNEMENT");
});
