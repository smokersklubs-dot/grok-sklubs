// The redesigned Studio (maquette « Studio vidéo Ollobu — refonte premium »): the rail's eight tools each open a real
// panel, and every card does what it shows — a text style or a shape is put at the playhead, a badge is two layers,
// a transition lands on the nearest cut, a look and a subtitle style change the film, a line of the subtitles leads to
// its moment, « Partager » opens the page to its link. On a phone, Texte, Son and Effets open their sheets.
// Real Chromium, dev gallery.
import assert from "node:assert/strict";
import { test } from "node:test";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { browserWhy, mustRun } from "./require-env.mjs";

let playwright;
try { playwright = await import("playwright"); } catch { /* optional outside CI */ }
const skip = mustRun("SKLUBOT_REQUIRE_BROWSER", browserWhy(playwright));

async function open(t, device) {
  const { createServer } = await import("vite");
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const server = await createServer({ root, logLevel: "error", server: { port: 0, strictPort: false } });
  await server.listen();
  const browser = await playwright.chromium.launch({ executablePath: process.env.SKLUBOT_CHROMIUM_EXECUTABLE });
  t.after(async () => { await browser.close(); await server.close(); });
  const base = server.resolvedUrls?.local?.[0] ?? `http://localhost:${server.config.server.port}/`;
  const page = await (await browser.newContext(device ?? { viewport: { width: 1440, height: 900 } })).newPage();
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.goto(`${base}?dev=gallery&embed=1&section=studio&lang=fr`);
  await page.locator(".studio-timeline-content [data-seg]").first().waitFor({ timeout: 30_000 });
  await page.waitForTimeout(600);
  return { page, errors };
}
const saved = (page, check) => page.waitForFunction(check, null, { timeout: 15_000 });

test("desktop: every rail tool opens its panel, and its cards change the film", { skip, timeout: 180_000 }, async t => {
  const { page, errors } = await open(t);
  const rail = tool => page.locator(`.studio-rail-btn[data-tool="${tool}"]`).click();
  const titles = [];
  for (const tool of ["media", "audio", "text", "elements", "effects", "transitions", "color", "captions"]) {
    await rail(tool);
    await page.locator(`.studio-library[data-tool="${tool}"]`).waitFor();
    titles.push(await page.locator(".studio-rail-btn[aria-pressed=true]").innerText());
  }
  assert.deepEqual(titles, ["Médias", "Audio", "Texte", "Éléments", "Effets", "Transitions", "Couleur", "Légendes"]);

  // Texte › Styles: « Titre » becomes a text layer at the playhead.
  await rail("text");
  await page.locator('.studio-lib-style[data-style="title"]').click();
  await saved(page, () => window.__studioSaves.at(-1)?.story.layers?.some(l => l.kind === "text" && l.text === "Ton titre" && l.weight === 700));
  // Native animated title library: hover previews its own rendered frames and click adds editable preset keyframes.
  const titlePreset = page.getByRole("button", { name: "Ajouter « Titre qui monte » au film", exact: true });
  const canvas = titlePreset.locator("canvas");
  const still = await canvas.evaluate(c => c.toDataURL());
  await titlePreset.hover();
  await canvas.evaluate((c, image) => new Promise((resolve, reject) => {
    const start = performance.now();
    const check = () => c.toDataURL() !== image ? resolve() : performance.now() - start > 1000 ? reject(Error("Preset preview did not animate")) : requestAnimationFrame(check);
    check();
  }), still);
  await titlePreset.click();
  await saved(page, () => {
    const layers = window.__studioSaves.at(-1)?.story.layers ?? [];
    const preset = layers.find(l => l.preset?.id === "title-rise");
    return preset && layers.some(l => l.parent === preset.id && l.keys?.length);
  });
  // Éléments: a circle stays round in 9:16, a badge is a shape and its words.
  await rail("elements");
  await page.getByRole("button", { name: "Cercle", exact: true }).click();
  await page.getByRole("button", { name: "Édition limitée" }).click();
  await saved(page, () => {
    const l = window.__studioSaves.at(-1)?.story.layers ?? [];
    const circle = l.find(x => x.shape === "ellipse" && x.fill === "none");
    return circle && Math.abs(circle.h - circle.w * 9 / 16) < 0.002 && l.some(x => x.kind === "text" && x.text === "Édition limitée");
  });
  // Effets: the gallery is open; a card adds its effect to the film.
  await rail("effects");
  await page.locator(".studio-gfx-fxgrid .studio-gfx-card", { hasText: "Grain" }).click();
  await saved(page, () => window.__studioSaves.at(-1)?.story.effects?.some(e => e.id === "grain"));
  // Transitions: a click sets the transition on the cut nearest the playhead (before shot 2 at the start).
  await rail("transitions");
  await page.locator(".studio-lib-card", { hasText: "Fondu au noir" }).click();
  await saved(page, () => window.__studioSaves.at(-1)?.story.scenes[1]?.transition === "fade-black");
  // Couleur: a look for the whole film.
  await rail("color");
  await page.locator(".studio-lib-card", { hasText: "Ciné" }).first().click();
  await saved(page, () => window.__studioSaves.at(-1)?.story.look === "cine");
  // Légendes: a style card, then a line leads to its moment.
  await rail("captions");
  assert.equal(await page.locator("[data-word-look]").count(), 6);
  await page.locator('[data-word-look="karaoke"]').click();
  await saved(page, () => window.__studioSaves.at(-1)?.story.wordStyle?.look === "karaoke");
  assert.equal(await page.locator('[data-word-look="karaoke"]').getAttribute("aria-pressed"), "true");

  await page.locator(".studio-lib-style", { hasText: "Ambre" }).click();
  await saved(page, () => window.__studioSaves.at(-1)?.story.captionStyle === "amber" && !window.__studioSaves.at(-1)?.story.wordStyle && window.__studioSaves.at(-1)?.story.words?.length > 0);
  await page.locator(".studio-lib-lines button").nth(1).click();
  assert.match(await page.locator(".studio-timecode b").innerText(), /^0:03/);

  // Partager: private at first, then open to the link, whose address can be copied.
  await page.getByRole("button", { name: "Partager" }).click();
  await page.getByRole("radio", { name: "Privé" }).waitFor();
  assert.equal(await page.getByRole("radio", { name: "Privé" }).getAttribute("aria-checked"), "true");
  await page.getByRole("radio", { name: "Toute personne avec le lien" }).click();
  assert.equal(await page.getByRole("textbox", { name: "Adresse du montage" }).inputValue(), "https://pages.exemple.test/p/gallery-page");
  // Copier: « Copié » only once the clipboard took it; a refusal says so instead.
  await page.evaluate(() => { navigator.clipboard.writeText = () => Promise.reject(new Error("denied")); });
  await page.getByRole("button", { name: "Copier" }).click();
  await page.locator(".studio-share-panel [role=alert]").waitFor();
  assert.equal(await page.getByRole("button", { name: "Copié" }).count(), 0);
  await page.evaluate(() => { navigator.clipboard.writeText = () => Promise.resolve(); });
  await page.getByRole("button", { name: "Copier" }).click();
  await page.getByRole("button", { name: "Copié" }).waitFor();
  assert.equal(await page.locator(".studio-share-panel [role=alert]").count(), 0);
  assert.deepEqual(errors, []);
});

test("phone: Texte, Son and Effets open their sheets with the maquette's contents", { skip, timeout: 120_000 }, async t => {
  const { page, errors } = await open(t, playwright.devices["iPhone 13"]);
  await page.locator('.studio-phone-bar [data-action="text-group"]').tap();
  await page.getByRole("dialog", { name: "Texte" }).locator(".studio-lib-style").first().waitFor();
  assert.equal(await page.getByRole("dialog", { name: "Texte" }).locator(".studio-lib-style").count(), 6);
  await page.locator(".studio-sheet-close").tap();
  await page.locator('.studio-phone-bar [data-action="sound-group"]').tap();
  await page.getByRole("dialog", { name: "Son" }).locator(".studio-music").waitFor();
  await page.locator(".studio-sheet-close").tap();
  await page.locator('.studio-phone-bar [data-action="effects"]').tap();
  await page.getByRole("dialog", { name: "Effets" }).locator(".studio-gfx-fxgrid .studio-gfx-card").first().waitFor();
  assert.deepEqual(errors, []);
});
