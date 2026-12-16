// Gesture feedback on the timeline (the maquette's « Gestes sur la timeline »): while an item is dragged its former
// place stays dashed and the gap shows; near a cut a blue line says what it snapped to; trimming shows the new length;
// a transition dragged from the shot panel lights the cut it will land on and is set there on drop; the cutter's line
// says where it cuts. Everything goes away when the mouse is let go. Real Chromium, desktop, dev gallery.
import assert from "node:assert/strict";
import { test } from "node:test";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { mustRun } from "./require-env.mjs";

let playwright;
try { playwright = await import("playwright"); } catch { /* optional outside CI */ }
const skip = mustRun("SKLUBOT_REQUIRE_BROWSER", !playwright && "Playwright is not installed");

test("timeline gestures show what will happen before the mouse is let go", { skip, timeout: 120_000 }, async t => {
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
  const texts = loc => page.locator(loc).allInnerTexts();

  // 1. Move a sound: lifted, its former place dashed, the gap shown above its track.
  const caption = page.locator('.studio-lane[data-lane="vagues"] .studio-seg-body').first();
  let box = await caption.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(box.x + box.width / 2 + i * 10, box.y + box.height / 2);
  assert.equal(await page.locator(".studio-seg.is-dragging").count(), 1, "the dragged item lifts");
  assert.equal(await page.locator('.studio-lane[data-lane="vagues"] .studio-seg-origin').count(), 1, "its former place stays dashed");
  assert.match((await texts(".studio-drag-tip"))[0], /^\+\d+,\d s$/);
  // 2. Bring its start near the cut at 0:03 (shot 2): the blue line says it snapped there.
  const cut = await page.locator('.studio-lane[data-lane="shots"] .studio-seg').nth(1).boundingBox();
  const grab = box.width / 2;
  await page.mouse.move(cut.x + grab + 3, box.y + box.height / 2, { steps: 4 });
  assert.match((await texts(".studio-snap-line"))[0] ?? "", /^Aimanté à 0:03/);
  await page.mouse.up();
  assert.equal(await page.locator(".studio-seg-origin, .studio-snap-line, .studio-drag-tip").count(), 0, "all feedback goes away on release");

  // 3. Trim the selected subtitle: the new length follows the mouse.
  await page.locator('.studio-lane[data-lane="captions"] .studio-seg-body').first().click();
  const selected = page.locator('.studio-lane[data-lane="captions"] .studio-seg.is-selected');
  await selected.waitFor();
  const end = await selected.locator(".studio-seg-edge.is-end").boundingBox();
  await page.mouse.move(end.x + end.width / 2, end.y + end.height / 2);
  await page.mouse.down();
  await page.mouse.move(end.x + end.width / 2 - 30, end.y + end.height / 2, { steps: 4 });
  assert.match((await texts(".studio-drag-tip"))[0], /^Durée \d+,\d s$/);
  await page.mouse.up();

  // 4. Drag a transition from the shot panel onto the cut before shot 3: the cut lights up, the transition is set.
  await page.locator('.studio-lane[data-lane="shots"] .studio-seg-body').nth(2).click();
  const chip = page.locator('[data-group="transition"] .studio-chip[data-preset="fade-black"]');
  await chip.waitFor();
  const target = await page.locator('.studio-lane[data-lane="shots"] .studio-seg').nth(3).boundingBox();
  const data = await page.evaluateHandle(() => new DataTransfer());
  await chip.dispatchEvent("dragstart", { dataTransfer: data });
  const lane = page.locator('.studio-timeline-content');
  await lane.dispatchEvent("dragover", { dataTransfer: data, clientX: target.x + 4, clientY: target.y + target.height / 2 });
  await page.locator(".studio-junction").waitFor();
  assert.match((await texts(".studio-drag-tip"))[0], /Déposer la transition ici/);
  await lane.dispatchEvent("drop", { dataTransfer: data, clientX: target.x + 4, clientY: target.y + target.height / 2 });
  await page.waitForTimeout(200);
  assert.equal(await page.locator(".studio-junction").count(), 0);
  assert.equal(await page.locator('[data-group="transition"] .studio-chip[data-preset="fade-black"]').getAttribute("aria-checked"), "true",
    "shot 4 now enters with the dropped transition (and is selected)");

  // 5. The cutter's line says where it cuts.
  await page.keyboard.press("c");
  const shot = await page.locator('.studio-lane[data-lane="shots"] .studio-seg-body').nth(1).boundingBox();
  await page.mouse.move(shot.x + shot.width / 2, shot.y + shot.height / 2);
  assert.match((await texts(".studio-razor-guide .studio-drag-tip"))[0] ?? "", /^Couper ici · 0:0\d/);
  assert.deepEqual(errors, []);
});
