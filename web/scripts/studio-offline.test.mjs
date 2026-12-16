// S30: the connection is lost while editing. The montage stays in the editor with a note saying so; the failed save is
// not shown as an error to fix; when the network is back, the editor saves by itself (no tap) and the note goes.
// Real Chromium on a phone (dev gallery, section=studio): its fake backend refuses saves while navigator.onLine is false.
import assert from "node:assert/strict";
import { test } from "node:test";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { mustRun } from "./require-env.mjs";

let playwright;
try { playwright = await import("playwright"); } catch { /* optional outside CI */ }
const skip = mustRun("SKLUBOT_REQUIRE_BROWSER", !playwright && "Playwright is not installed");

test("offline while editing: note shown, nothing lost, saved again when the network returns", { skip, timeout: 120_000 }, async t => {
  const { createServer } = await import("vite");
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const server = await createServer({ root, logLevel: "error", server: { port: 0, strictPort: false } });
  await server.listen();
  const browser = await playwright.chromium.launch({ executablePath: process.env.SKLUBOT_CHROMIUM_EXECUTABLE });
  t.after(async () => { await browser.close(); await server.close(); });
  const base = server.resolvedUrls?.local?.[0] ?? `http://localhost:${server.config.server.port}/`;
  const ctx = await browser.newContext({ ...playwright.devices["iPhone 13"] });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.goto(`${base}?dev=gallery&embed=1&section=studio&lang=fr`);
  await page.locator(".studio-timeline-content [data-seg]").first().waitFor({ timeout: 30_000 });
  assert.equal(await page.locator("[data-offline]").count(), 0, "no note while online");

  await ctx.setOffline(true);
  await page.locator("[data-offline]").waitFor();
  assert.match(await page.locator("[data-offline]").innerText(), /Hors connexion/);

  // An edit while offline: the shot is cut. The save fails; the cut stays.
  const shots = page.locator('.studio-lane[aria-label="Vidéo"] [data-seg]');
  const before = await shots.count();
  // 1.5 s into the first shot (the tracks scroll under the centre playhead), then a tap on that shot.
  await page.locator(".studio-timeline-scroll").evaluate(el => {
    el.scrollLeft = el.querySelector(".studio-timeline-content").getBoundingClientRect().width * 1.5 / 13;
  });
  await page.waitForFunction(() => /^0:01/.test(document.querySelector(".studio-timecode b")?.textContent ?? ""));
  const first = await shots.first().boundingBox();
  await page.touchscreen.tap(first.x + first.width - 8, first.y + first.height / 2);
  await page.locator(".studio-phone-bar.is-context").waitFor();
  await page.locator('[data-action="split"]').tap();
  await page.waitForFunction(n => document.querySelectorAll('.studio-lane[aria-label="Vidéo"] [data-seg]').length === n + 1, before);
  await page.waitForFunction(() => document.querySelector(".studio-save-state")?.classList.contains("is-error"), null, { timeout: 15_000 });
  const savesOffline = await page.evaluate(() => window.__studioSaves.length);
  assert.equal(await page.locator(".studio-save-retry").count() > 0, true, "the retry button is still offered");
  assert.equal(await shots.count(), before + 1, "the cut is still there");

  // The network is back: saved by itself, with the cut, and the note is gone.
  await ctx.setOffline(false);
  await page.waitForFunction(() => document.querySelector(".studio-save-state")?.classList.contains("is-saved"), null, { timeout: 15_000 });
  assert.equal(await page.locator("[data-offline]").count(), 0, "the note goes with the network");
  const after = await page.evaluate(() => window.__studioSaves.length);
  assert.ok(after > savesOffline, "a save was sent once the network was back");
  assert.deepEqual(errors, []);
});
