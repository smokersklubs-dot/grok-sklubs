import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { COMPANION_SHAPES, COMPANION_COLORS, COMPANION_IDS, COMPANION_COLOR_FAMILIES, companionColorsOf, companionOf, splitCompanion } from "../../server/src/companions.ts";

import { ANIMATED_COMPANIONS, COMPANION_MOODS, KEY_MOODS, companionLoop, companionMood } from "../../server/src/clientshared/companionAnimation.ts";
import { COMPANION_ARCHIVE_KEYS } from "../../server/src/companionArchives.ts";

const base = new URL("../public/companions/", import.meta.url);

test("companion catalogue: exact identity, palette coverage and explicit fallback audit", (t) => {
  const ids = new Set(COMPANION_IDS);
  assert.equal(ids.size, COMPANION_IDS.length, "duplicate catalogue IDs");
  assert.deepEqual(Object.values(COMPANION_COLOR_FAMILIES).flat(), [...COMPANION_COLORS]);
  const missing = [];
  for (const shape of COMPANION_SHAPES) {
    const available = companionColorsOf(shape);
    for (const color of COMPANION_COLORS) {
      const id = `${shape}-${color}`;
      assert.equal(ids.has(id), available.includes(color), id);
      if (ids.has(id)) {
        assert.deepEqual(splitCompanion(id), { shape, color });
        assert.equal(companionOf(shape, color), id, "available colour must never be substituted");
      } else {
        const replacement = companionOf(shape, color);
        assert.ok(ids.has(replacement), "legacy fallback must reference existing art");
        missing.push(`${id} -> ${replacement}`);
      }
    }
    t.diagnostic(`${shape}: ${available.length}/${COMPANION_COLORS.length}; missing: ${COMPANION_COLORS.filter(c => !available.includes(c)).join(", ") || "none"}`);
  }
  t.diagnostic(`Declared ${ids.size}/${COMPANION_SHAPES.length * COMPANION_COLORS.length}; absent combinations and current automatic substitutes: ${missing.length}`);
  t.diagnostic(missing.join("\n"));
  // Report the full matrix without inventing art or changing the approved catalogue.
});

test("every declared companion has its own correctly named local WebP at both sizes", (t) => {
  const expected = COMPANION_IDS.map(id => id + ".webp").sort();
  for (const px of [96, 256]) {
    const dir = new URL(px + "/", base);
    const actual = readdirSync(dir).filter(name => name.endsWith(".webp")).sort();
    assert.deepEqual(actual, expected, `static catalogue at ${px}px`);
    const hashes = new Map();
    for (const name of actual) {
      const b = readFileSync(new URL(name, dir));
      assert.ok(b.length >= 12, name);
      assert.equal(b.toString("ascii", 0, 4), "RIFF", name);
      assert.equal(b.toString("ascii", 8, 12), "WEBP", name);
      const digest = createHash("sha256").update(b).digest("hex");
      const prior = hashes.get(digest);
      if (prior) t.diagnostic(`Identical bytes at ${px}px: ${prior} and ${name}; inspect artwork before claiming distinct colours`);
      else hashes.set(digest, name);
    }
    t.diagnostic(`${px}px: ${actual.length} files; ${hashes.size} unique byte hashes`);
  }
});

test("animated assets: actual identity coverage across both resolutions", (t) => {
  const files = px => readdirSync(new URL("anim/" + px + "/", base)).filter(x => x.endsWith(".webp")).sort();
  const a = files(96);
  assert.deepEqual(a, files(256));
  const moods = new Map();
  for (const name of a) {
    const id = COMPANION_IDS.find(id => name.startsWith(id + "-"));
    assert.ok(id, `animation without declared companion: ${name}`);
    const mood = name.slice(id.length + 1, -5);
    assert.ok(mood, name);
    const set = moods.get(id) ?? new Set();
    assert.ok(!set.has(mood), name);
    set.add(mood);
    moods.set(id, set);
  }
  const keyMoods = ["idle","wave","joy","think","sleep","talk","look_left","look_right","surprised","love","laugh","wink","giggle","dizzy","peace","ninja_poof"];
  const complete = COMPANION_IDS.filter(id => keyMoods.every(mood => moods.get(id)?.has(mood)));
  t.diagnostic(`${moods.size}/${COMPANION_IDS.length} variants have loops; ${complete.length} have all 16 key moods; ${a.length} distinct loops`);
  for (const [id, set] of moods) t.diagnostic(`${id}: ${set.size} moods; missing key moods: ${keyMoods.filter(m => !set.has(m)).join(", ") || "none"}`);
  t.diagnostic("Without any enriched loops: " + COMPANION_IDS.filter(id => !moods.has(id)).join(", "));
});

test("shared Web and Android manifest: bundled loops exact, every other loop covered by the R2 vault", () => {
  // Bundled in web/public: coeur-menthe's full set + the 16 key loops of the three other pilots.
  const bundled = { "coeur-menthe": COMPANION_MOODS, "boule-violet": KEY_MOODS, "flamme-orange": KEY_MOODS, "etoile-jaune": KEY_MOODS };
  const expectedBundled = Object.entries(bundled).flatMap(([id, moods]) => moods.map(mood => id + "-" + mood + ".webp")).sort();
  const expectedRelease = Object.entries(ANIMATED_COMPANIONS).flatMap(([id,moods]) => moods.map(mood => id + "-" + mood + ".webp")).sort();
  // Only two exact layouts are accepted: the existing R2-backed development bundle
  // or the complete offline restoration. Partial release assembly is not accepted.
  const layout = readdirSync(new URL("anim/96/", base)).filter(x => x.endsWith(".webp")).length === expectedRelease.length ? expectedRelease : expectedBundled;
  for (const px of [96, 256]) {
    const actual = readdirSync(new URL("anim/" + px + "/", base)).filter(x => x.endsWith(".webp")).sort();
    assert.deepEqual(actual, layout);
  }
  // Declared: every companion plays the key loops (coeur-menthe its full set); each declared
  // loop is either bundled or carried by that companion's R2 archive (companions-r2.ts).
  assert.deepEqual(Object.keys(ANIMATED_COMPANIONS).sort(), [...COMPANION_IDS].sort(), "manifest mirrors the catalogue exactly");
  for (const id of COMPANION_IDS) {
    const moods = ANIMATED_COMPANIONS[id];
    assert.ok(moods, id);
    for (const mood of KEY_MOODS) assert.ok(moods.includes(mood), id + ":" + mood);
    for (const mood of moods) assert.equal(companionLoop(id, mood), mood);
    assert.ok(bundled[id] || COMPANION_ARCHIVE_KEYS[id], id + ": bundled or in the R2 vault");
  }
  assert.deepEqual(ANIMATED_COMPANIONS["coeur-menthe"], COMPANION_MOODS);
  assert.equal(companionLoop("coeur-rose", "idle"), "idle");
  assert.equal(companionLoop("boule-violet", "look_up"), null);
  assert.equal(companionLoop("etoile-jaune", companionMood("speaking")), "talk");
  assert.equal(companionMood("working"), "think");
  assert.equal(companionMood("sleeping"), "sleep");
});
