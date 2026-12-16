// « Raccourcis clavier » (StudioShortcuts.tsx): « ? » opens three columns (Lecture, Montage, Général) that list Q and W,
// and Q / W really trim the selected item's start / end to the playhead. Real Chromium, desktop, dev gallery.
import assert from "node:assert/strict";
import { test } from "node:test";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { mustRun } from "./require-env.mjs";

let playwright;
try { playwright = await import("playwright"); } catch { /* optional outside CI */ }
const skip = mustRun("SKLUBOT_REQUIRE_BROWSER", !playwright && "Playwright is not installed");

test("shortcuts help in three columns; Q and W trim to the playhead", { skip, timeout: 120_000 }, async t => {
  const { createServer } = await import("vite");
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const server = await createServer({ root, logLevel: "error", server: { port: 0, strictPort: false } });
  await server.listen();
  const browser = await playwright.chromium.launch({ executablePath: process.env.SKLUBOT_CHROMIUM_EXECUTABLE });
  t.after(async () => { await browser.close(); await server.close(); });
  const base = server.resolvedUrls?.local?.[0] ?? `http://localhost:${server.config.server.port}/`;
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.goto(`${base}?dev=gallery&embed=1&section=studio&lang=fr`);
  await page.locator(".studio-timeline-content [data-seg]").first().waitFor({ timeout: 30_000 });
  await page.waitForTimeout(800);

  await page.keyboard.press("Shift+?");
  const help = page.getByRole("dialog", { name: "Raccourcis clavier" });
  await help.waitFor();
  assert.deepEqual(await help.locator("h4").allInnerTexts(), ["Lecture", "Montage", "Général"]);
  assert.match(await help.locator(".studio-help-lead").innerText(), /Appuie sur\s*\?\s*pour ouvrir ou fermer cette aide/);
  const rows = (await help.locator("dl > div").allInnerTexts()).map(r => r.replace(/\s+/g, " "));
  assert.ok(rows.some(r => /^Rogner le début jusqu'à la tête de lecture Q$/.test(r)), rows.join(" | "));
  assert.ok(rows.some(r => /^Rogner la fin jusqu'à la tête de lecture W$/.test(r)));
  await page.keyboard.press("Escape");
  await help.waitFor({ state: "detached" });

  // Select the « Vagues » sound (0:00.5 → 0:06), put the playhead at 0:02, press Q: it now starts at the playhead.
  const sound = page.locator('.studio-lane[data-lane="vagues"] .studio-seg-body').first();
  const label = () => sound.getAttribute("aria-label");
  const before = await label();
  await sound.click();
  await page.keyboard.press("Home");
  await page.keyboard.press("Shift+ArrowRight");
  await page.keyboard.press("Shift+ArrowRight");
  await page.keyboard.press("q");
  await page.waitForFunction(was => document.querySelector('.studio-lane[data-lane="vagues"] .studio-seg-body')?.getAttribute("aria-label") !== was, before);
  assert.match(await label(), /· 0:02(\.0)? –/, "Q trimmed the start to the playhead: " + await label());
  // Two seconds later, W: it now ends at the playhead.
  await page.keyboard.press("Shift+ArrowRight");
  await page.keyboard.press("Shift+ArrowRight");
  const mid = await label();
  await page.keyboard.press("w");
  await page.waitForFunction(was => document.querySelector('.studio-lane[data-lane="vagues"] .studio-seg-body')?.getAttribute("aria-label") !== was, mid);
  assert.match(await label(), /– 0:04(\.0)?$/, "W trimmed the end to the playhead: " + await label());
  assert.deepEqual(errors, []);
});
