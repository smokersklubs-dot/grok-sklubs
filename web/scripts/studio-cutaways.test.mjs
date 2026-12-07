// F9 of the studio (docs/STUDIO-VIDEO.md): « Plans de coupe » in the real editor (dev gallery `cutaways=1`). The owner's
// own files are offered for a moment, the one named like the description first; the chosen picture is placed over
// the speech as a silent layer, can go small in a corner and be removed again. F12: a reference video's pacing.
import assert from "node:assert/strict";
import { test } from "node:test";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { mustRun } from "./require-env.mjs";

let chromium = null;
try { ({ chromium } = await import("playwright")); } catch { /* not installed */ }

test("cutaways: the owner's own files offered, the matching one first, placed silently, small, then removed", {
  skip: mustRun("SKLUBOT_REQUIRE_BROWSER", !chromium && "Playwright is not installed"), timeout: 120_000,
}, async (t) => {
  const { createServer } = await import("vite");
  const server = await createServer({ root: join(dirname(fileURLToPath(import.meta.url)), ".."), logLevel: "error", server: { port: 0, strictPort: false } });
  await server.listen();
  const browser = await chromium.launch({ executablePath: process.env.SKLUBOT_CHROMIUM_EXECUTABLE });
  t.after(async () => { await browser.close(); await server.close(); });
  const base = server.resolvedUrls?.local?.[0] ?? `http://localhost:${server.config.server.port}/`;
  const errors = [];
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  page.on("pageerror", e => errors.push(e.message));
  await page.goto(`${base}?dev=gallery&embed=1&section=studio&lang=fr&cutaways=1&tab=film`);
  const panel = page.getByRole("group", { name: "Plans de coupe" });
  await panel.waitFor({ timeout: 60_000 });
  const last = () => page.evaluate(() => window.__studioSaves.at(-1)?.story);
  const text = await panel.innerText();
  assert.doesNotMatch(text, /banque|clé|crédit|pexels|pixabay/i, "nothing but the owner's own files");
  await panel.getByText("On entend : « Le montage s’est fait tout seul. »").waitFor();

  // The second moment: « La ville la nuit » offers ville.jpg first, then the other files.
  await panel.getByRole("button", { name: "Choisir dans mes fichiers" }).click();
  const tiles = panel.locator(".studio-cutaways-choice");
  await tiles.first().waitFor();
  assert.equal(await tiles.first().getAttribute("aria-label"), "Placer ville.jpg");
  assert.equal(await tiles.count(), 4);
  await panel.getByLabel("Filtrer mes fichiers par nom").fill("zzz");
  await panel.getByText("Aucun fichier ne porte ce nom. Efface le filtre pour tout voir.").waitFor();
  await panel.getByLabel("Filtrer mes fichiers par nom").fill("");
  await panel.getByRole("button", { name: "Placer ville.jpg" }).click();
  await page.waitForFunction(() => window.__studioSaves.at(-1)?.story.cutaways?.[1]?.clip, null, { timeout: 15_000 });
  let story = await last();
  const own = story.clips.find(c => c.id === story.cutaways[1].clip);
  assert.equal(own.path, "uploads/ville.jpg");
  assert.equal(own.kind, "visual", "a picture layer: never heard, the voice goes on");
  assert.equal(story.credits, undefined);

  // Small in a corner, then removed again: the moment waits for a picture.
  await panel.getByRole("button", { name: "En petit" }).nth(1).click();
  await page.waitForFunction(() => window.__studioSaves.at(-1)?.story.cutaways?.[1]?.pip, null, { timeout: 15_000 });
  await panel.getByRole("button", { name: "Retirer l’image" }).nth(1).click();
  await page.waitForFunction(() => { const s = window.__studioSaves.at(-1)?.story; return s && !s.cutaways[1].clip; }, null, { timeout: 15_000 });
  story = await last();
  assert.ok(!story.clips.some(c => c.path === "uploads/ville.jpg"), "its layer is gone");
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
  await page.goto(`${base}?dev=gallery&embed=1&section=studio&lang=fr&cutaways=1&tab=film`);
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
