// « Catalogue de bots et compétences » (lib/catalogue.ts, components/Catalogue.tsx): the search ignores accents and
// case and needs every word; the category filter and the list of categories shown; and the catalogue's texts, in every
// language, never speak of a price, a plan or a subscription (everything is included).
//
//   npm test -w web
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { filterItems, matchesQuery, presentCategories } from "../src/lib/catalogue.ts";

const bots = [
  { id: "a", category: "commerce", title: "Suivi des ventes", role: "Tient la carte « Ventes du jour »" },
  { id: "b", category: "finance", title: "Relances de factures", role: "Relance les clients en retard" },
  { id: "c", category: null, title: "Sans catégorie", role: "Divers" },
];
const texts = (b) => [b.title, b.role];

test("matchesQuery: accents and case ignored, every word needed, empty query matches", () => {
  assert.ok(matchesQuery("VENTES jour", ["Suivi des ventes", "Ventes du jour"]));
  assert.ok(matchesQuery("équipe", ["Une EQUIPE"]));
  assert.ok(matchesQuery("  ", ["anything"]));
  assert.equal(matchesQuery("ventes facture", ["Suivi des ventes"]), false);
});

test("filterItems and presentCategories", () => {
  assert.deepEqual(filterItems(bots, "all", "", texts).map((b) => b.id), ["a", "b", "c"]);
  assert.deepEqual(filterItems(bots, "finance", "", texts).map((b) => b.id), ["b"]);
  assert.deepEqual(filterItems(bots, "all", "relance", texts).map((b) => b.id), ["b"]);
  assert.deepEqual(filterItems(bots, "commerce", "relance", texts), []);
  assert.deepEqual(presentCategories(["commerce", "marketing", "finance"], bots), ["commerce", "finance"]);
});

test("the catalogue's texts never mention a price, a plan or a subscription", () => {
  for (const l of ["fr", "en", "es", "de", "it", "pt", "zh", "ja", "ar", "hi"]) {
    const src = readFileSync(new URL(`../src/i18n/${l}.ts`, import.meta.url), "utf8");
    const lines = src.split("\n").filter((x) => /^\s*"(cat\.|skl\.needs|skl\.openCatalogue)/.test(x));
    assert.ok(lines.length >= 25, `${l}: catalogue texts present`);
    for (const x of lines) assert.doesNotMatch(x, /abonnement|subscription|suscripci|Abo|abbonament|assinatura|订阅|premium|prix|price|precio|Preis|prezzo|preço|价格|€|\$/i, `${l}: ${x}`);
  }
});
