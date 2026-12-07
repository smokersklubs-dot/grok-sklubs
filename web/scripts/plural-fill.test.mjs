// Plural slots in texts (src/i18n/lookup.ts `fill`): "{n} {n|appareil|appareils}" agrees with the count, by language.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const { fill } = await import("../src/i18n/lookup.ts");

test("French: 0 and 1 are singular, 2 and more plural", () => {
  const s = "{n} {n|autre appareil déconnecté|autres appareils déconnectés}.";
  assert.equal(fill(s, { n: 0 }, "fr"), "0 autre appareil déconnecté.");
  assert.equal(fill(s, { n: 1 }, "fr"), "1 autre appareil déconnecté.");
  assert.equal(fill(s, { n: 2 }, "fr"), "2 autres appareils déconnectés.");
});

test("English: only 1 is singular; Chinese is always 'other'", () => {
  const s = "Signed out of {n} other {n|device|devices}.";
  assert.equal(fill(s, { n: 1 }, "en"), "Signed out of 1 other device.");
  assert.equal(fill(s, { n: 0 }, "en"), "Signed out of 0 other devices.");
  assert.equal(fill("{n|A|B}", { n: 1 }, "zh"), "B");
});

test("several counts in one text, each slot follows its own count", () => {
  const s = "{created} {created|créé|créés}, {skipped} {skipped|écarté|écartés}";
  assert.equal(fill(s, { created: 3, skipped: 1 }, "fr"), "3 créés, 1 écarté");
});

test("a count given as formatted text still agrees; a missing count leaves the slot", () => {
  assert.equal(fill("{n} {n|file|files}", { n: "1 234" }, "en"), "1 234 files");
  assert.equal(fill("{n} {n|file|files}", { n: "1" }, "en"), "1 file");
  assert.equal(fill("{n} {n|fichier|fichiers}", { n: "1,5" }, "fr"), "1,5 fichier");
  assert.equal(fill("{n|a|b} {m}", { m: 2 }, "en"), "{n|a|b} 2");
  assert.equal(fill("{n} {n|a|b}", undefined, "en"), "{n} {n|a|b}");
});

test("no French text keeps a « (s) » plural (the studio's « Durée (s) » means seconds)", () => {
  const fr = readFileSync(new URL("../src/i18n/fr.ts", import.meta.url), "utf8");
  const left = fr.split("\n").filter((l) => /[\p{L}]\((s|es|e)\)/u.test(l));
  assert.deepEqual(left, []);
});
