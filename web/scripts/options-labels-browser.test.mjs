// Exercise the real Applications component with local gallery data and no provider calls.
import assert from "node:assert/strict";
import { test } from "node:test";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { mustRun } from "./require-env.mjs";

let playwright;
try { playwright = await import("playwright"); } catch { /* optional outside CI */ }
const skip = mustRun("SKLUBOT_REQUIRE_BROWSER", !playwright && "Playwright is not installed");

test("Applications: compact defaults, readable labels and the complete filtered catalogue on desktop and phone", { skip, timeout: 180_000 }, async t => {
  const { createServer } = await import("vite");
  const server = await createServer({ root: join(dirname(fileURLToPath(import.meta.url)), ".."), logLevel: "error", server: { port: 0 } });
  await server.listen();
  let browser;
  t.after(async () => { await browser?.close(); await server.close(); });
  browser = await playwright.chromium.launch({ executablePath: process.env.SKLUBOT_CHROMIUM_EXECUTABLE });
  const base = server.resolvedUrls.local[0];
  for (const [locale, device] of [["fr", { viewport: { width: 1440, height: 900 } }], ["ar", playwright.devices["iPhone 13"]]]) {
    const ctx = await browser.newContext({ ...device, locale: locale === "fr" ? "fr-FR" : "ar" });
    const page = await ctx.newPage();
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      if (url.pathname === "/api/favicon") return route.fulfill({ status: 204 });
      return url.origin === new URL(base).origin || url.protocol === "data:" ? route.continue() : route.abort();
    });
    await page.goto(base + "?dev=gallery&embed=1&section=app&mock=xfield&view=apps&lang=fr&ui=" + locale);
    const tabs = page.locator(".apps-market-tabs");
    const shop = tabs.getByRole("button", { name: locale === "fr" ? /Boutique d’applications/ : /متجر التطبيقات/ });
    const mine = tabs.getByRole("button", { name: locale === "fr" ? /Mes applications/ : /تطبيقاتي/ });
    await shop.waitFor({ timeout: 60000 });
    await page.waitForFunction(lang => document.documentElement.lang === lang, locale);
    assert.equal(await shop.getAttribute("aria-pressed"), "true", "shop is the initial tab");
    assert.equal(await mine.getAttribute("aria-pressed"), "false");
    await mine.click();
    assert.equal(await mine.getAttribute("aria-pressed"), "true", "the existing full catalogue is still reachable from My applications");
    const section = page.locator('[data-xf-section="apps-options"]');
    const rows = section.locator(".option-row");
    await rows.first().waitFor({ timeout: 60000 });
    await page.waitForFunction(lang => document.documentElement.lang === lang, locale);
    assert.equal(await rows.count(), 6, "compact default");
    assert.ok((await rows.locator(".option-name").allTextContents()).every(x => x.trim() && !/opt\.[A-Z]+[0-9]+/.test(x)));
    assert.equal(await section.locator(".option-meta .muted").count(), 0, "no technical references");
    const full = section.locator("button.xf-link");
    await full.click();
    assert.equal(await rows.count(), 142, "complete catalogue remains reachable");
    const labels = await rows.locator(".option-name").allTextContents();
    assert.equal(labels.filter(x => !x.trim() || /opt\.[A-Z]+[0-9]+/.test(x)).length, 0);
    assert.ok(labels.includes(locale === "fr" ? "Génération d’images" : "إنشاء الصور"), "actual locale label");
    assert.ok(await rows.locator(".status-chip").count() === 142, "all states remain visible");
    await full.click();
    assert.equal(await rows.count(), 6);
    await section.locator(".xf-filter-pills button").nth(1).click();
    assert.equal(await section.locator(".xf-filter-pills button").nth(1).getAttribute("aria-pressed"), "true");
    assert.ok(await rows.count() <= 6, "filter keeps compact list");
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, locale + " no horizontal overflow");
    await ctx.close();
  }
});
