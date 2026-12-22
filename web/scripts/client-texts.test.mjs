// What a customer reads: the app says « tu » everywhere, and never speaks of a setting only the server's administrator has.
//
//   cd web && node --experimental-strip-types --no-warnings --test scripts/client-texts.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { readDict } from "../../scripts/i18n/dicts.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const fr = readDict("web/src/i18n/fr.ts", /^fr$/).map;

// « vous » there is several people (« toi et les personnes acceptées »), someone else speaking, or a design's own words to its readers.
const SEVERAL = /\btoi et (?:les|eux)\b|\b(?:toi ou eux|un agent ou toi)\b|votre travail ensemble/i;
const QUOTED = new Set(["dl.ss.s2", "lx.app.vSubject", "lx.team.m7", "cvx.tpl.announce.sub", "cvx.tpl.event.cta", "cvx.tpl.promo.cta", "cvx.tpl.thanks.sub"]);

test("in French, the app says « tu »", () => {
  const formal = [];
  for (const [key, text] of fr) {
    if (typeof text !== "string" || QUOTED.has(key) || SEVERAL.test(text)) continue;
    const said = text.replace(/rendez-vous|\b(?:chez|assez|nez|sous-nez)\b/gi, "");
    const hit = /(?<![\p{L}-])(?:vous|votre|vos|\p{L}+ez)(?![\p{L}])/iu.exec(said);
    if (hit) formal.push(`${key}: « ${text.slice(0, 90)} » (${hit[0]})`);
  }
  assert.deepEqual(formal, []);
});

test("Social Studio: « not open yet », in the ten languages, without the word of our own checks", () => {
  const langs = readdirSync(join(ROOT, "src/i18n")).map((f) => /^([a-z]{2})\.ts$/.exec(f)?.[1]).filter(Boolean);
  assert.equal(langs.length, 10);
  for (const lang of langs) {
    const text = readDict(`web/src/i18n/${lang}.ts`, new RegExp(`^${lang}$`)).map.get("social.localOnly");
    assert.ok(text, `${lang}: translated`);
    assert.doesNotMatch(text, /quali|validaci|التأهيل|क्वालिफ़|検証|验证/i, `${lang}: ${text}`);
  }
  assert.match(fr.get("social.localOnly"), /pas encore ouverte/);
});
