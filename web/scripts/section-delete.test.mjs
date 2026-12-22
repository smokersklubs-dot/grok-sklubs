// Deleting a project says what goes with it: its brand kit, its validated facts, its design journal, its instructions —
// only what it really holds, in every language of the app.
//
//   npm test -w web
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { sectionDeleteQuestion } from "../src/lib/sectiondelete.ts";

const LANGS = readdirSync(new URL("../src/i18n/", import.meta.url)).map((f) => f.match(/^([a-z]{2})\.ts$/)?.[1]).filter(Boolean);
const dict = Object.fromEntries(await Promise.all(LANGS.map(async (l) => [l, (await import(`../src/i18n/${l}.ts`))[l]])));
const translate = (lang) => (key, vars = {}) => {
  const text = dict[lang][key];
  assert.ok(text, `${lang}: ${key}`);
  return text.replace(/\{(\w+)\}/g, (_, k) => vars[k]);
};
const none = { brand: false, facts: false, journal: false, instructions: false };

test("an empty project: the question is the one it always was", () => {
  assert.equal(sectionDeleteQuestion(translate("fr"), "fr-FR", "Atelier", none), "Supprimer la section « Atelier » ? Ses bots retournent dans la liste de l’équipe.");
});

test("what is deleted for good is named, and nothing else", () => {
  const ask = (contents) => sectionDeleteQuestion(translate("fr"), "fr-FR", "Atelier", { ...none, ...contents });
  assert.match(ask({ brand: true }), /l’équipe\. Ce contenu sera aussi supprimé pour de bon : Charte de marque\.$/);
  assert.match(ask({ brand: true, facts: true, journal: true, instructions: true }), /: Charte de marque, Faits validés, Journal de design et Consignes du projet\.$/);
  assert.doesNotMatch(ask({ instructions: true }), /Charte|Faits|Journal/);
});

test("in the ten languages", () => {
  assert.equal(LANGS.length, 10);
  for (const lang of LANGS) {
    const text = sectionDeleteQuestion(translate(lang), lang, "Atelier", { ...none, brand: true, instructions: true });
    for (const key of ["brand.title", "sections.instructions"]) assert.ok(text.includes(dict[lang][key]), `${lang}: ${text}`);
    assert.doesNotMatch(text, /[{}]/, lang);
    if (lang !== "en") assert.notEqual(dict[lang]["sections.deleteHolds"], dict.en["sections.deleteHolds"], lang);
  }
});

test("the side bar asks the server what the project holds before it asks the person", () => {
  const src = readFileSync(new URL("../src/components/Sidebar.tsx", import.meta.url), "utf8");
  const remove = src.slice(src.indexOf("const remove = async"), src.indexOf("const saveInstructions"));
  const order = ["/contents`", "sectionDeleteQuestion(", 'api("DELETE"'].map((s) => remove.indexOf(s));
  assert.ok(order.every((n) => n > 0) && order[0] < order[1] && order[1] < order[2], String(order));
});
