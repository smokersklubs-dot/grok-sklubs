// « Compagnons » in a real browser (Chromium, the Vite dev server, the dev gallery's create-bot modal with the real
// CompanionPicker and Character): 18 shapes, bidirectional colour selection, French names, and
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
  // HMR off: a dev-server reload mid-test would destroy the page under measurement (not a product behaviour).
  server = await createServer({ root: ROOT, logLevel: "error", server: { port: 0, strictPort: false, hmr: false } });
  await server.listen();
  base = server.resolvedUrls?.local?.[0] ?? `http://localhost:${server.config.server.port}/`;
});
after(async () => { await browser?.close(); await server?.close(); });

async function openCreate(width = 1280, motion = "reduce", prepare) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, hasTouch: width < 600, isMobile: width < 600, locale: "fr-FR", reducedMotion: motion });
  const page = await ctx.newPage();
  await prepare?.(page);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const pictures = [];
  page.on("request", (r) => { if (r.url().includes("/companions/")) pictures.push(r.resourceType()); });
  await page.goto(`${base}?dev=gallery&embed=1&section=createbot&lang=fr`, { waitUntil: "networkidle", timeout: 90_000 });
  // Generous first-load budget: the first page of a file pays the cold Vite transform of the whole app.
  await page.waitForSelector(".cmp-picker", { timeout: 90_000 });
  return { ctx, page, errors, pictures };
}

test("the moving picker checks the visible catalogue in batches, never fetches missing loops and preserves the selected portrait", { skip }, async () => {
  const indexes = [], requested = [];
  const { ctx, page, errors } = await openCreate(1280, "no-preference", async p => {
    p.on("request", r => {
      if (r.url().includes("/companions/anim/")) requested.push(new URL(r.url()).pathname);
    });
    await p.route("**/companions/animations.json?*", async route => {
      const ids = new URL(route.request().url()).searchParams.get("ids").split(",");
      indexes.push(ids);
      await route.fulfill({ json: Object.fromEntries(ids.map(id => [id, id === "coeur-menthe" ? ["idle"] : []])) });
    });
  });
  try {
    const palette = page.locator(".cmp-colors");
    const tiles = page.locator(".cmp-shapes img");
    await palette.getByRole("radio", { name: "Menthe", exact: true }).click();
    await page.waitForFunction(() => [...document.querySelectorAll(".cmp-shapes img")].some(i => i.currentSrc && new URL(i.currentSrc).pathname.endsWith("/coeur-menthe-idle.webp") && i.complete && i.naturalWidth));
    await palette.getByRole("radio", { name: "Bleu ciel", exact: true }).click();
    await page.waitForFunction(() => [...document.querySelectorAll(".cmp-shapes img")].every(i => i.currentSrc.endsWith("-bleu-ciel.webp") && i.complete && i.naturalWidth));
    await page.waitForLoadState("networkidle");
    assert.equal(await tiles.count(), 18);
    assert.ok(indexes.some(ids => ids.length > 1) && indexes.every(ids => ids.length <= 18), JSON.stringify(indexes));
    assert.ok(requested.length > 0 && requested.every(path => path.endsWith("/coeur-menthe-idle.webp")), JSON.stringify(requested));
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

test("the picker: 18 shapes, all 16 labelled colours, explicit unavailable choices in French", { skip }, async () => {
  const { ctx, page, errors } = await openCreate();
  try {
    const shapes = page.locator(".cmp-shapes [role=radio]");
    assert.equal(await shapes.count(), 18);
    const names = await shapes.evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")));
    const shapeNames = ["Boule", "Poire", "Cube", "Nuage", "Capsule", "Haricot", "Cœur", "Étoile", "Lune", "Triangle", "Trèfle", "Galet", "Champignon", "Éclair", "Anneau", "Losange", "Fantôme", "Flamme"];
    assert.deepEqual(names.map(n => n.split(" · ")[0]), shapeNames);
    assert.ok(names.every(n => n.split(" · ").length === 2), "each preview identifies its colour or requests another one");
    const shape = name => page.locator(".cmp-shapes").getByRole("radio", { name: new RegExp("^" + name + " · ") });
    const colours = () => page.locator(".cmp-colors [role=radio]").evaluateAll(els => els.map(e => ({ name: e.getAttribute("aria-label"), alternate: e.classList.contains("needs-shape"), disabled: e.disabled })));
    const palette = ["Violet", "Menthe", "Bleu ciel", "Rose", "Jaune", "Pêche", "Corail", "Lilas", "Rouge cerise", "Orange", "Jaune soleil", "Émeraude", "Turquoise", "Bleu nuit", "Blanc perle", "Charbon"];
    const available = async expected => {
      const actual = await colours();
      assert.deepEqual(actual.map(c => c.name), palette);
      assert.ok(actual.every(c => !c.disabled), "every colour responds, including shape suggestions");
      assert.deepEqual(actual.filter(c => !c.alternate).map(c => c.name), expected);
      assert.deepEqual(actual.filter(c => c.alternate).map(c => c.name), palette.filter(c => !expected.includes(c)));
    };
    const preview = id => page.waitForFunction(id => [...document.querySelectorAll(".create-preview img")].some(i => i.currentSrc.endsWith("/" + id + ".webp") && i.complete && i.naturalWidth > 0), id);
    await shape("Étoile").click();
    await available(["Violet", "Menthe", "Bleu ciel", "Rose", "Jaune", "Turquoise", "Bleu nuit", "Blanc perle", "Charbon"]);
    assert.deepEqual(await page.locator(".cmp-colors .swatch.is-family-start").evaluateAll(els => els.map(e => e.getAttribute("aria-label"))), ["Rouge cerise", "Turquoise"]);
    await page.locator(".cmp-colors").getByRole("radio", { name: "Jaune", exact: true }).click();
    assert.equal(await shape("Étoile").getAttribute("aria-checked"), "true");
    assert.match(await page.locator(".cmp-name").textContent(), /Étoile · Jaune/);
    await preview("etoile-jaune");
    // Selecting a shape with no yellow does NOT save or display a different companion.
    await shape("Lune").click();
    await available(["Violet", "Menthe", "Bleu ciel", "Rose", "Turquoise", "Bleu nuit", "Blanc perle", "Charbon"]);
    assert.equal(await shape("Lune").getAttribute("aria-checked"), "true");
    assert.equal((await page.locator(".cmp-name").textContent()).trim(), "Lune");
    assert.equal(await page.locator(".cmp-colors [aria-checked=true]").count(), 0);
    assert.match(await page.locator(".cmp-picker-hint").innerText(), /Lune.*Jaune/);
    await preview("etoile-jaune");
    // Only the explicit choice changes the identity.
    await page.locator(".cmp-colors").getByRole("radio", { name: "Rose", exact: true }).click();
    assert.match(await page.locator(".cmp-name").textContent(), /Lune · Rose/);
    await preview("lune-rose");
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

test("only the official companion type is offered, with its shape and colour picker", { skip }, async () => {
  // Unified creation (FIN03): TypeCards offers the official companion collection only; a legacy bot can
  // explicitly adopt it, and old shape/colour looks map to their companion (companions.ts companionFor).
  const { ctx, page } = await openCreate();
  try {
    assert.equal(await page.getByRole("radio", { name: /Mascotte/ }).count(), 0, "the retired Mascotte type is not offered for new bots");
    await page.getByRole("radio", { name: /Compagnon/ }).click();
    await page.waitForSelector(".cmp-picker");
    assert.ok(await page.locator(".create-preview .chr.type-companion").count() > 0);
  } finally { await ctx.close(); }
});

test("touch: an unavailable colour proposes compatible shapes and cannot submit the previous look", { skip }, async () => {
  const { ctx, page, errors } = await openCreate(440);
  try {
    const picker = page.locator(".cmp-picker");
    const shape = name => picker.locator(".cmp-shapes").getByRole("radio", { name: new RegExp("^" + name + " · ") });
    const color = name => picker.locator(".cmp-colors").getByRole("radio", { name, exact: true });
    const form = page.locator("form.modal-body");
    const create = form.locator("button[type=submit]");
    await form.locator("input.input").first().fill("Essai");
    await page.evaluate(() => {
      const original = window.fetch;
      window.attempts = [];
      window.fetch = (url, init) => {
        if (String(url).endsWith("/api/bots") && init?.method === "POST") {
          window.attempts.push(JSON.parse(init.body).character.companion);
          return Promise.resolve(new Response('{"error":"Test"}', { status: 400 }));
        }
        return original(url, init);
      };
    });
    await color("Violet").tap();
    await shape("Poire").tap();
    await color("Charbon").tap();
    assert.ok(await create.isEnabled());
    await shape("Champignon").tap();
    assert.equal(await picker.locator(".cmp-colors [aria-checked=true]").count(), 0);
    assert.ok(await create.isDisabled());
    await form.evaluate(el => el.requestSubmit());
    assert.deepEqual(await page.evaluate(() => window.attempts), []);
    await picker.getByRole("button", { name: "Annuler" }).tap();
    assert.equal(await picker.locator(".cmp-name").innerText(), "Poire · Charbon");
    assert.ok(await create.isEnabled());
    await color("Pêche").tap();
    assert.equal(await picker.locator(".cmp-shapes [aria-checked=true]").count(), 0);
    assert.ok(await create.isDisabled());
    assert.deepEqual(await picker.locator(".cmp-shape:not(.needs-color)").evaluateAll(els => els.map(el => el.getAttribute("aria-label"))), ["Cube · Pêche", "Galet · Pêche"]);
    await form.evaluate(el => el.requestSubmit());
    assert.deepEqual(await page.evaluate(() => window.attempts), []);
    await shape("Galet").tap();
    assert.equal(await picker.locator(".cmp-name").innerText(), "Galet · Pêche");
    assert.ok(await create.isEnabled());
    await create.tap();
    await page.waitForFunction(() => window.attempts.length > 0);
    assert.deepEqual(await page.evaluate(() => window.attempts), ["galet-peche"]);
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});
