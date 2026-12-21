// Réglages → « Compte » and « Modèles » in the dev gallery's app page (?dev=gallery&section=app&settings=…,
// GalleryApp.tsx) at 390 px (a phone) and 1440 px. Before the fix, the gallery's fake API had no answer for
// GET /api/account/2fa and GET /api/reliability: the shared fake server's catch-all `{}` reached TwoFactorSettings
// (`info.twoFactor.enabledAt`) and ModelsSection (`state.fallbackModels.length`), which threw, and the settings were
// replaced by the « Cette partie n'a pas pu s'afficher » card over the chat. The real server always answers both
// routes in full (server/src/twofactor.ts, routes.ts reliabilityOf), so real users were not affected.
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
  try { browser = await chromium.launch({ executablePath: process.env.SKLUBOT_CHROMIUM_EXECUTABLE }); } catch (e) { why = `Chromium did not start (${String(e.message).split("\n")[0]})`; }
}
const skip = browser ? false : mustRun("SKLUBOT_REQUIRE_BROWSER", why); // CI: a skip is a failure (require-env.mjs)

before(async () => {
  if (skip) return;
  const { createServer } = await import("vite");
  server = await createServer({ root: ROOT, logLevel: "error", server: { port: 0, strictPort: false } });
  await server.listen();
  base = server.resolvedUrls?.local?.[0] ?? `http://localhost:${server.config.server.port}/`;
});
after(async () => { await browser?.close(); await server?.close(); });

/** What each section must show once drawn (fr.ts): the 2FA block of « Compte », the free relay toggle of « Modèles ». */
const SECTIONS = { account: "Double authentification", models: "Relais automatique entre modèles gratuits" };

for (const width of [390, 1440]) for (const [section, text] of Object.entries(SECTIONS)) {
  test(`Réglages « ${section} » draws at ${width} px, without a display error card`, { skip, timeout: 60_000 }, async () => {
    const phone = width === 390;
    const ctx = await browser.newContext({ viewport: { width, height: 844 }, isMobile: phone, hasTouch: phone, locale: "fr-FR" });
    try {
      const page = await ctx.newPage();
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("console", (m) => { if (m.type() === "error" && m.text().startsWith("[display:")) errors.push(m.text().split("\n")[0]); });
      await page.goto(`${base}?dev=gallery&embed=1&test=1&lang=fr&section=app&settings=${section}`, { waitUntil: "networkidle" });
      await page.locator(".app-settings-content").getByText(text, { exact: true }).first().waitFor({ timeout: 15_000 });
      await page.waitForTimeout(300); // a late answer that throws would replace the section now
      assert.equal(await page.locator(".display-error").count(), 0, `no « n'a pas pu s'afficher » card (${errors.join(" | ")})`);
      assert.ok(await page.locator(".app-settings-content").getByText(text, { exact: true }).first().isVisible(), "the section is still drawn");
      assert.deepEqual(errors, []);
    } finally { await ctx.close(); }
  });
}
