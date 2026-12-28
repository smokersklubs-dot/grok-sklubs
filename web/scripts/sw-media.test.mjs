// Service worker (web/public/sw.js, 28/12/2026) : le cache de l'app ne doit jamais avaler les vidéos
// promo/landing (plusieurs Mo chacune, aucun plafond) — seulement la coquille de l'application.
//   npm test -w web
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const sw = readFileSync(new URL("../public/sw.js", import.meta.url), "utf8");

test("les médias ne passent jamais par le cache du service worker", () => {
  assert.match(sw, /mp4\|webm\|mov\|mp3\|wav\|ogg/);
  assert.match(sw, /startsWith\("\/promo\/"\)/);
  assert.match(sw, /startsWith\("\/media\/"\)/);
  assert.match(sw, /startsWith\("\/landing\/video\/"\)/);
  assert.match(sw, /sklubot-shell-v6/, "le cache est versionné : l'ancien, plein de vidéos, est purgé à l'activation");
});
