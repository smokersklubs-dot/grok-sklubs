// The gallery's real shell (src/dev/GalleryApp.tsx) opened on Réglages → Compte and Réglages → Modèles at phone width:
// the section renders, and the settings error boundary (« Cette partie n'a pas pu s'afficher ») stays absent.
// Every API answer comes from the gallery's fixtures (fakeApi.ts, GalleryApp.tsx); no server or model is contacted.
//
//   npm test -w web     (skipped without Playwright, unless SKLUBOT_REQUIRE_BROWSER=1)
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { mustRun } from "./require-env.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
let chromium;
try { ({ chromium } = await import("playwright")); } catch { /* optional outside CI */ }

test("gallery settings « Compte » and « Modèles » render without the error card at 390 and 1440 px", {
  skip: mustRun("SKLUBOT_REQUIRE_BROWSER", !chromium && "Playwright is not installed"), timeout: 180_000,
}, async (context) => {
  const { createServer } = await import("vite");
  const cacheDir = await mkdtemp(join(tmpdir(), "sklubot-gallery-settings-vite-"));
  let vite, browser;
  context.after(async () => {
    await browser?.close();
    await vite?.close();
    await rm(cacheDir, { recursive: true, force: true, maxRetries: 3 });
  });
  vite = await createServer({ root, cacheDir, logLevel: "error", server: { port: 0 } });
  await vite.listen();
  browser = await chromium.launch({ executablePath: process.env.SKLUBOT_CHROMIUM_EXECUTABLE });
  const origin = vite.resolvedUrls.local[0];
  const headings = { account: "Compte", models: "Modèles" };

  for (const width of [390, 1440]) for (const section of Object.keys(headings)) {
    await context.test(`${section} at ${width} px`, async () => {
      const page = await browser.newPage({ viewport: { width, height: 844 }, locale: "fr-FR", hasTouch: width === 390 });
      page.setDefaultTimeout(20_000);
      const errors = [], boundary = [];
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("console", (m) => { if (m.type() === "error" && m.text().startsWith("[display:")) boundary.push(m.text().slice(0, 300)); });
      try {
        await page.goto(`${origin}?dev=gallery&embed=1&test=1&lang=fr&section=app&settings=${section}`);
        const dialog = page.getByRole("dialog", { name: "Réglages", exact: true });
        await dialog.getByRole("heading", { level: 2, name: headings[section], exact: true }).first().waitFor();
        // Let the section's own requests settle: the crash happened once the fixture answer arrived.
        await page.waitForLoadState("networkidle");
        await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 500)));
        assert.equal(await page.locator(".display-error").count(), 0, `error card shown: ${boundary.join(" | ")}`);
        assert.equal(await page.getByText("Cette partie n’a pas pu s’afficher.", { exact: true }).count(), 0);
        assert.equal(await dialog.isVisible(), true, "the settings stay open");
        assert.deepEqual(boundary, [], "no error boundary was triggered");
        assert.deepEqual(errors, []);
      } finally { await page.close(); }
    });
  }
});
