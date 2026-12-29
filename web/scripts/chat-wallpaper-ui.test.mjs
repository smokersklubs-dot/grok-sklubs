// The conversation's backdrop, in real Chromium on the dev gallery: the header button opens « Apparence du chat »,
// a picked backdrop shows live behind the dialog, Cancel puts things back, Apply turns the conversation immersive
// (glass header and composer, no opaque column), and on a phone the dialog is a bottom sheet.
import assert from "node:assert/strict";
import { test } from "node:test";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { browserWhy, mustRun } from "./require-env.mjs";

const playwright = await import("playwright").catch(() => null);
const skip = mustRun("SKLUBOT_REQUIRE_BROWSER", browserWhy(playwright));

async function open(t, device, simple = true) {
  const { createServer } = await import("vite");
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const server = await createServer({ root, logLevel: "error", server: { port: 0, strictPort: false } });
  await server.listen();
  const browser = await playwright.chromium.launch({ executablePath: process.env.SKLUBOT_CHROMIUM_EXECUTABLE });
  t.after(async () => { await browser.close(); await server.close(); });
  const base = server.resolvedUrls?.local?.[0] ?? `http://localhost:${server.config.server.port}/`;
  const page = await (await browser.newContext({ ...(device ?? { viewport: { width: 1440, height: 900 } }), locale: "fr-FR" })).newPage();
  if (!simple) await page.addInitScript(() => { if (window === window.top) localStorage.setItem("sklubot.simpleMode", "0"); });
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.goto(`${base}?dev=gallery&embed=1&section=chat&test=1&lang=fr`, { waitUntil: "networkidle" });
  await page.locator(".main.chat .chat-head").waitFor({ timeout: 30_000 });
  await page.locator(".main.chat .chat-actions").waitFor({ timeout: 15_000 });
  assert.equal(await page.locator(".main.chat .chat-wallpaper-btn").isVisible(), !simple, "Simple mode moves wallpaper into the companion menu");
  return { page, errors };
}
// In Simple mode the companion's visible menu is the supported entry point; no forced click of the hidden shortcut.
async function openPicker(page, simple = true) {
  if (simple) {
    await page.locator(".main.chat .chat-actions").click();
    await page.getByRole("menuitem", { name: "Apparence du chat", exact: true }).click();
  } else {
    await page.locator(".main.chat .chat-wallpaper-btn").click();
  }
  await page.locator(".xfield-wallpaper-modal").waitFor({ state: "visible" });
}
// Waits for the conversation to be (or stop being) immersive, then returns 1 or 0.
const immersive = async (page, want) => {
  if (want !== undefined) await page.waitForFunction(w => !!document.querySelector(".main.chat.has-wallpaper") === w, want === 1, { timeout: 5000 }).catch(() => {});
  return page.locator(".main.chat.has-wallpaper").count();
};

for (const simple of [true, false]) test(`desktop: live preview, cancel, then apply makes the conversation immersive${simple ? "" : " (complete mode)"}`, { skip, timeout: 120_000 }, async t => {
  const { page, errors } = await open(t, undefined, simple);
  assert.equal(await immersive(page), 0, "no backdrop at first");
  await openPicker(page, simple);
  await page.locator(".wallpaper-tile").nth(3).click();
  assert.equal(await immersive(page, 1), 1, "the picked backdrop shows live behind the dialog");
  assert.equal(await page.locator(".wallpaper-tile").nth(3).getAttribute("aria-checked"), "true");
  await page.locator(".wallpaper-actions .btn").first().click(); // Cancel
  assert.equal(await immersive(page, 0), 0, "Cancel puts the conversation back as it was");

  await openPicker(page, simple);
  await page.locator(".wallpaper-tile").nth(3).click();
  await page.locator(".wallpaper-segment button").nth(1).click(); // animated
  await page.locator(".wallpaper-actions .btn-primary").click();
  assert.equal(await immersive(page, 1), 1);
  assert.equal(await page.locator(".chat-wallpaper-layer").getAttribute("data-asset"), "dark");
  const look = await page.evaluate(() => {
    const head = getComputedStyle(document.querySelector(".main.chat .chat-head"));
    const column = getComputedStyle(document.querySelector(".main.chat .transcript-inner"));
    return { headBlur: head.backdropFilter || head.webkitBackdropFilter, column: column.backgroundColor };
  });
  assert.match(look.headBlur, /blur/, "the header floats on frosted glass");
  assert.equal(look.column, "rgba(0, 0, 0, 0)", "no opaque column over the backdrop");
  assert.equal(await page.locator(".main.chat .chat-wallpaper-btn").getAttribute("class").then(c => /is-active/.test(c)), true, "the shortcut retains the active state, visible in complete mode");

  // « Aucun » turns it off again.
  await openPicker(page, simple);
  await page.locator(".wallpaper-tile").nth(0).click();
  await page.locator(".wallpaper-actions .btn-primary").click();
  assert.equal(await immersive(page, 0), 0);
  assert.deepEqual(errors, []);
});

test("phone: the picker is a bottom sheet with 44 px controls", { skip, timeout: 120_000 }, async t => {
  const { page, errors } = await open(t, playwright.devices["iPhone 13"]);
  await openPicker(page);
  await page.locator(".wallpaper-tile").nth(1).click();
  const sheet = await page.locator(".xfield-wallpaper-modal").boundingBox();
  const viewport = page.viewportSize();
  assert.ok(Math.abs(sheet.y + sheet.height - viewport.height) < 2, "the sheet sits on the bottom edge");
  assert.ok(Math.abs(sheet.width - viewport.width) < 2, "the sheet spans the width");
  const small = await page.locator(".wallpaper-segment button, .wallpaper-scope button, .wallpaper-actions .btn")
    .evaluateAll(els => els.map(e => e.getBoundingClientRect().height).filter(h => h < 43.5).length);
  assert.equal(small, 0);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
  assert.deepEqual(errors, []);
});
