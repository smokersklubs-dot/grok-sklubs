// F9 of the studio (docs/STUDIO-VIDEO.md): « Images d'illustration » in the real editor (dev gallery `stock=1`).
// Without a key the card explains how to add one and the owner's own pictures are still offered; with a key, a stock
// clip is placed over the speech as a silent layer, its credit recorded and shown, ready to copy.
import assert from "node:assert/strict";
import { test } from "node:test";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { mustRun } from "./require-env.mjs";

let chromium = null;
try { ({ chromium } = await import("playwright")); } catch { /* not installed */ }

test("cutaways: no-key card, own picture first, stock clip placed silently with its credit", {
  skip: mustRun("SKLUBOT_REQUIRE_BROWSER", !chromium && "Playwright is not installed"), timeout: 120_000,
}, async (t) => {
  const { createServer } = await import("vite");
  const server = await createServer({ root: join(dirname(fileURLToPath(import.meta.url)), ".."), logLevel: "error", server: { port: 0, strictPort: false } });
  await server.listen();
  const browser = await chromium.launch({ executablePath: process.env.SKLUBOT_CHROMIUM_EXECUTABLE });
  t.after(async () => { await browser.close(); await server.close(); });
  const base = server.resolvedUrls?.local?.[0] ?? `http://localhost:${server.config.server.port}/`;
  const errors = [];
  const open = async (key) => {
    const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
    page.on("pageerror", e => errors.push(e.message));
    await page.goto(`${base}?dev=gallery&embed=1&section=studio&lang=fr&stock=1${key ? "&stockkey=1" : ""}&tab=film`);
    await page.getByRole("group", { name: "Images d’illustration" }).waitFor({ timeout: 30_000 });
    return page;
  };
  const last = (page) => page.evaluate(() => window.__studioSaves.at(-1)?.story);

  // No key: the card is open and says where to get one; searching still offers the owner's own picture.
  const page = await open(false);
  const panel = page.getByRole("group", { name: "Images d’illustration" });
  await panel.getByText("Ajouter une clé gratuite pour chercher des images").waitFor();
  assert.ok(await panel.locator("details.studio-stock-keys").evaluate(d => d.open), "the key card is open when there is no key");
  await panel.getByRole("link", { name: "Obtenir une clé Pexels" }).waitFor();
  await panel.getByText("Ana Lima sur Pexels").waitFor();
  await panel.getByRole("button", { name: "Chercher", exact: true }).click();
  await panel.getByText("Sans clé, pas de recherche sur : Pexels, Pixabay.").waitFor();
  await panel.getByRole("button", { name: /Ta vidéo/ }).click();
  await page.waitForFunction(() => window.__studioSaves.at(-1)?.story.cutaways?.[1]?.clip, null, { timeout: 15_000 });
  let story = await last(page);
  const own = story.clips.find(c => c.id === story.cutaways[1].clip);
  assert.equal(own.path, "uploads/ville.jpg");
  assert.equal(own.kind, "visual", "a picture layer: never heard, the voice goes on");
  assert.equal(story.credits.length, 1, "the owner's own picture needs no credit");

  // With a key: a stock clip replaces it, credited; the credits are shown and can be copied.
  const keyed = await open(true);
  const panel2 = keyed.getByRole("group", { name: "Images d’illustration" });
  assert.ok(!(await panel2.locator("details.studio-stock-keys").evaluate(d => d.open)), "the key card stays closed when a key exists");
  await panel2.getByRole("button", { name: "Chercher", exact: true }).click();
  await panel2.getByRole("button", { name: "Choisir le plan de Marc Dupuis sur Pexels" }).click();
  await keyed.waitForFunction(() => window.__studioSaves.at(-1)?.story.credits?.length === 2, null, { timeout: 15_000 });
  story = await last(keyed);
  const stock = story.clips.find(c => c.id === story.cutaways[1].clip);
  assert.equal(stock.path, "uploads/stock-pexels-2001.jpg");
  assert.deepEqual(story.credits.map(c => c.author).sort(), ["Ana Lima", "Marc Dupuis"]);
  await panel2.getByText(/Marc Dupuis sur Pexels/).waitFor();
  // Small in a corner, then removed again: the credit of the clip no longer used goes with it.
  await panel2.getByRole("button", { name: "En petit" }).nth(1).click();
  await keyed.waitForFunction(() => { const s = window.__studioSaves.at(-1)?.story; return s?.cutaways?.[1]?.pip; }, null, { timeout: 15_000 });
  await panel2.getByRole("button", { name: "Retirer l’image" }).nth(1).click();
  await keyed.waitForFunction(() => { const s = window.__studioSaves.at(-1)?.story; return s && !s.cutaways[1].clip && s.credits.length === 1; }, null, { timeout: 15_000 });
  assert.deepEqual(errors, []);
});

// F12: the pacing of a reference video (numbers only) gives the film's still shots its rhythm, as one undoable change.
test("reference video: its pace is read in the background and applied to the still shots", {
  skip: mustRun("SKLUBOT_REQUIRE_BROWSER", !chromium && "Playwright is not installed"), timeout: 120_000,
}, async (t) => {
  const { createServer } = await import("vite");
  const server = await createServer({ root: join(dirname(fileURLToPath(import.meta.url)), ".."), logLevel: "error", server: { port: 0, strictPort: false } });
  await server.listen();
  const browser = await chromium.launch({ executablePath: process.env.SKLUBOT_CHROMIUM_EXECUTABLE });
  t.after(async () => { await browser.close(); await server.close(); });
  const base = server.resolvedUrls?.local?.[0] ?? `http://localhost:${server.config.server.port}/`;
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.goto(`${base}?dev=gallery&embed=1&section=studio&lang=fr&stock=1&tab=film`);
  const summary = page.getByText("Partir d’une vidéo de référence");
  await summary.waitFor({ timeout: 30_000 });
  await summary.click();
  await page.getByLabel("Vidéo de référence").selectOption("uploads/reference.mp4");
  await page.getByRole("button", { name: "Lire le rythme" }).click();
  await page.getByText("Rythme mesuré").waitFor({ timeout: 15_000 });
  await page.getByText("14 plans en 24 s, environ 1,7 s chacun").waitFor();
  await page.getByText("Rien n’est copié : ni images, ni mots, ni son. Seulement le rythme.").waitFor();
  const before = await page.evaluate(() => window.__studioSaves.length);
  await page.getByRole("button", { name: "Appliquer à mes images" }).first().click();
  await page.waitForFunction(n => window.__studioSaves.length > n && window.__studioSaves.at(-1).story.pace, before, { timeout: 15_000 });
  const story = await page.evaluate(() => window.__studioSaves.at(-1).story);
  assert.equal(story.pace.shots, 14);
  assert.equal(story.scenes[0].seconds, 0.9, "the first still shot takes the hook length");
  assert.equal(JSON.stringify(story.pace).includes("reference"), false, "no file name, only numbers");
  await page.getByText("Rythme gardé comme repère").waitFor();
  assert.deepEqual(errors, []);
});
