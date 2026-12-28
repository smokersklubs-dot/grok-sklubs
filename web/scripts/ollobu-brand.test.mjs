import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BRAND } from "../src/brand.ts";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");

test("Ollobu keeps the installed web app identity and its visible name", () => {
  const manifest = JSON.parse(read("../public/manifest.webmanifest"));
  assert.equal(BRAND, "Ollobu");
  assert.equal(manifest.id, "/");
  assert.equal(manifest.start_url, "/");
  assert.equal(manifest.name, BRAND);
  assert.equal(manifest.short_name, BRAND);
  const html = read("../index.html");
  assert.ok(html.includes(`<title>${BRAND}</title>`));
  assert.ok(html.includes(`name="apple-mobile-web-app-title" content="${BRAND}"`));
});

test("launch, open-app and permission labels agree in every supported locale", async () => {
  for (const lang of ["fr", "en", "es", "de", "it", "pt", "zh", "ja", "ar", "hi"]) {
    const web = (await import(`../src/i18n/${lang}.ts`))[lang];
    const native = (await import(`../../mobile/src/i18n/${lang}.ts`))[lang];
    const prompts = JSON.parse(read(`../../mobile/locales/${lang}.json`)).ios;
    assert.equal(web["skl.origin.sklubot"], BRAND, lang);
    for (const value of [web["appMode.openSklubot"], native["server.title"], prompts.NSMicrophoneUsageDescription,
      prompts.NSCameraUsageDescription, prompts.NSPhotoLibraryUsageDescription]) {
      assert.ok(value?.includes(BRAND), lang);
      assert.doesNotMatch(value, /sklubot/i, lang);
    }
    if (lang === "fr") assert.equal(native["server.title"], "Ton serveur Ollobu");
  }
});
