// « Exporter la vidéo » (StudioExportDialog.tsx): « Créer la vidéo » opens one window with the destination, the facts
// that follow from it (size, frame rate, length, weight), the options, and each point to review named with
// « Voir dans la timeline », which moves the playhead there and closes the window. Exporting stays possible.
// Real Chromium, dev gallery (section=studio).
import assert from "node:assert/strict";
import { test } from "node:test";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { mustRun } from "./require-env.mjs";

let playwright;
try { playwright = await import("playwright"); } catch { /* optional outside CI */ }
const skip = mustRun("SKLUBOT_REQUIRE_BROWSER", !playwright && "Playwright is not installed");

async function open(t, device) {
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
  await page.goto(`${base}?dev=gallery&embed=1&section=studio&lang=fr`);
  await page.locator(".studio-timeline-content [data-seg]").first().waitFor({ timeout: 30_000 });
  await page.waitForTimeout(800);
  // The gallery answers the API itself: the export request is recorded where the page sends it.
  await page.evaluate(() => {
    const real = window.fetch;
    window.__exports = [];
    window.fetch = (input, init) => {
      const url = String(typeof input === "string" ? input : input.url);
      if (url.includes("/bots/gallery-bot/studio-mp4") && init?.method === "POST") {
        window.__exports.push(JSON.parse(String(init.body)));
        return Promise.resolve(new Response(JSON.stringify({ id: "job-1", state: "queued", narration: false, language: "fr" }), { headers: { "Content-Type": "application/json" } }));
      }
      return real(input, init);
    };
  });
  const exports = { get length() { return page.evaluate(() => window.__exports.length); } };
  return { page, errors, exports };
}
const dialog = page => page.getByRole("dialog", { name: "Exporter la vidéo" });

test("export window: destination sets the facts, each point to review leads to its moment, export starts", { skip, timeout: 120_000 }, async t => {
  const { page, errors, exports } = await open(t);
  await page.getByRole("button", { name: "Exporter", exact: true }).click();
  const win = dialog(page);
  await win.waitFor();
  assert.match(await win.locator(".studio-export-caption").innerText(), /1080 × 1920/);
  const points = win.locator(".studio-export-review li");
  assert.ok(await points.count() >= 1, "the sample film has points to review");
  assert.match(await win.locator(".studio-export-review h3").innerText(), /à revoir avant d'exporter/);
  const first = await points.first().innerText();
  assert.match(first, /\d\d:\d\d,\d/, "each point says when: " + first);

  await win.getByRole("button", { name: /4:5/ }).click();
  await page.waitForFunction(() => /1080 × 1350/.test(document.querySelector(".studio-export-caption")?.textContent ?? ""));
  await win.getByRole("button", { name: "YouTube", exact: true }).click();
  await page.waitForFunction(() => /1920 × 1080/.test(document.querySelector(".studio-export-caption")?.textContent ?? ""));
  assert.equal(await win.getByRole("button", { name: "YouTube", exact: true }).getAttribute("aria-pressed"), "true");
  assert.match(await win.locator(".studio-export-foot").innerText(), /environ \d+ Mo/);

  // « Voir dans la timeline » moves the playhead to the point and closes the window.
  const before = await page.locator(".studio-transport, .studio-player").first().innerText().catch(() => "");
  const goto = points.locator("button", { hasText: "Voir dans la timeline" }).last();
  if (await goto.count()) {
    await goto.click();
    await win.waitFor({ state: "detached" });
    await page.waitForTimeout(300);
    const after = await page.locator(".studio-transport, .studio-player").first().innerText().catch(() => "");
    assert.notEqual(after, before, "the playhead moved to the point to review");
    await page.getByRole("button", { name: "Exporter", exact: true }).click();
    await win.waitFor();
  }
  const exportButton = win.locator(".studio-export-foot .btn-primary");
  await page.waitForFunction(() => !document.querySelector(".studio-export-foot .btn-primary")?.hasAttribute("disabled"), null, { timeout: 15_000 });
  await exportButton.click();
  await win.waitFor({ state: "detached" });
  await page.waitForTimeout(300);
  assert.equal(await exports.length, 1, "one export was asked for");
  assert.deepEqual(errors, []);
});

test("export window on a phone: fits the screen, 44 px targets", { skip, timeout: 120_000 }, async t => {
  const { page, errors } = await open(t, playwright.devices["iPhone 13"]);
  await page.getByRole("button", { name: "Exporter", exact: true }).tap();
  await dialog(page).waitFor();
  await page.waitForTimeout(400);
  const report = await page.evaluate(() => {
    const box = document.querySelector(".studio-export-frame").getBoundingClientRect(), stage = document.querySelector(".studio-export-stage").getBoundingClientRect();
    return {
      over: document.documentElement.scrollWidth - innerWidth,
      frameInside: box.top >= stage.top - 1 && box.bottom <= stage.bottom + 1 && box.left >= stage.left - 1 && box.right <= stage.right + 1,
      small: [...document.querySelectorAll(".studio-export-dialog button")].map(e => e.getBoundingClientRect())
        .filter(r => r.width && r.height < 43.5).length,
    };
  });
  assert.ok(report.over <= 1, "wider than the screen by " + report.over);
  assert.ok(report.frameInside, "the preview stays inside its box");
  assert.equal(report.small, 0, "every button is at least 44 px high");
  assert.deepEqual(errors, []);
});
