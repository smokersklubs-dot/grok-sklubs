import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { OPTION_ROWS } from "../../server/src/clientshared/optionscatalog.ts";
import { en } from "../src/i18n/en.ts";
import { fr } from "../src/i18n/fr.ts";
import { es } from "../src/i18n/es.ts";
import { de } from "../src/i18n/de.ts";
import { it } from "../src/i18n/it.ts";
import { pt } from "../src/i18n/pt.ts";
import { zh } from "../src/i18n/zh.ts";
import { ja } from "../src/i18n/ja.ts";
import { ar } from "../src/i18n/ar.ts";
import { hi } from "../src/i18n/hi.ts";

const good = (value) => typeof value === "string" && value.trim().length > 0 && !/^(?:opt[.:])?[A-Z]+[0-9]+$/.test(value.trim());
test("every catalogue option has a human-readable label in French and English", () => {
  for (const [locale, dict] of Object.entries({ en, fr })) {
    const missing = OPTION_ROWS.filter(({ id }) => !good(dict["opt." + id])).map(({id}) => id);
    assert.deepEqual(missing, [], locale + ": untranslated catalogue keys");
  }
});
test("image and connector operations seen on the first page are explicitly translated in all ten languages", () => {
  for (const [locale, dict] of Object.entries({ en, fr, es, de, it, pt, zh, ja, ar, hi })) {
    for (const id of ["MED01", "MED03", "CON02", "CON03", "CON04"]) assert.ok(good(dict["opt." + id]), locale + ": " + id);
  }
});
test("the option row renders a usable state and action, without the internal catalogue reference", () => {
  const view = readFileSync(new URL("../src/components/AppsView.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(view, /<span className="muted">\{c\.id\.slice\(4\)\}<\/span>/);
  assert.match(view, /<CapabilityStateChip state=\{c\.state\}/);
  assert.match(view, /runCapabilityAction\(c\.action!/);
});
