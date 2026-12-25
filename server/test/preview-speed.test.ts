// The one-line preview of a message is worked out for the list of bots, on the server's only thread: a message made of
// thousands of spaces held everyone for ten seconds and more (measured on 21 December 2026).
//
//   cd server && npx tsx --test test/preview-speed.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { plainPreview } from "../src/clientshared/plaintext.js";
import { ownWordsOf } from "../src/clientshared/newworkwords.js";

const N = 120_000;
const long: Record<string, string> = {
  "des espaces": " ".repeat(N), "un mot puis des espaces": "a" + " ".repeat(N) + "b", "des lignes vides": "\n".repeat(N), "un mot puis des lignes vides": "a" + "\n".repeat(N) + "b",
  "des étoiles": "**a ".repeat(N / 4), "des crochets": "[".repeat(N), "des images": "![".repeat(N / 2), "des tirets": "- ".repeat(N / 2), "des traits": "~~a ".repeat(N / 4),
  "des parenthèses": "[a](" + "(".repeat(N), "des soulignés": "_a ".repeat(N / 3), "des accents graves": "`".repeat(N),
};

test("a preview is quick whatever the message is made of", () => {
  for (const [what, text] of Object.entries(long)) {
    const from = performance.now();
    plainPreview(ownWordsOf(text));
    const ms = performance.now() - from;
    assert.ok(ms < 500, `${what} : ${Math.round(ms)} ms`);
  }
});

test("the words are the ones of the message, wherever they start", () => {
  assert.equal(plainPreview("\n".repeat(N) + "**Météo** de demain"), "Météo de demain");
  assert.equal(plainPreview("## Titre\n- un\n- deux"), "Titre\nun\ndeux");
  assert.equal(plainPreview("Voir [Test](https://exemple.fr/a_(b)) et `code`"), "Voir Test et code");
  assert.ok(plainPreview("mot ".repeat(N)).startsWith("mot mot mot"));
  assert.ok(plainPreview("mot ".repeat(N)).length >= 1000, "a notification still shows its text");
});
