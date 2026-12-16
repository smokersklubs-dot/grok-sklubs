// The colour grade panel on a phone (dev gallery, section=studio): curves, hue bands, wheels and a .cube LUT file, in real
// Chromium. Checks what is saved in the draft and that the preview really changes.
import assert from "node:assert/strict";
import { test } from "node:test";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { mustRun } from "./require-env.mjs";

let playwright;
try { playwright = await import("playwright"); } catch { /* optional outside CI */ }
const skip = mustRun("SKLUBOT_REQUIRE_BROWSER", !playwright && "Playwright is not installed");

async function open(t) {
  const { createServer } = await import("vite");
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const server = await createServer({ root, logLevel: "error", server: { port: 0, strictPort: false } });
  await server.listen();
  const browser = await playwright.chromium.launch({ executablePath: process.env.SKLUBOT_CHROMIUM_EXECUTABLE });
  t.after(async () => { await browser.close(); await server.close(); });
  const base = server.resolvedUrls?.local?.[0] ?? `http://localhost:${server.config.server.port}/`;
  const page = await (await browser.newContext({ ...playwright.devices["iPhone 13"] })).newPage();
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.goto(`${base}?dev=gallery&embed=1&section=studio&lang=fr`);
  await page.locator(".studio-timeline-content [data-seg]").first().waitFor({ timeout: 30_000 });
  await page.locator('.studio-phone-bar [data-action="effects"]').click();
  // The effects sheet opens on the gallery: a card adds its effect at once.
  await page.locator(".studio-gfx-card", { hasText: "Étalonnage" }).click();
  await page.locator(".studio-grade").waitFor();
  const grade = () => page.evaluate(() => window.__studioSaves.at(-1)?.story?.effects?.[0]?.grade);
  const mean = () => page.evaluate(() => {
    const c = document.querySelector(".studio-viewer canvas"), d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; let s = 0;
    for (let i = 0; i < d.length; i += 4) s += d[i] + d[i + 1] + d[i + 2];
    return s / (d.length / 4 * 3);
  });
  return { page, errors, grade, mean };
}
const tab = (page, name) => page.getByRole("tab", { name }).click();

test("curves: tap the line to add a point, drag it, the preview follows; reset removes the curve", { skip, timeout: 120_000 }, async t => {
  const { page, errors, grade, mean } = await open(t);
  const before = await mean();
  await tab(page, "Courbes");
  await page.locator(".studio-curve-box").scrollIntoViewIfNeeded();
  const box = await page.locator(".studio-curve-box").boundingBox();
  // A tap at the middle of the diagonal adds a point; dragging it up lifts the picture.
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForFunction(() => window.__studioSaves.at(-1)?.story?.effects?.[0]?.grade?.curves?.master?.length === 3);
  const at = await page.locator(".studio-curve-hit").nth(1).boundingBox();
  await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
  await page.mouse.down();
  await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2 - box.height * 0.25, { steps: 6 });
  await page.mouse.up();
  await page.waitForFunction(() => { const c = window.__studioSaves.at(-1)?.story?.effects?.[0]?.grade?.curves?.master; return c?.length === 3 && c[1][1] > 0.7; });
  await page.waitForFunction(b => {
    const c = document.querySelector(".studio-viewer canvas"), d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; let s = 0;
    for (let i = 0; i < d.length; i += 4) s += d[i] + d[i + 1] + d[i + 2];
    return s / (d.length / 4 * 3) > b + 2;
  }, before, { timeout: 10_000 });
  // The keyboard moves the focused point too.
  await page.locator(".studio-curve-point").nth(1).focus();
  await page.keyboard.press("ArrowDown");
  await page.getByRole("button", { name: "Réinitialiser" }).click();
  await page.waitForFunction(() => window.__studioSaves.at(-1)?.story?.effects?.[0]?.grade?.curves === undefined);
  assert.deepEqual(errors, []);
  assert.equal(await grade().then(g => g?.curves), undefined);
});

test("hue bands and wheels save their sliders", { skip, timeout: 120_000 }, async t => {
  const { page, errors, grade } = await open(t);
  await tab(page, "Teintes");
  await page.getByRole("button", { name: "Bleus", exact: true }).click();
  await page.locator("label", { hasText: /Bleus · Saturation/ }).locator("input").fill("0.5");
  await page.waitForFunction(() => window.__studioSaves.at(-1)?.story?.effects?.[0]?.grade?.hsl?.blue?.s === 0.5);
  await tab(page, "Roues");
  await page.locator(".studio-grade-wheel", { hasText: "Tons sombres" }).locator("label", { hasText: /^Rouge/ }).locator("input").fill("0.4");
  await page.waitForFunction(() => window.__studioSaves.at(-1)?.story?.effects?.[0]?.grade?.wheels?.lift?.r === 0.4);
  assert.deepEqual(Object.keys(await grade()).sort(), ["hsl", "wheels"]);
  assert.deepEqual(errors, []);
});

test("LUT: a .cube file is read in the editor, stored in the project, dosed and removed; a bad file says so", { skip, timeout: 120_000 }, async t => {
  const { page, errors, grade, mean } = await open(t);
  const before = await mean();
  await tab(page, "LUT");
  const lines = ['TITLE "Négatif"', "LUT_3D_SIZE 2"];
  for (const b of [0, 1]) for (const g of [0, 1]) for (const r of [0, 1]) lines.push(`${1 - r} ${1 - g} ${1 - b}`);
  await page.locator('.studio-grade input[type=file]').setInputFiles({ name: "negatif.cube", mimeType: "text/plain", buffer: Buffer.from(lines.join("\n")) });
  await page.waitForFunction(() => window.__studioSaves.at(-1)?.story?.effects?.[0]?.grade?.lut?.size === 17);
  const lut = (await grade()).lut;
  assert.equal(lut.name, "Négatif");
  assert.equal(lut.data.length, Math.ceil(17 ** 3 * 3 / 3) * 4);
  await page.waitForFunction(b => {
    const c = document.querySelector(".studio-viewer canvas"), d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; let s = 0;
    for (let i = 0; i < d.length; i += 4) s += d[i] + d[i + 1] + d[i + 2];
    return Math.abs(s / (d.length / 4 * 3) - b) > 10;
  }, before, { timeout: 10_000 });
  await page.locator("label", { hasText: "Dosage de la LUT" }).locator("input").fill("0.5");
  await page.waitForFunction(() => window.__studioSaves.at(-1)?.story?.effects?.[0]?.grade?.lut?.amount === 0.5);
  await page.getByRole("button", { name: "Retirer la LUT" }).click();
  await page.waitForFunction(() => !window.__studioSaves.at(-1)?.story?.effects?.[0]?.grade?.lut);
  await page.locator('.studio-grade input[type=file]').setInputFiles({ name: "casse.cube", mimeType: "text/plain", buffer: Buffer.from("LUT_3D_SIZE 2\n0 0 0") });
  await page.getByRole("alert").filter({ hasText: "illisible" }).waitFor();
  assert.deepEqual(errors, []);
});
