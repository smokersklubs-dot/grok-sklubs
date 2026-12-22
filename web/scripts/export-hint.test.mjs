// « Exporter mes données » leaves the library's files out (routes.ts, GET /export/data): the words beside the button say
// so in every language and name the place to get them, and account deletion, which removes them for good, repeats it.
//
//   cd web && node --experimental-strip-types --no-warnings --test scripts/export-hint.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
/** « everything your account holds », as each language said it. */
const EVERYTHING = { fr: "avec tout ", en: "everything", de: "mit allem", es: "con todo", it: "con tutto", pt: "com tudo", zh: "所有内容", ja: "すべて", hi: "हर चीज़", ar: "بكل ما" };

for (const [lang, everything] of Object.entries(EVERYTHING)) {
  test(`${lang}: the export says the files are downloaded separately, and deletion says to do it first`, async () => {
    const dict = (await import(`../src/i18n/${lang}.ts`))[lang];
    const library = dict["details.tab.library"].toLowerCase();
    const hint = dict["account.exportHint"], before = dict["account.deleteFiles"] ?? "";
    assert.ok(!hint.includes(everything), `no promise of everything: ${hint}`);
    assert.ok(hint.toLowerCase().includes(library), hint);
    assert.ok(before.toLowerCase().includes(library), `beside account deletion: ${before}`);
  });
}

test("the reminder is shown with the deletion form", () => {
  assert.match(readFileSync(join(ROOT, "src/components/DeleteAccount.tsx"), "utf8"), /t\("account\.deleteHint"\)\} \{t\("account\.deleteFiles"\)\}/);
});
