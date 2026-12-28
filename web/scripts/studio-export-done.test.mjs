// S29: the export is finished. Besides the download, the film can be played where it was made (the same inline,
// range-served view of the bot's library that the chat uses). Real Chromium, phone, dev gallery with a finished job.
import assert from "node:assert/strict";
import { test } from "node:test";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { browserWhy, mustRun } from "./require-env.mjs";

let playwright;
try { playwright = await import("playwright"); } catch { /* optional outside CI */ }
const skip = mustRun("SKLUBOT_REQUIRE_BROWSER", browserWhy(playwright));

test("finished export: play it in the app, download stays offered", { skip, timeout: 120_000 }, async t => {
  const { createServer } = await import("vite");
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const server = await createServer({ root, logLevel: "error", server: { port: 0, strictPort: false } });
  await server.listen();
  const browser = await playwright.chromium.launch({ executablePath: process.env.SKLUBOT_CHROMIUM_EXECUTABLE });
  t.after(async () => { await browser.close(); await server.close(); });
  const base = server.resolvedUrls?.local?.[0] ?? `http://localhost:${server.config.server.port}/`;
  const ctx = await browser.newContext({ ...playwright.devices["iPhone 13"] });
  const page = await ctx.newPage();
  const errors = [], asked = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.route("**/api/bots/gallery-bot/files/view**", route => { asked.push(route.request().url()); return route.fulfill({ status: 200, contentType: "video/mp4", body: Buffer.alloc(16) }); });
  await page.goto(`${base}?dev=gallery&embed=1&section=studio&lang=fr&exported=1`);
  await page.locator(".studio-timeline-content [data-seg]").first().waitFor({ timeout: 30_000 });
  const play = page.locator('[data-action="play-export"]');
  await play.waitFor({ timeout: 15_000 });
  await page.getByRole("button",{name:/Lire l'export/}).waitFor({timeout:15_000}); // wait for the real French dictionary, not the initial fallback
  assert.match(await play.innerText(), /Lire l'export/);
  const box = await play.boundingBox();
  assert.ok(box.height >= 43.5, "the play button is a 44 px target: " + box.height);
  assert.equal(await page.locator('a[download][href*="files/download"]').count(), 1, "download is still offered");
  assert.equal(await page.locator("video.studio-mp4-player").count(), 0, "nothing plays before the tap");
  await play.tap();
  const video = page.locator("video.studio-mp4-player");
  await video.waitFor();
  assert.match(await video.getAttribute("src"), /\/api\/bots\/gallery-bot\/files\/view\?path=files%2Fexports%2Ffilm\.mp4$/);
  await page.waitForTimeout(500);
  assert.ok(asked.length >= 1, "the player asked the server for the film");
  assert.deepEqual(errors, []);
});
