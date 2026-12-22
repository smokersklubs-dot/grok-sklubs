import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

// « Prudent » says what it really does on this server: on a bot's own Linux computer commands do not ask one by one;
// without one, each command does. And the choice of a subscription says what the bot reads can influence there.
const read = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");
const LANGS = ["ar", "de", "en", "es", "fr", "hi", "it", "ja", "pt", "zh"];
const value = (lang, key) => new RegExp(`^  "${key.replaceAll(".", "\\.")}": "(.*)",$`, "m").exec(read(`i18n/${lang}.ts`))?.[1];

test("the text under « Prudent » follows the computers this server gives its bots", async () => {
  const { autonomyTextKey } = await import("../src/lib/autonomyText.ts");
  assert.equal(autonomyTextKey("careful", "linux"), "autonomy.careful.textLinux");
  assert.equal(autonomyTextKey("careful", undefined), "autonomy.careful.textLinux", "not known yet: the text that promises less");
  assert.equal(autonomyTextKey("careful", "none"), "autonomy.careful.text");
  assert.equal(autonomyTextKey("careful", "browser"), "autonomy.careful.text");
  for (const level of ["balanced", "trusted", "auto"]) for (const kind of ["linux", "browser", "none", undefined]) assert.equal(autonomyTextKey(level, kind), `autonomy.${level}.text`);
});

test("no screen shows an autonomy level's text without asking which computers there are", () => {
  for (const file of ["Modals", "BotSettings", "AgentProfileSections"]) {
    const source = read(`components/${file}.tsx`);
    assert.doesNotMatch(source, /autonomy\.\$\{[^}]+\}\.text/, file);
    assert.match(source, /useAutonomyText\(\)/, file);
  }
});

test("« De confiance » and « Équilibré » promise no agreement the server does not ask for", () => {
  // server/test/floor-autonomy.test.ts: a trusted bot sends and publishes by itself; no level asks for a command on the bot's own computer.
  const fr = value("fr", "autonomy.trusted.text"), en = value("en", "autonomy.trusted.text");
  assert.match(fr, /envoyer un message ou publier une page sans demander/); assert.match(en, /send a message or publish a page without asking/);
  for (const text of [fr, en]) assert.doesNotMatch(text, /défaire|undone/);
  assert.match(value("fr", "autonomy.balanced.text"), /Dans son propre ordinateur, il travaille sans demander\.$/);
  for (const level of ["balanced", "trusted"]) assert.equal(new Set(LANGS.map((l) => value(l, `autonomy.${level}.text`))).size, LANGS.length, level);
});

test("both texts, and the warning under a subscription, exist in every language", () => {
  assert.match(read("components/Brain.tsx"), /brain\.subscriptionNote[^\n]*\n[^\n]*brain\.subscriptionCare/);
  for (const lang of LANGS) {
    const linux = value(lang, "autonomy.careful.textLinux"), care = value(lang, "brain.subscriptionCare");
    assert.ok(linux && linux !== value(lang, "autonomy.careful.text"), lang);
    assert.ok(care?.includes("{name}"), lang);
    if (lang !== "en") { assert.notEqual(linux, value("en", "autonomy.careful.textLinux"), lang); assert.notEqual(care, value("en", "brain.subscriptionCare"), lang); }
  }
});
