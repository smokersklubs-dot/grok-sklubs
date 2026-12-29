// Erreurs en français (28/12/2026): what an error says on screen. A readable server sentence
// (already in the screen's language, X-Sklubot-Locale) is shown as it is; raw plumbing —
// browser DOMExceptions, HTTP status lines, one-word codes, generic server failures — becomes
// a clear sentence in the screen's language with what to do next (src/lib/errtext.ts).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const { errorText } = await import("../src/lib/errtext.ts");
const root = join(dirname(fileURLToPath(import.meta.url)), "..");

const FR = {
  "api.unreachable": "Impossible de joindre le serveur. Vérifie ta connexion et réessaie.",
  "api.generic": "Un problème est survenu. Réessaie.",
  "api.errSession": "Ta session est terminée. Reconnecte-toi pour continuer.",
  "api.errForbidden": "Tu n’as pas accès à ça.",
  "api.errNotFound": "Ça n’existe plus, ou ça a été déplacé. Recharge la page et réessaie.",
  "api.errConflict": "Ça a changé entre-temps. Recharge, vérifie, puis réessaie.",
  "api.errTooLarge": "C’est trop volumineux à envoyer. Réduis la taille, puis réessaie.",
  "api.errTooMany": "Trop d’essais d’affilée. Attends une minute, puis réessaie.",
  "api.errServer": "Un problème est survenu sur le serveur — ce n’est pas toi.",
};
const t = (key) => FR[key] ?? key;
const apiError = (message, status, code) => Object.assign(new Error(message), { status, code });

test("a readable server sentence is shown as it is (already in the screen's language)", () => {
  assert.equal(errorText(apiError("E-mail ou mot de passe incorrect.", 401), t), "E-mail ou mot de passe incorrect.");
  assert.equal(errorText(apiError("Saisis une adresse e-mail valide.", 400), t), "Saisis une adresse e-mail valide.");
  assert.equal(errorText(new Error("Choisis d’abord un bot."), t), "Choisis d’abord un bot.");
});

test("raw plumbing never reaches the screen", () => {
  assert.equal(errorText(new TypeError("Failed to fetch"), t), FR["api.generic"]);
  assert.equal(errorText(apiError("HTTP 500", 500), t), FR["api.errServer"]);
  assert.equal(errorText(apiError("Something went wrong on the server.", 500, "server_error"), t), FR["api.errServer"]);
  assert.equal(errorText(apiError("invalid", 400), t), FR["api.generic"]);
  assert.equal(errorText(apiError("unavailable", 503), t), FR["api.errServer"]);
  assert.equal(errorText(apiError("Paddle", 502), t), FR["api.errServer"]);
  assert.equal(errorText(apiError("design.err.confirm", 402), t), FR["api.generic"]);
  assert.equal(errorText(apiError("", 0), t), FR["api.unreachable"]);
  assert.equal(errorText(undefined, t), FR["api.generic"]);
  assert.equal(errorText("boom", t), FR["api.generic"]);
});

test("statuses say what happened and what to do next", () => {
  assert.equal(errorText(apiError("Unauthorized", 401), t), FR["api.errSession"]);
  assert.equal(errorText(apiError("Forbidden", 403), t), FR["api.errForbidden"]);
  assert.equal(errorText(apiError("Not found", 404), t), FR["api.errNotFound"]);
  assert.equal(errorText(apiError("", 409), t), FR["api.errConflict"]);
  assert.equal(errorText(apiError("Payload too large.", 413), t), FR["api.errTooLarge"]);
  assert.equal(errorText(apiError("Too many requests", 429), t), FR["api.errTooMany"]);
});

test("the screen's language rides along on every request, and the first paint speaks it", () => {
  const api = readFileSync(join(root, "src/api.ts"), "utf8");
  assert.match(api, /"X-Sklubot-Locale": getLocale\(\)/);
  const index = readFileSync(join(root, "index.html"), "utf8");
  assert.match(index, /navigator\.languages/);
  assert.match(index, /document\.documentElement\.dir = lang === "ar" \? "rtl" : "ltr"/);
  // The new sentences exist in French and English (the other languages fall back to English).
  for (const lang of ["fr", "en"]) {
    const dict = readFileSync(join(root, `src/i18n/${lang}.ts`), "utf8");
    for (const key of Object.keys(FR)) assert.ok(dict.includes(`"${key}":`), `${lang} misses ${key}`);
    assert.ok(dict.includes('"common.retry":'), `${lang} misses common.retry`);
  }
});
