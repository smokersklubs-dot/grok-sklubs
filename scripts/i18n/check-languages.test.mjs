// The language check as a test (npm run check:i18n, part of npm test). Rules: scripts/i18n/check-languages.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkAll, checkSurface, compare, countInline, pluralSlotProblem, inlineAllowlist, inlineBranches, inlineProblems, requiredKeys, summary } from "./check-languages.mjs";
import { locales, SURFACES } from "./dicts.mjs";

const results = checkAll();

for (const s of summary(results)) {
  test(`${s.lang}: no problem in its texts`, () => {
    assert.deepEqual(s.problems, [], `${s.problems.length} problem(s), first ones:\n${s.problems.slice(0, 20).join("\n")}`);
  });
  test(`${s.lang}: coverage ${s.coverage}% is at least its floor (${s.floor}%)`, (t) => {
    t.diagnostic(results.filter((r) => r.lang === s.lang).map((r) => `${r.surface} ${r.done}/${r.total}`).join(", "));
    assert.ok(s.coverage >= s.floor, `${s.lang} covers ${s.coverage}% of the texts, under its floor of ${s.floor}% (missing texts show in English)`);
  });
}

test("French and English are complete on every surface", () => {
  for (const lang of ["fr", "en"]) for (const name of Object.keys(SURFACES)) {
    const r = checkSurface(name, lang);
    assert.equal(r.missing.length, 0, `${lang} ${name}: missing ${r.missing.slice(0, 5).join(", ")}`);
  }
});

test("every language of the list is checked, and Chinese needs only the _other forms", () => {
  assert.deepEqual(locales(), ["fr", "en", "es", "de", "it", "pt", "zh", "ja", "ar", "hi"]);
  const source = new Map([["a_one", "1 thing"], ["a_other", "{n} things"], ["b", "B"]]);
  assert.deepEqual(requiredKeys(source, "zh"), ["a_other", "b"]);
  assert.deepEqual(requiredKeys(source, "ja"), ["a_other", "b"]);
  assert.deepEqual(requiredKeys(source, "es"), ["a_one", "a_other", "b"]);
  assert.deepEqual(requiredKeys(source, "ar"), ["a_one", "a_other", "b"]);
  assert.deepEqual(requiredKeys(source, "hi"), ["a_one", "a_other", "b"]);
});

test("Japanese, Arabic and Hindi are complete (no text left to the English fallback)", () => {
  for (const lang of ["ja", "ar", "hi"]) for (const name of Object.keys(SURFACES)) {
    const r = checkSurface(name, lang);
    assert.equal(r.missing.length, 0, `${lang} ${name}: missing ${r.missing.slice(0, 5).join(", ")}`);
  }
});

test("Arabic's extra plural forms (_two, _few, _many, _zero) are checked like _other; other languages may not add them", () => {
  const source = new Map([["n_one", "{n} bot"], ["n_other", "{n} bots for {who}"]]);
  const ar = compare(source, new Map([["n_one", "{n} بوت"], ["n_other", "{n} بوت لـ {who}"], ["n_two", "بوتان لـ {who}"], ["n_few", "{n} بوتات لـ {who}"], ["n_many", "{n} بوتًا لـ {who}"]]), "ar");
  assert.deepEqual(ar.problems, [], "the dual may leave out {n}");
  assert.equal(ar.done, 2, "extra forms are not counted as keys");
  assert.ok(compare(source, new Map([["n_few", "{n} بوتات"]]), "ar").problems.some((p) => p.includes("n_few: placeholders")), "a lost {who} is caught");
  assert.ok(compare(source, new Map([["n_two", "two"]]), "es").problems.some((p) => p.includes('es has no "two" plural form')));
  assert.ok(compare(source, new Map([["n_few", "x"]]), "ja").problems.some((p) => p.includes('ja has no "few" plural form')));
});

test("the rules catch broken translations (placeholders, links, code, plurals, unknown keys, empty texts)", () => {
  const source = new Map([["hi", "Hello {name}"], ["link", "See https://example.com"], ["code", "Run `npm test`"], ["n_one", "{n} bot"], ["n_other", "{n} bots"]]);
  const bad = new Map([["hi", "Hola {nombre}"], ["link", "Mira https://ejemplo.es"], ["code", "Ejecuta npm test"], ["n_one", "{n} bot"], ["ghost", "¿?"], ["empty", ""]]);
  const r = compare(source, bad, "es");
  const text = r.problems.join("\n");
  for (const want of ["hi: placeholders", "link: links changed", "code: 0 backticks", "n: _one without _other", "ghost: not a key", "empty: not a key"]) assert.ok(text.includes(want), `missing problem "${want}" in:\n${text}`);
  assert.equal(r.done, 4);
  assert.deepEqual(r.missing, ["n_other"]);
  // Chinese: only `_other` is needed; `_one` alone is a problem.
  const zh = compare(source, new Map([["n_other", "{n} 个机器人"]]), "zh");
  assert.deepEqual(zh.problems, []);
  assert.deepEqual(zh.missing, ["hi", "link", "code"]);
  assert.ok(compare(source, new Map([["n_one", "{n}"]]), "zh").problems.some((p) => p.includes("only needs _other")));
});

test("no new inline French/English text (`x === \"fr\" ? … : …`) outside scripts/i18n/inline-allowlist.json", () => {
  const problems = inlineProblems();
  assert.deepEqual(problems, [], problems.map((p) => `${p.file}: ${p.found} inline fr/en branch(es), ${p.allowed} allowed (lines ${p.lines.join(", ")}): put the text in a dictionary (docs/LANGUES.md)`).join("\n"));
  for (const [file, entry] of Object.entries(inlineAllowlist())) assert.ok(entry.why && entry.max > 0, `${file}: each allowed file says why`);
  assert.ok(Object.keys(inlineBranches()).length > 0, "the scan sees the allowed files");
});

test("the inline scan catches the forms it should and ignores comments, lookups and optional chaining", () => {
  const src = [
    'const a = locale === "fr" ? "Bonjour" : "Hello";',
    "const b = fr ? `Salut ${x}` : `Hi ${x}`;",
    'const c = user.locale !== "fr" ? en : fr2;',
    "const d = isFr ? 1 : 2;",
    "// fr ? \"commented\" : \"out\"",
    "/* locale === \"fr\" ? 1 : 2 */",
    "const e = fr?.length ?? 0;",
    "const f = fr ?? \"en\";",
    'const g = localize(locale, "Hello", FR);',
  ].join("\n");
  assert.deepEqual(countInline(src), [1, 2, 3, 4]);
});

test("plural slots {n|one|other} must count a shown placeholder and give two forms", () => {
  assert.equal(pluralSlotProblem("{n} {n|appareil|appareils}"), "");
  assert.equal(pluralSlotProblem("{done} {done|étape faite|étapes faites} sur {n}"), "");
  assert.match(pluralSlotProblem("{n} {n|appareil}"), /is not \{name\|one\|other\}/);
  assert.match(pluralSlotProblem("{n} {n|a|b|c}"), /is not/);
  assert.match(pluralSlotProblem("{m|appareil|appareils}"), /does not show/);
  const r = compare(new Map([["k", "{n} {n|device|devices}"]]), new Map([["k", "{n} {x|appareil|appareils}"]]), "fr");
  assert.ok(r.problems.some((p) => p.startsWith("k: plural slot")), r.problems.join("\n"));
});
