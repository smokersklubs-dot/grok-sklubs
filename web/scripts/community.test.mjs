// « Communauté » (src/lib/community.ts, src/components/CatalogueCommunity.tsx): pure helpers, and the texts in every language.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { canShare, communityShown } from "../src/lib/community.ts";

const items = [
  { id: "1", kind: "skill", title: "Réponse client", summary: "Répond aux clients (fictif)", author: "Alice" },
  { id: "2", kind: "app", title: "Devis", summary: "Calcule un devis (fictif)", author: "" },
];

test("filtering by kind and searching (accents and case ignored)", () => {
  assert.deepEqual(communityShown(items, "all", "").map((x) => x.id), ["1", "2"]);
  assert.deepEqual(communityShown(items, "app", "").map((x) => x.id), ["2"]);
  assert.deepEqual(communityShown(items, "all", "REPONSE").map((x) => x.id), ["1"]);
  assert.deepEqual(communityShown(items, "all", "alice").map((x) => x.id), ["1"]);
  assert.deepEqual(communityShown(items, "skill", "devis"), []);
});

test("nothing is shared without a source, a title and the consent box", () => {
  const ok = { kind: "skill", source: "skl_1", title: "Réponse", consent: true };
  assert.equal(canShare(ok), true);
  assert.equal(canShare({ ...ok, consent: false }), false);
  assert.equal(canShare({ ...ok, title: "  " }), false);
  assert.equal(canShare({ ...ok, source: "" }), false);
  assert.equal(canShare({ ...ok, kind: "" }), false);
});

test("every language has the community texts, and none speaks of a price", () => {
  const langs = ["fr", "en", "es", "de", "it", "pt", "zh", "ja", "ar", "hi"];
  const fr = readFileSync(new URL("../src/i18n/fr.ts", import.meta.url), "utf8");
  const keys = [...fr.matchAll(/^\s+"((?:comm\.[\w.]+)|cat\.tab\.community)":/gm)].map((m) => m[1]);
  assert.ok(keys.length >= 40, `${keys.length} keys`);
  for (const l of langs) {
    const src = readFileSync(new URL(`../src/i18n/${l}.ts`, import.meta.url), "utf8");
    for (const k of keys) {
      const m = new RegExp(`^\\s+"${k.replace(/\./g, "\\.")}": "(.*)",$`, "m").exec(src);
      assert.ok(m && m[1].trim(), `${l}: ${k}`);
      assert.ok(!/[€$]|\bprix\b|\bprice\b|payant/i.test(m[1]), `${l}: ${k} speaks of a price`);
    }
  }
});
