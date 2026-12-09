import assert from "node:assert/strict";
import { test } from "node:test";
import { studioEffectIds, effectControls, newEffect, validEffects, cleanEffects } from "../src/studioeffects.js";
import { findProductionSkill, productionGuidance } from "../src/videoproduction.js";
import { readFileSync } from "node:fs";

const ids = ["embers", "rain", "confetti"] as const;
test("CS01: each native particle effect is a valid saved Studio effect", () => {
  for (const id of ids) {
    assert.ok(studioEffectIds.includes(id));
    const effect = newEffect(id, 17);
    assert.ok(validEffects([effect]));
    assert.deepEqual(cleanEffects([effect]), [effect]);
    assert.ok(effectControls[id].includes("color"));
    assert.ok(effectControls[id].includes("speed"));
    assert.ok(!validEffects([{ ...effect, amount: 1.01 }]));
    assert.ok(!validEffects([{ ...effect, speed: 4 }]));
    assert.ok(!validEffects([{ ...effect, color: "red" }]));
  }
  assert.ok(effectControls.confetti.includes("color2"));
});

test("CS01: creative skills are discoverable from the existing production tool", () => {
  for (const id of ["production-creative-verifiable", "montage-video-mesure", "effets-visuels-proceduraux"]) assert.equal(findProductionSkill(id), id);
  for (const locale of ["fr", "en"] as const) {
    assert.match(productionGuidance("direction", locale)!, /production-creative-verifiable/);
    assert.match(productionGuidance("montage", locale)!, /montage-video-mesure/);
    assert.match(productionGuidance("montage", locale)!, /effets-visuels-proceduraux/);
    assert.match(productionGuidance("validation", locale)!, /production-creative-verifiable/);
  }
  assert.equal(findProductionSkill("unknown"), undefined);
});

test("CS01: new source entries are pinned, distinct, and do not masquerade as native runtimes", () => {
  const text = readFileSync(new URL("../src/videoworkflows.ts", import.meta.url), "utf8");
  const expected = ["openmotion-source", "pixelfx-source", "motion-canvas-source", "video-use-source", "ffmpeg-skill-source", "rembg-reference", "superpowers-reference"];
  for (const id of expected) {
    const matches = text.split("\n").filter(line => line.includes('"id":"' + id + '"'));
    assert.equal(matches.length, 1, id);
    const entry = JSON.parse(matches[0].trim().replace(/,$/, ""));
    assert.match(entry.rev, /^[0-9a-f]{40}$/);
    assert.equal(entry.mode, id.endsWith("-reference") ? "reference" : "source");
    assert.equal(entry.entry, "README.md");
  }
});
