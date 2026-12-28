// The Studio's home (StudioHome.tsx): « Commencer » with a card per format, « Mes montages » with thumbnails, tabs and
// search; a format card opens the new-film form with that format chosen, and « Tous les montages » comes back.
// Real Chromium, desktop and phone, dev gallery `home=1` (sample projects) and `home=empty`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { browserWhy, mustRun } from "./require-env.mjs";

let playwright;
try { playwright = await import("playwright"); } catch { /* optional outside CI */ }
const skip = mustRun("SKLUBOT_REQUIRE_BROWSER", browserWhy(playwright));

async function open(t, query, device, beforeNavigate) {
  const { createServer } = await import("vite");
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const server = await createServer({ root, logLevel: "error", server: { port: 0, strictPort: false } });
  await server.listen();
  const browser = await playwright.chromium.launch({ executablePath: process.env.SKLUBOT_CHROMIUM_EXECUTABLE });
  t.after(async () => { await browser.close(); await server.close(); });
  const base = server.resolvedUrls?.local?.[0] ?? `http://localhost:${server.config.server.port}/`;
  const ctx = await browser.newContext(device ?? { viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  if (beforeNavigate) await beforeNavigate(page);
  await page.goto(`${base}?dev=gallery&embed=1&section=studio&lang=fr&${query}`);
  await page.locator(".studio-home").waitFor({ timeout: 30_000 });
  return { page, errors };
}

test("home: formats, my edits with tabs and search, a format opens the form", { skip, timeout: 120_000 }, async t => {
  const { page, errors } = await open(t, "home=1");
  const names = () => page.locator(".studio-home-card .studio-home-name").allInnerTexts();
  await page.locator(".studio-home-card").first().waitFor();
  assert.deepEqual(await names(), ["Escapade d’été", "Balade sur la falaise", "La ville la nuit", "Lancement de l’appli", "Essai sans titre"]);
  assert.equal(await page.locator(".studio-home-start").count(), 6);
  // Styled with a mouse too, not only on a touch screen: the dark modal and the start cards laid out in a grid.
  assert.equal(await page.locator(".xfield-video-modal.is-home").evaluate(e => getComputedStyle(e).backgroundColor), "rgb(18, 17, 21)");
  assert.notEqual(await page.locator(".studio-home-start").first().evaluate(e => getComputedStyle(e).display), "inline");
  assert.equal(await page.locator(".studio-home-card img").count(), 4, "a thumbnail for each film that has a picture");
  assert.match(await page.locator(".studio-home-card").nth(1).innerText(), /9:16[\s\S]*0:48[\s\S]*Exporté/);

  await page.getByRole("tab", { name: "Exportés" }).click();
  assert.deepEqual(await names(), ["Balade sur la falaise", "La ville la nuit"]);
  await page.getByRole("tab", { name: "Brouillons" }).click();
  assert.deepEqual(await names(), ["Escapade d’été", "Lancement de l’appli", "Essai sans titre"]);
  await page.getByRole("tab", { name: "Tous" }).click();
  await page.getByRole("searchbox", { name: "Rechercher un montage" }).fill("ville");
  assert.deepEqual(await names(), ["La ville la nuit"]);
  await page.getByRole("searchbox", { name: "Rechercher un montage" }).fill("zzz");
  assert.match(await page.locator(".studio-home-note").innerText(), /Aucun montage ne correspond/);

  await page.locator(".studio-home-start", { hasText: "Publication carrée" }).click();
  const format = page.locator(".studio-form select").nth(1);
  await format.waitFor();
  assert.equal(await format.inputValue(), "square", "the chosen format is preselected");
  assert.doesNotMatch(await page.locator(".studio-form").innerText(), /Indisponible/);
  await format.selectOption("portrait");
  assert.equal(await format.inputValue(), "portrait");
  await page.getByRole("button", { name: "Tous les montages" }).click();
  await page.locator(".studio-home").waitFor();
  assert.deepEqual(errors, []);
});

test("home without any edit, on a phone: a clear empty state, nothing wider than the screen, 44 px targets", { skip, timeout: 120_000 }, async t => {
  const { page, errors } = await open(t, "home=empty", playwright.devices["iPhone 13"]);
  await page.locator(".studio-home-empty").waitFor();
  assert.match(await page.locator(".studio-home-empty").innerText(), /Aucun montage pour l'instant/);
  await page.waitForTimeout(500);
  // The pictures are there: the empty state's and one per « Commencer » card, each loaded (not a broken image).
  const pictures = await page.locator(".studio-home-empty img, .studio-home-art").evaluateAll(imgs => imgs.map(i => i.complete && i.naturalWidth > 0));
  assert.deepEqual(pictures, [true, true, true, true, true, true, true]);
  const report = await page.evaluate(() => ({
    over: document.documentElement.scrollWidth - innerWidth,
    small: [...document.querySelectorAll(".studio-home button, .studio-home-search")]
      .map(e => e.getBoundingClientRect()).filter(r => r.width && r.height < 43.5).length,
  }));
  assert.ok(report.over <= 1, "the page is wider than the screen by " + report.over + " px");
  assert.equal(report.small, 0, "every button of the home is at least 44 px high");
  assert.deepEqual(errors, []);
});

// The dedicated entries must preserve intent, not merely open the generic form.
test("portrait starts directly in 4:5", { skip, timeout: 120_000 }, async t => {
  const { page, errors } = await open(t, "home=1");
  const tile = page.locator(".studio-home-start", { hasText: "4:5" });
  assert.equal(await tile.count(), 1, "portrait must be discoverable from the start screen");
  await tile.click();
  const format = page.locator(".studio-form select").nth(1); await format.waitFor();
  assert.equal(await format.inputValue(), "portrait");
  assert.deepEqual(errors, []);
});

test("from a video opts into the actual subtitle flow without another click", { skip, timeout: 120_000 }, async t => {
  const { page, errors } = await open(t, "home=1");
  await page.locator(".studio-home-start", { hasText: "Depuis une vidéo" }).click();
  const input = page.locator('.studio-form input[type="file"]').first();
  await input.setInputFiles({ name: "fixture.mp4", mimeType: "video/mp4", buffer: Buffer.from("fixture only, never uploaded") });
  const checkbox = page.getByRole("checkbox", { name: /Sous-titrer et dérusher/ });
  assert.equal(await checkbox.isChecked(), true, "choosing subtitles must not silently disable the requested workflow");
  await page.getByRole("button", { name: "Tous les montages" }).click(); await page.locator(".studio-home").waitFor();
  await page.locator(".studio-home-start", { hasText: "Vidéo vide" }).click();
  assert.equal(await checkbox.isChecked(), false, "a different creation path must not retain an old automatic-transcription intent");
  assert.deepEqual(errors, []);
});


test("video cards show a paused source frame and recover cleanly from missing media", { skip, timeout: 120_000 }, async t => {
  const { page, errors } = await open(t, "home=video");
  const good = page.locator(".studio-home-card", { hasText: "Video fixture" });
  await good.scrollIntoViewIfNeeded();
  const video = good.locator("video");
  await video.waitFor();
  await video.evaluate(v => new Promise((resolve, reject) => {
    if (v.readyState >= 2) return resolve();
    v.addEventListener("loadeddata", resolve, { once: true });
    setTimeout(() => reject(new Error("No video frame decoded")), 15000);
  }));
  assert.equal(await video.evaluate(v => v.paused && v.videoWidth > 0), true);
  const bad = page.locator(".studio-home-card", { hasText: "Broken fixture" });
  await bad.scrollIntoViewIfNeeded();
  await bad.locator("video").waitFor({ state: "detached" });
  assert.equal(await bad.locator(".studio-home-none").isVisible(), true);
  assert.deepEqual(errors, []);
});

// A cold English browser previously rendered the French fixture before its dictionary loaded.
test("home language is French from the first visible frame, even when its dictionary is slow", { skip, timeout: 120_000 }, async t => {
  const { page, errors } = await open(t, "home=1", { viewport: { width: 1440, height: 900 }, locale: "en-US" }, async p => {
    await p.addInitScript(() => {
      const capture = () => {
        const heading = document.querySelector("#studio-home-start");
        if (heading && !window.__firstStudioHeading) window.__firstStudioHeading = heading.textContent;
      };
      new MutationObserver(capture).observe(document, { childList: true, subtree: true, characterData: true });
    });
    await p.route("**/src/i18n/fr.ts*", async route => { await new Promise(resolve => setTimeout(resolve, 1800)); await route.continue(); });
  });
  assert.equal(await page.evaluate(() => window.__firstStudioHeading), "Commencer");
  assert.equal(await page.locator("html").getAttribute("lang"), "fr");
  assert.deepEqual(errors, []);
});
