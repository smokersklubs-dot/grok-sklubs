// S29: the export is finished. Besides the download, the film can be played where it was made (the same inline,
// range-served view of the bot's library that the chat uses). Real Chromium, phone, dev gallery with a finished job.
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { browserWhy, mustRun } from "./require-env.mjs";

let playwright;
try { playwright = await import("playwright"); } catch { /* optional outside CI */ }
const skip = mustRun("SKLUBOT_REQUIRE_BROWSER", browserWhy(playwright));
// Four original silent H.264 frames (32×24, one second), verified with FFmpeg.
const mp4 = Buffer.from("AAAAIGZ0eXBpc29tAAACAGlzb21pc28yYXZjMW1wNDEAAAMybW9vdgAAAGxtdmhkAAAAAAAAAAAAAAAAAAAD6AAAA+gAAQAAAQAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAAAl10cmFrAAAAXHRraGQAAAADAAAAAAAAAAAAAAABAAAAAAAAA+gAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAACAAAAAYAAAAAAAkZWR0cwAAABxlbHN0AAAAAAAAAAEAAAPoAAAAAAABAAAAAAHVbWRpYQAAACBtZGhkAAAAAAAAAAAAAAAAAABAAAAAQABVxAAAAAAALWhkbHIAAAAAAAAAAHZpZGUAAAAAAAAAAAAAAABWaWRlb0hhbmRsZXIAAAABgG1pbmYAAAAUdm1oZAAAAAEAAAAAAAAAAAAAACRkaW5mAAAAHGRyZWYAAAAAAAAAAQAAAAx1cmwgAAAAAQAAAUBzdGJsAAAAuHN0c2QAAAAAAAAAAQAAAKhhdmMxAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAACAAGABIAAAASAAAAAAAAAABFUxhdmM2MS4xOS4xMDEgbGlieDI2NAAAAAAAAAAAAAAAGP//AAAALmF2Y0MBQsAK/+EAF2dCwAraJflwEQAAAwABAAADAAgPEiagAQAEaM4PyAAAABBwYXNwAAAAAQAAAAEAAAAUYnRydAAAAAAAABRwAAAAAAAAABhzdHRzAAAAAAAAAAEAAAAEAAAQAAAAABRzdHNzAAAAAAAAAAEAAAABAAAAHHN0c2MAAAAAAAAAAQAAAAEAAAAEAAAAAQAAACRzdHN6AAAAAAAAAAAAAAAEAAACcAAAAAoAAAAKAAAACgAAABRzdGNvAAAAAAAAAAEAAANiAAAAYXVkdGEAAABZbWV0YQAAAAAAAAAhaGRscgAAAAAAAAAAbWRpcmFwcGwAAAAAAAAAAAAAAAAsaWxzdAAAACSpdG9vAAAAHGRhdGEAAAABAAAAAExhdmY2MS43LjEwMwAAAAhmcmVlAAAClm1kYXQAAAJTBgX//0/cRem95tlIt5Ys2CDZI+7veDI2NCAtIGNvcmUgMTY0IHIzMTA4IDMxZTE5ZjkgLSBILjI2NC9NUEVHLTQgQVZDIGNvZGVjIC0gQ29weWxlZnQgMjAwMy0yMDIzIC0gaHR0cDovL3d3dy52aWRlb2xhbi5vcmcveDI2NC5odG1sIC0gb3B0aW9uczogY2FiYWM9MCByZWY9MSBkZWJsb2NrPTA6MDowIGFuYWx5c2U9MDowIG1lPWRpYSBzdWJtZT0wIHBzeT0xIHBzeV9yZD0xLjAwOjAuMDAgbWl4ZWRfcmVmPTAgbWVfcmFuZ2U9MTYgY2hyb21hX21lPTEgdHJlbGxpcz0wIDh4OGRjdD0wIGNxbT0wIGRlYWR6b25lPTIxLDExIGZhc3RfcHNraXA9MSBjaHJvbWFfcXBfb2Zmc2V0PTAgdGhyZWFkcz0xIGxvb2thaGVhZF90aHJlYWRzPTEgc2xpY2VkX3RocmVhZHM9MCBucj0wIGRlY2ltYXRlPTEgaW50ZXJsYWNlZD0wIGJsdXJheV9jb21wYXQ9MCBjb25zdHJhaW5lZF9pbnRyYT0wIGJmcmFtZXM9MCB3ZWlnaHRwPTAga2V5aW50PTI1MCBrZXlpbnRfbWluPTQgc2NlbmVjdXQ9MCBpbnRyYV9yZWZyZXNoPTAgcmM9Y3JmIG1idHJlZT0wIGNyZj0yMy4wIHFjb21wPTAuNjAgcXBtaW49MCBxcG1heD02OSBxcHN0ZXA9NCBpcF9yYXRpbz0xLjQwIGFxPTAAgAAAABVliIQ6EYoAAhKRwABCzjgACC5J114AAAAGQZogEKLAAAAABkGaQBCiwAAAAAZBmmAQosA=","base64");

test("finished export: play it in the app, download stays offered", { skip, timeout: 120_000 }, async t => {
  const { createServer } = await import("vite");
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  // Serve the download through the actual local HTTP server: intercepting an attachment response with
  // Playwright's route.fulfill can cancel the browser's download rather than exercise the download path.
  const server = await createServer({ root, logLevel: "error", server: { port: 0, strictPort: false }, plugins: [{
    name: "studio-export-test-download", configureServer(s) { s.middlewares.use((req,res,next) => {
      const u=new URL(req.url??"/","http://localhost");
      if (u.pathname!=="/api/bots/gallery-bot/files/download" || u.searchParams.get("path")!=="files/exports/film.mp4") return next();
      res.writeHead(200,{"content-type":"video/mp4","content-disposition":"attachment; filename=film.mp4","content-length":mp4.length});res.end(mp4);
    }); },
  }] });
  await server.listen();
  const browser = await playwright.chromium.launch({ executablePath: process.env.SKLUBOT_CHROMIUM_EXECUTABLE });
  t.after(async () => { await browser.close(); await server.close(); });
  const base = server.resolvedUrls?.local?.[0] ?? `http://localhost:${server.config.server.port}/`;
  const ctx = await browser.newContext({ ...playwright.devices["iPhone 13"], locale: "fr-FR", acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = [], asked = [];
  page.on("pageerror", e => errors.push(e.message));
  let corrupt = false;
  await page.route("**/api/bots/gallery-bot/files/view**", route => { asked.push(route.request().url()); return route.fulfill({ status: 200, contentType: "video/mp4", headers: { "cache-control": "no-store" }, body: corrupt ? Buffer.alloc(16) : mp4 }); });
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
  assert.deepEqual(asked, [], "no export is requested before the tap");
  const supported = await page.evaluate(() => !!document.createElement("video").canPlayType('video/mp4; codecs="avc1.42C00A"'));
  t.diagnostic(supported ? "H.264 advertised: checking decoded frames" : "H.264 unavailable in this Chromium build: checking download fallback");
  await play.tap();
  const modal = page.getByRole("dialog", { name: /Lire l'export/ });
  await modal.waitFor();
  const video = modal.locator("video.studio-mp4-player");
  const unavailable = modal.getByRole("alert");
  // A media element in the DOM is not proof of playback. Verify actual decoded metadata when the browser
  // advertises the codec, or a clear fallback when the (e.g. open-source Chromium) build lacks H.264.
  if (supported) {
    await video.waitFor();
    await page.waitForFunction(() => { const player=document.querySelector("video.studio-mp4-player");return player?.readyState>=2 && player.videoWidth===32 && player.videoHeight===24; });
    assert.match(await video.getAttribute("src"), /\/api\/bots\/gallery-bot\/files\/view\?path=files%2Fexports%2Ffilm\.mp4$/);
  } else {
    await unavailable.waitFor();
    assert.match(await unavailable.innerText(), /Impossible de lire cet export dans ce navigateur/);
    assert.equal(await video.count(), 0, "no non-playing black video is left behind");
  }
  assert.ok(asked.some(url => /\/api\/bots\/gallery-bot\/files\/view\?path=files%2Fexports%2Ffilm\.mp4$/.test(url)), "the player asked for the actual export");
  const download=modal.getByRole("link",{name:"Télécharger la vidéo"});
  const downloaded=page.waitForEvent("download");await download.tap();assert.deepEqual(await readFile(await (await downloaded).path()),mp4);
  await modal.getByRole("button", { name: "Fermer", exact: true }).click();await modal.waitFor({state:"detached"});
  // A deliberate corrupt-preview response tests error recovery even on browsers with working H.264.
  corrupt=true;const before=asked.length;await play.tap();await modal.waitFor();await unavailable.waitFor();
  assert.match(await unavailable.innerText(), /Impossible de lire cet export dans ce navigateur/);
  assert.ok(asked.length>before);assert.equal(await video.count(),0);assert.ok(await download.isVisible());
  assert.deepEqual(errors, []);
});
