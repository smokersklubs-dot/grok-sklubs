// The video editor on a phone and its autosave, in a real browser (dev gallery, section=studio, GalleryStudio.tsx):
// the preview leaves room for the tracks, the film scrolls under a fixed playhead, a tap selects a clip and the bottom
// bar then offers big labelled actions (cut, duplicate, delete…); with nothing selected it offers what to add.
// Every edit is saved by itself as a draft, without a « Save » button.
import assert from "node:assert/strict";
import { test } from "node:test";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { mustRun } from "./require-env.mjs";

let playwright;
try { playwright = await import("playwright"); } catch { /* optional outside CI */ }

async function open(t, options) {
  const { createServer } = await import("vite");
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const server = await createServer({ root, logLevel: "error", server: { port: 0, strictPort: false } });
  await server.listen();
  const browser = await playwright.chromium.launch({ executablePath: process.env.SKLUBOT_CHROMIUM_EXECUTABLE });
  t.after(async () => { await browser.close(); await server.close(); });
  const base = server.resolvedUrls?.local?.[0] ?? `http://localhost:${server.config.server.port}/`;
  const ctx = await browser.newContext(options);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.goto(`${base}?dev=gallery&embed=1&section=studio&lang=fr`);
  await page.locator(".studio-timeline-content [data-seg]").first().waitFor({ timeout: 30_000 });
  return { page, errors };
}
const skip = mustRun("SKLUBOT_REQUIRE_BROWSER", !playwright && "Playwright is not installed");

test("phone: tracks visible under the preview, centre playhead, contextual bottom bar", { skip, timeout: 120_000 }, async (t) => {
  const { page, errors } = await open(t, { ...playwright.devices["iPhone 13"] });
  await page.locator(".studio-room.is-phone").waitFor();
  const vh = await page.evaluate(() => innerHeight);
  // The preview takes about 40 % of the height; the video, text and sound tracks are on screen below it.
  const viewer = await page.locator(".studio-viewer").boundingBox();
  assert.ok(viewer.height > vh * 0.3 && viewer.height < vh * 0.5, `preview ${viewer.height}px of ${vh}px`);
  const bar = await page.locator(".studio-phone-bar").boundingBox();
  for (const name of ["Vidéo", "Texte", "Sous-titres", "Son"]) {
    const lane = await page.locator(`.studio-lane[aria-label="${name}"]`).boundingBox();
    assert.ok(lane && lane.y > viewer.y + viewer.height - 1 && lane.y + lane.height <= bar.y + 1, `${name} track visible`);
  }
  assert.equal(await page.evaluate(() => document.scrollingElement.scrollHeight <= innerHeight + 1), true, "the editor fits the screen");
  // No pro tool modes on a phone; undo sits under the picture, beside play (as in the maquette).
  assert.equal(await page.locator(".studio-timeline-bar").count(), 0);
  await page.locator(".studio-transport").getByRole("button", { name: "Annuler" }).waitFor();
  // Nothing selected: the bar offers what to add, with big labelled buttons.
  const actions = () => page.locator(".studio-phone-bar [data-action]").evaluateAll(list => list.map(b => b.dataset.action));
  assert.deepEqual(await actions(), ["media", "sound-group", "text-group", "effects", "overlay", "captions", "filters", "format"]);
  for (const size of await page.locator(".studio-phone-bar button").evaluateAll(list => list.map(b => b.getBoundingClientRect())))
    assert.ok(size.width >= 44 && size.height >= 44, "touch target at least 44 px");
  // Scrolling the tracks moves the playhead (it stays in the middle): 1.5 s into the first shot.
  const code = () => page.locator(".studio-timecode b").textContent();
  assert.equal(await code(), "0:00");
  await page.locator(".studio-timeline-scroll").evaluate(el => {
    const track = el.querySelector(".studio-timeline-content").getBoundingClientRect().width;
    el.scrollLeft = track * 1.5 / 13;
  });
  await page.waitForFunction(() => /^0:01/.test(document.querySelector(".studio-timecode b")?.textContent ?? ""));
  // A tap on the first shot selects it: cut, edit the text, animation, duplicate, delete, and « ✓ » to finish.
  const shots = page.locator('.studio-lane[aria-label="Vidéo"] [data-seg]');
  const before = await shots.count();
  const first = await shots.first().boundingBox();
  await page.touchscreen.tap(first.x + first.width - 8, first.y + first.height / 2);
  await page.locator(".studio-phone-bar.is-context").waitFor();
  assert.deepEqual(await actions(), ["split", "edit-text", "animation", "color", "duplicate", "delete"]);
  assert.match(await code(), /^0:01/, "selecting does not move the playhead");
  await page.locator('[data-action="split"]').tap();
  await page.waitForFunction(n => document.querySelectorAll('.studio-lane[aria-label="Vidéo"] [data-seg]').length === n + 1, before);
  await page.locator('[data-action="duplicate"]').tap();
  await page.waitForFunction(n => document.querySelectorAll('.studio-lane[aria-label="Vidéo"] [data-seg]').length === n + 2, before);
  await page.locator('[data-action="delete"]').tap();
  await page.waitForFunction(n => document.querySelectorAll('.studio-lane[aria-label="Vidéo"] [data-seg]').length === n + 1, before);
  // Undo, under the picture.
  await page.locator(".studio-transport").getByRole("button", { name: "Annuler" }).tap();
  await page.waitForFunction(n => document.querySelectorAll('.studio-lane[aria-label="Vidéo"] [data-seg]').length === n + 2, before);
  // « Modifier le texte » opens the shot's panel over the timeline; closing it comes back.
  await shots.first().locator(".studio-seg-body").tap();
  await page.locator('[data-action="edit-text"]').tap();
  await page.getByRole("dialog", { name: "Plan" }).waitFor();
  await page.getByRole("button", { name: "Fermer le panneau" }).tap();
  await page.locator(".studio-sheet").waitFor({ state: "detached" });
  await page.getByRole("button", { name: "Terminer" }).tap();
  await page.waitForFunction(() => !document.querySelector(".studio-phone-bar.is-context"));
  // A shot tapped away from the playhead brings its start under it (its settings follow the playhead).
  // Scroll so the playhead (centre of the screen) sits 60 px before the next shot, then tap that shot.
  const next = page.locator('.studio-lane[aria-label="Vidéo"] [data-seg] .studio-seg-body').nth(3);
  const centre = await page.locator(".studio-playhead-fixed").evaluate(el => el.getBoundingClientRect().x);
  const nextX = await next.evaluate(el => el.getBoundingClientRect().x);
  await page.locator(".studio-timeline-scroll").evaluate((el, dx) => { el.scrollLeft += dx; }, nextX - centre - 60);
  const before3 = await code();
  const box = await next.boundingBox();
  assert.ok(box.x > centre && box.x + 20 < 390, "the next shot is on screen, after the playhead");
  await page.touchscreen.tap(box.x + 20, box.y + box.height / 2);
  await page.waitForFunction(was => document.querySelector(".studio-timecode b")?.textContent !== was, before3);
  assert.equal(await page.locator('.studio-lane[aria-label="Vidéo"] .studio-seg.is-selected').count(), 1);
  await page.getByRole("button", { name: "Terminer" }).tap();
  // « + Texte » adds a text at the playhead and opens the texts panel.
  const cues = () => page.locator('.studio-lane[aria-label="Sous-titres"] [data-seg]').count();
  const n = await cues();
  // Like a phone editor: « Son » and « Texte » open a sheet from the bottom with their tools on top; « OK » closes it.
  const tools = () => page.locator(".studio-sheet-tools [data-action]").evaluateAll(list => list.map(b => b.dataset.action));
  await page.locator('[data-action="sound-group"]').tap();
  await page.getByRole("dialog", { name: "Son" }).waitFor();
  assert.deepEqual(await tools(), ["music", "sound", "voice"]);
  await page.getByRole("button", { name: "Fermer le panneau" }).tap();
  await page.getByRole("dialog", { name: "Son" }).waitFor({ state: "detached" });
  assert.equal((await actions()).length, 8, "the main bar stays");
  await page.locator('[data-action="text-group"]').tap();
  await page.getByRole("dialog", { name: "Texte" }).waitFor();
  assert.deepEqual(await tools(), ["text", "text-templates"]);
  await page.locator('.studio-sheet-tools [data-action="text"]').tap();
  await page.getByRole("dialog", { name: "Textes" }).waitFor();
  assert.equal(await cues(), n + 1);
  // Everything above was saved by itself, as drafts, and the status under the name says so (« Enregistré · 1080p »).
  await page.waitForFunction(() => /^Enregistré/.test(document.querySelector(".studio-topbar-detail")?.textContent ?? ""));
  const saves = await page.evaluate(() => window.__studioSaves);
  assert.ok(saves.length >= 1 && saves.every(s => s.draft === true), "autosaved drafts");
  assert.ok(saves.at(-1).story.captions.some(c => c.text === "Ton texte"), "the last draft holds the new text");
  assert.deepEqual(errors, []);
});

test("desktop: friendly time shown once, slim transport, shortcuts help, autosave without a save button", { skip, timeout: 120_000 }, async (t) => {
  const { page, errors } = await open(t, { viewport: { width: 1440, height: 900 } });
  // The time reads like a phone video app, once (the timeline has no second clock), with the exact timecode on hover.
  assert.equal(await page.locator(".studio-timecode").count(), 1);
  assert.equal((await page.locator(".studio-timecode").textContent()).trim(), "0:00 / 0:13");
  assert.equal(await page.locator(".studio-timecode").getAttribute("title"), "00:00:00:00 / 00:00:13:00");
  // As in the maquette: previous shot, previous frame, play, next frame, next shot; loop and full screen on the right.
  assert.equal(await page.locator(".studio-transport.is-desk .studio-transport-keys .studio-player-key").count(), 5);
  await page.getByRole("button", { name: "Plan suivant" }).click();
  assert.equal((await page.locator(".studio-timecode b").textContent()), "0:03");
  const loop = page.getByRole("button", { name: "Lire en boucle" });
  await loop.click();
  assert.equal(await loop.getAttribute("aria-pressed"), "true");
  await loop.click();
  // No shortcut text strip; « ? » opens the shortcuts.
  assert.equal(await page.locator(".studio-timeline-keys").count(), 0);
  await page.keyboard.press("?");
  await page.getByRole("dialog", { name: "Raccourcis clavier" }).waitFor();
  await page.keyboard.press("Escape");
  await page.getByRole("dialog", { name: "Raccourcis clavier" }).waitFor({ state: "detached" });
  // No grey « Enregistrer »: an edit is written by itself, then « Enregistré ».
  assert.equal(await page.getByRole("button", { name: "Enregistrer", exact: true }).count(), 0);
  await page.locator(".studio-topbar-title").click();
  await page.locator(".studio-title-input").fill("Vacances");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => window.__studioSaves?.some(s => s.story.title === "Vacances" && s.draft === true));
  await page.waitForFunction(() => document.querySelector(".studio-save-state")?.textContent?.includes("Enregistré"));
  // « Ajouter un texte » in the rail's Texte panel adds a text at the playhead.
  const cues = await page.locator('.studio-lane[aria-label="Sous-titres"] [data-seg]').count();
  await page.locator('.studio-rail-btn[data-tool="text"]').click();
  await page.getByRole("button", { name: "Ajouter un texte" }).click();
  await page.waitForFunction(n => document.querySelectorAll('.studio-lane[aria-label="Sous-titres"] [data-seg]').length === n + 1, cues);
  // A named version from the « ⋯ » menu is sent as such (not a draft).
  await page.getByRole("button", { name: "Plus d’options" }).click();
  await page.getByRole("menuitem", { name: "Créer une version" }).click();
  await page.getByLabel("Nom de la version (facultatif)").fill("Avant la musique");
  await page.getByRole("button", { name: "Créer la version" }).click();
  await page.waitForFunction(() => window.__studioSaves?.some(s => s.note === "Avant la musique" && !s.draft));
  // The media bin (rail › Médias) shows names without extensions and a small mark on what is used.
  await page.locator('.studio-rail-btn[data-tool="media"]').click();
  const names = await page.locator(".studio-bin-name").allTextContents();
  assert.ok(names.length && names.every(n => !/\.(jpe?g|png|wav|mp4)$/i.test(n)), names.join(", "));
  assert.ok(await page.locator(".studio-bin-used").count() > 0);
  // S03: « Dans le projet » keeps only what the montage uses (every item left carries the tick).
  const everything = await page.locator(".studio-bin-item").count();
  await page.getByRole("radio", { name: "Montage" }).click();
  const inProject = await page.locator(".studio-bin-item").count();
  assert.ok(inProject > 0 && inProject <= everything, `in the project: ${inProject} of ${everything}`);
  assert.equal(await page.locator(".studio-bin-item:not(.is-used)").count(), 0, "only used media is listed");
  await page.getByRole("radio", { name: "Tout" }).click();
  assert.equal(await page.locator(".studio-bin-item").count(), everything, "back to everything");
  assert.deepEqual(errors, []);
});

test("phone: an empty sound track shows a ghost lane « Ajouter un son » that opens the file picker", { skip, timeout: 120_000 }, async (t) => {
  const { page, errors } = await open(t, { ...playwright.devices["iPhone 13"] });
  await page.locator(".studio-room.is-phone").waitFor();
  assert.equal(await page.locator(".studio-ghost-add").count(), 0, "no ghost lane while a sound track exists");
  for (const name of ["Son", "Musique"]) {
    await page.locator(`.studio-lane[aria-label="${name}"] .studio-seg-body`).first().click();
    await page.locator('.studio-phone-bar [data-action="delete"]').click();
  }
  const ghost = page.locator('.studio-ghost-add[data-ghost="sound"]');
  await ghost.waitFor();
  assert.match(await ghost.innerText(), /Ajouter un son/);
  assert.ok((await ghost.boundingBox()).height >= 44, "touch target of at least 44 px");
  assert.equal(await page.locator('.studio-ghost-add[data-ghost="text"]').count(), 0, "the text track exists, no ghost for it");
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), ghost.click()]);
  assert.ok(chooser.isMultiple() === false);
  assert.deepEqual(errors, []);
});

test("phone: the colour grade sheet saves its sliders and the preview gets brighter", { skip, timeout: 120_000 }, async (t) => {
  const { page, errors } = await open(t, { ...playwright.devices["iPhone 13"] });
  await page.locator(".studio-room.is-phone").waitFor();
  const mean = () => page.evaluate(() => {
    const c = document.querySelector(".studio-viewer canvas"), x = c.getContext("2d");
    const d = x.getImageData(0, 0, c.width, c.height).data; let n = 0, s = 0;
    for (let i = 0; i < d.length; i += 4) { s += d[i] + d[i + 1] + d[i + 2]; n += 3; }
    return s / n;
  });
  await page.locator('.studio-phone-bar [data-action="effects"]').click();
  // The effects sheet opens on the gallery: a card adds its effect at once.
  await page.locator(".studio-gfx-card", { hasText: "Étalonnage" }).click();
  const slider = page.locator(".studio-gfx-fx label", { hasText: "Exposition" }).locator("input");
  await slider.waitFor();
  const before = await mean();
  await slider.fill("0.6");
  await page.waitForFunction(b => {
    const c = document.querySelector(".studio-viewer canvas"), d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
    let s = 0; for (let i = 0; i < d.length; i += 4) s += d[i] + d[i + 1] + d[i + 2];
    return s / (d.length / 4 * 3) > b + 3;
  }, before, { timeout: 10_000 });
  await page.waitForFunction(() => window.__studioSaves.at(-1)?.story?.effects?.[0]?.grade?.exposure === 0.6, null, { timeout: 10_000 });
  assert.deepEqual(errors, []);
});

test("unavailable: what the studio cannot do has no control at all — no notice, never a button that goes nowhere", { skip, timeout: 120_000 }, async (t) => {
  const phone = await open(t, { ...playwright.devices["iPhone 13"] });
  await phone.page.locator('.studio-phone-bar [data-action="format"]').click();
  await phone.page.locator(".studio-sheet").waitFor();
  assert.equal(await phone.page.locator("[data-unavailable]").count(), 0, "no « Indisponible » notice in the product");
  for (const name of [/Export libre/i, /Mixage avancé/i]) assert.equal(await phone.page.getByRole("button", { name }).count(), 0);
  const portrait = phone.page.locator('[data-group="format"] [data-preset="portrait"]');
  await portrait.waitFor();
  await portrait.click();
  assert.equal(await portrait.getAttribute("aria-checked"), "true");
  await phone.page.waitForFunction(() => window.__studioSaves.at(-1)?.story?.aspect === "portrait");
  assert.deepEqual(phone.errors, []);
});
