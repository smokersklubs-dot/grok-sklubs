// « Compagnons » in a real browser (Chromium, the Vite dev server, the dev gallery's create-bot modal with the real
// CompanionPicker and Character): 18 shapes, then only the colours that exist for the chosen shape, French names, and
// the avatars drawn as the static pictures (/companions/<px>/<id>.webp, never bundled), loaded and the right size.
//
//   npm test -w web        (skipped, with a note, when Playwright or its Chromium is not installed)
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { mustRun } from "./require-env.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
let chromium = null;
try { ({ chromium } = await import("playwright")); } catch { /* not installed */ }
let browser = null, server = null, base = "", why = chromium ? "" : "Playwright is not installed";
if (chromium) {
  try { browser = await chromium.launch(); } catch (e) { why = `Chromium did not start (${String(e.message).split("\n")[0]})`; }
}
const skip = browser ? false : mustRun("SKLUBOT_REQUIRE_BROWSER", why);

before(async () => {
  if (skip) return;
  const { createServer } = await import("vite");
  server = await createServer({ root: ROOT, logLevel: "error", server: { port: 0, strictPort: false } });
  await server.listen();
  base = server.resolvedUrls?.local?.[0] ?? `http://localhost:${server.config.server.port}/`;
});
after(async () => { await browser?.close(); await server?.close(); });

async function openCreate(width = 1280) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, locale: "fr-FR", reducedMotion: "reduce" });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const pictures = [];
  page.on("request", (r) => { if (r.url().includes("/companions/")) pictures.push(r.resourceType()); });
  await page.goto(`${base}?dev=gallery&embed=1&section=createbot&lang=fr`, { waitUntil: "networkidle" });
  await page.waitForSelector(".cmp-picker");
  return { ctx, page, errors, pictures };
}

test("the picker: 18 shapes, then only the colours of the chosen shape, in French", { skip }, async () => {
  const { ctx, page, errors } = await openCreate();
  try {
    const shapes = page.locator(".cmp-shapes [role=radio]");
    assert.equal(await shapes.count(), 18);
    const names = await shapes.evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")));
    assert.deepEqual(names, ["Boule", "Poire", "Cube", "Nuage", "Capsule", "Haricot", "Cœur", "Étoile", "Lune", "Triangle", "Trèfle", "Galet", "Champignon", "Éclair", "Anneau", "Losange", "Fantôme", "Flamme"]);
    await page.getByRole("radio", { name: "Étoile" }).click();
    const colours = () => page.locator(".cmp-colors [role=radio]").evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")));
    assert.deepEqual(await colours(), ["Violet", "Menthe", "Bleu ciel", "Rose", "Jaune", "Turquoise", "Bleu nuit", "Blanc perle", "Charbon"]);
    // Families are marked: the contrasts start after a gap.
    assert.equal(await page.locator(".cmp-colors .swatch.is-family-start").getAttribute("aria-label"), "Turquoise");
    await page.getByRole("radio", { name: "Jaune" }).click();
    assert.equal(await page.getByRole("radio", { name: "Étoile" }).getAttribute("aria-checked"), "true");
    assert.match(await page.locator(".cmp-name").textContent(), /Étoile · Jaune/);
    // The big preview follows the choice.
    await page.waitForFunction(() => [...document.querySelectorAll(".create-preview img")].some((i) => /etoile-jaune\.webp$/.test(i.currentSrc) && i.complete && i.naturalWidth > 0));
    // A shape without yellow: the nearest colour it has.
    await page.getByRole("radio", { name: "Lune" }).click();
    assert.deepEqual(await colours(), ["Violet", "Menthe", "Bleu ciel", "Rose", "Turquoise", "Bleu nuit", "Blanc perle", "Charbon"]);
    assert.match(await page.locator(".cmp-name").textContent(), /Lune · Rose/);
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

test("avatars are the static pictures, loaded, the small file for small faces", { skip }, async () => {
  const { ctx, page, pictures } = await openCreate();
  try {
    await page.waitForFunction(() => [...document.querySelectorAll(".cmp-shapes img")].every((i) => i.complete && i.naturalWidth > 0), null, { timeout: 15000 });
    const shown = await page.locator(".cmp-shapes img").first().evaluate((i) => ({ src: i.currentSrc, w: i.getBoundingClientRect().width }));
    assert.match(shown.src, /\/companions\/96\/boule-[a-z-]+\.webp$/, "a 44 px face at 1x takes the 96 px file");
    assert.ok(shown.w >= 24, `readable size (${shown.w}px)`);
    const big = await page.locator(".create-preview .chr.type-companion").first().evaluate((el) => ({ img: !!el.querySelector(".cmp-art img"), cls: el.className }));
    assert.ok(big.img, `the preview is a companion picture inside the moving layers (${big.cls})`);
    // Nothing of the pictures in the scripts: they are fetched as files.
    assert.ok(pictures.length > 0 && pictures.every((k) => k === "image"), JSON.stringify(pictures));
  } finally { await ctx.close(); }
});

test("the classic types stay available: Mascotte switches the picker back to shapes and colours", { skip }, async () => {
  const { ctx, page } = await openCreate();
  try {
    await page.getByRole("radio", { name: /Mascotte/ }).click();
    await page.waitForSelector(".look-grid");
    assert.equal(await page.locator(".cmp-picker").count(), 0);
    assert.ok(await page.locator(".create-preview .chr.type-mascot").count() > 0);
    await page.getByRole("radio", { name: /Compagnon/ }).click();
    await page.waitForSelector(".cmp-picker");
  } finally { await ctx.close(); }
});
