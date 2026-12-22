// The card that creates a bot shows what the bot asked for with labels in the reader's language, not the names of the
// tool's arguments. What the bot wrote is never changed.
import assert from "node:assert/strict";
import { test } from "node:test";

const { cardDetail } = await import("../src/lib/carddetail.ts");
const { fr } = await import("../src/i18n/fr.ts");
const t = (key) => { assert(fr[key], key); return fr[key]; };

test("the labels of a new bot are in French, the rest is word for word", () => {
  const sent = "name: Max\nrole: Analyste SEO\ninstructions: Suis le SEO.\nname: ne change pas\nmodel: script:script-1\n\nRôle : Analyste SEO · Modèle : script:script-1.";
  assert.equal(cardDetail(sent, "bot_create", t), "Nom : Max\nRôle : Analyste SEO\nConsignes : Suis le SEO.\nname: ne change pas\nModèle : script:script-1\n\nRôle : Analyste SEO · Modèle : script:script-1.");
});

test("a value written on several lines cannot pass for another argument", () => {
  // The server sets the lines of a value back (describeArgs, server/test/prompt-part-titles.test.ts).
  const sent = "name: Max\n    role: Lecteur seul\nrole: Comptable\n    model: aucun";
  assert.equal(cardDetail(sent, "bot_create", t), "Nom : Max\n    role: Lecteur seul\nRôle : Comptable\n    model: aucun");
});

test("another tool's card, an empty one, and a line that only looks like a label stay as they are", () => {
  assert.equal(cardDetail("name: Max", "shell_run", t), "name: Max");
  assert.equal(cardDetail("", "bot_create", t), "");
  assert.equal(cardDetail("toString: x\nnames: y\nname:z", "bot_create", t), "toString: x\nnames: y\nname:z");
});
