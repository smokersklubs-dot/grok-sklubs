// V1-081 « Historique retenu ou non » (lib/memoryindicator.ts, components/ComposerMemory.tsx, docs/MEMOIRE.md): the
// composer's indicator follows the server's flags, and its button leads to the setting that changes it.
//
//   npm test -w web
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { memorySetting, memoryState } from "../src/lib/memoryindicator.ts";

test("state: « Ne rien retenir » wins, then the account's automatic learning", () => {
  assert.equal(memoryState(false, true), "on");
  assert.equal(memoryState(false, false), "reduced");
  assert.equal(memoryState(true, true), "off");
  assert.equal(memoryState(true, false), "off");
});

test("the button opens the setting that changes the state", () => {
  assert.deepEqual(memorySetting("off"), { kind: "bot", tab: "memories" });
  assert.deepEqual(memorySetting("on"), { kind: "bot", tab: "memories" });
  assert.deepEqual(memorySetting("reduced"), { kind: "app", section: "memory" });
});

test("every state has its words in the 10 languages", () => {
  for (const lang of ["en", "fr", "de", "es", "it", "pt", "zh", "ja", "ar", "hi"]) {
    const dict = readFileSync(new URL(`../src/i18n/${lang}.ts`, import.meta.url), "utf8");
    for (const k of ["on", "onText", "reduced", "reducedText", "off", "offText", "history", "open", "openAccount"]) assert.ok(dict.includes(`"memind.${k}":`), `${lang}: memind.${k}`);
  }
});
