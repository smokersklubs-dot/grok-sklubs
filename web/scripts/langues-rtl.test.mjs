// Japanese, Arabic, Hindi (docs/LANGUES.md): Arabic is written right to left (<html dir="rtl">, logical CSS properties,
// mirrored directional icons), each script has system fonts, Arabic's plural slots and extra plural forms.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";

const { textDir, RTL_LOCALES, LOCALES, arabicPlural } = await import("../../server/src/clientshared/locales.ts");
const { fill } = await import("../src/i18n/lookup.ts");
const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");

test("Arabic is the right-to-left language; the app sets <html lang dir> on every language change", () => {
  assert.deepEqual([...RTL_LOCALES], ["ar"]);
  assert.equal(textDir("ar"), "rtl");
  for (const l of LOCALES.filter((x) => x !== "ar")) assert.equal(textDir(l), "ltr", l);
  const index = read("../src/i18n/index.ts");
  assert.match(index, /document\.documentElement\.dir = textDir\(locale\)/);
  assert.match(index, /markDocument\(next\)/, "setLocale switches the direction too");
  assert.match(read("../src/main.tsx"), /import "\.\/styles\/rtl\.css";/);
});

test("the app's style sheets use logical properties: no margin-left, padding-right, text-align: left… (RTL)", () => {
  // The public home and download pages (lx-*.css, dlx.css, public.css, download.css) are checked like the rest.
  // Centring with left: 50% + translateX(-50%) stays physical on purpose (it is symmetric), and so does a line marked
  // `/* physical */`: a position computed on screen by script (the landing's network stage), not text layout.
  const SKIP = new Set(["rtl.css", "fonts.css"]);
  const PHYSICAL = /(?:^|[;{\s])(margin-left|margin-right|padding-left|padding-right|border-left|border-right|border-(?:top|bottom)-(?:left|right)-radius|text-align:\s*(?:left|right)\b|float:\s*(?:left|right)\b|(?<![\w-])(?:left|right)\s*:(?!\s*(?:50%|calc\(50%)))/;
  // Component sheets too, except the video studio, the remote screens and the image annotator, whose positions are
  // coordinates on a timeline or a picture (inline left/top), not text layout.
  const COORDINATES = /^(Landing|Studio|VideoStudio|TouchScreen|Computer|ImageAnnotate)/;
  const left = [];
  const sheets = [
    ...readdirSync(new URL("../src/styles/", import.meta.url)).filter((f) => !SKIP.has(f)).map((f) => `../src/styles/${f}`),
    ...readdirSync(new URL("../src/components/", import.meta.url)).filter((f) => !COORDINATES.test(f)).map((f) => `../src/components/${f}`),
  ].filter((f) => f.endsWith(".css"));
  for (const f of sheets) {
    read(f).split("\n").forEach((line, i) => { if (!line.includes("/* physical */") && PHYSICAL.test(line.replace(/\/\*.*?\*\//g, ""))) left.push(`${f}:${i + 1}: ${line.trim().slice(0, 100)}`); });
  }
  assert.ok(sheets.length > 60);
  assert.deepEqual(left, []);
});

test("arrows, chevrons, send, undo… are mirrored in Arabic", () => {
  const icon = read("../src/components/Icon.tsx");
  for (const name of ["chevronRight", "arrowLeft", "send", "undo", "redo"]) assert.match(icon, new RegExp(`DIRECTIONAL[^\\n]*"${name}"`), name);
  assert.match(read("../src/styles/rtl.css"), /\[dir="rtl"\] \.icon-dir \{ scale: -1 1; \}/);
});

test("Japanese, Arabic and Devanagari text use system fonts (no download), and Arabic / Hindi letters are never spaced apart", () => {
  const tokens = read("../src/styles/tokens.css");
  assert.match(tokens, /:root:lang\(ja\) \{\s*--font: [^;]*"Hiragino Sans"[^;]*"Noto Sans JP"/);
  assert.match(tokens, /:root:lang\(ar\) \{\s*--font: [^;]*"Noto Sans Arabic"/);
  assert.match(tokens, /:root:lang\(hi\) \{\s*--font: [^;]*"Noto Sans Devanagari"/);
  assert.match(tokens, /:root:lang\(ar\) \*, :root:lang\(hi\) \* \{ letter-spacing: 0 !important; \}/);
  assert.doesNotMatch(read("../src/styles/fonts.css"), /Arabic|Devanagari|JP/, "no extra web font");
});

test("Arabic plural slots: 1 is singular, the rest takes the plural form; Hindi counts 0 and 1 as singular", () => {
  assert.equal(fill("{n} {n|ملف|ملفات}", { n: 1 }, "ar"), "1 ملف");
  assert.equal(fill("{n} {n|ملف|ملفات}", { n: 3 }, "ar"), "3 ملفات");
  assert.equal(fill("{n} {n|फ़ाइल|फ़ाइलें}", { n: 0 }, "hi"), "0 फ़ाइल");
  assert.equal(fill("{n} {n|फ़ाइल|फ़ाइलें}", { n: 2 }, "hi"), "2 फ़ाइलें");
  assert.equal(fill("{n}{n|件|件}", { n: 1 }, "ja"), "1件");
});

test("Arabic's six plural categories (Intl and the fallback agree); ar.ts gives the dual and 11–99 forms of each count", () => {
  const rules = new Intl.PluralRules("ar");
  assert.deepEqual(rules.resolvedOptions().pluralCategories.sort(), ["few", "many", "one", "other", "two", "zero"]);
  for (const n of [0, 1, 2, 3, 7, 10, 11, 25, 99, 100, 102, 105, 111]) assert.equal(arabicPlural(n), rules.select(n), `n=${n}`);
  const en = read("../src/i18n/en.ts");
  const ar = read("../src/i18n/ar.ts");
  const bases = [...en.matchAll(/^\s*"([\w.]+)_other":/gm)].map((m) => m[1]).filter((b) => en.includes(`"${b}_one":`));
  assert.ok(bases.length > 40);
  const missing = bases.filter((b) => ar.includes(`"${b}_other":`) && !(ar.includes(`"${b}_two":`) && ar.includes(`"${b}_many":`)));
  assert.deepEqual(missing, [], "every Arabic count has its _two and _many forms");
});
