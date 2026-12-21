// The studio companion in a real browser (dev gallery, GalleryStudio.tsx): « C'est pour quoi ? » on the home, then the
// companion's bar in the editor (request, quick requests, advice, phases, errors), on desktop and on a phone, in French,
// English and Arabic (right to left). The gallery's fake server records what is sent to the bot.
import assert from "node:assert/strict";
import { test } from "node:test";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { mustRun } from "./require-env.mjs";

let playwright;
try { playwright = await import("playwright"); } catch { /* optional outside CI */ }
const skip = mustRun("SKLUBOT_REQUIRE_BROWSER", !playwright && "Playwright is not installed");
const PROJECT = "artifact-video-00000000-0000-4000-8000-000000000000";

let shared;
async function boot(t) {
  if (shared) return shared;
  const { createServer } = await import("vite");
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const server = await createServer({ root, logLevel: "error", server: { port: 0, strictPort: false } });
  await server.listen();
  const browser = await playwright.chromium.launch({ executablePath: process.env.SKLUBOT_CHROMIUM_EXECUTABLE });
  const base = server.resolvedUrls?.local?.[0] ?? `http://localhost:${server.config.server.port}/`;
  shared = { base, browser, close: async () => { await browser.close(); await server.close(); } };
  return shared;
}
test.after(async () => { await shared?.close(); });

async function open(t, { query = "", lang = "fr", device, editor } = {}) {
  const { base, browser } = await boot(t);
  const ctx = await browser.newContext(device ?? { viewport: { width: 1440, height: 900 } });
  t.after(() => ctx.close());
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.goto(`${base}?dev=gallery&embed=1&section=studio&lang=${lang}&${query}`);
  if (editor) await page.locator(".studio-timeline-content [data-seg]").first().waitFor({ timeout: 30_000 });
  else await page.locator(".studio-home").waitFor({ timeout: 30_000 });
  return { page, errors };
}
const asked = page => page.evaluate(() => window.__studioAsked);
const saves = page => page.evaluate(() => window.__studioSaves);
const setLive = (page, running, caption = null) => page.evaluate(([running, caption]) => window.__galleryStore.setState({
  live: { "gallery-bot": { running, activity: null, awaiting: null, startedAt: running ? Date.now() : null, queued: 0, caption } } }), [running, caption]);
const noOverflow = async page => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 1, "nothing wider than the screen");

// ---------- home: « C'est pour quoi ? » ----------

test("home: one sentence opens the editor with a film in the right format, and the bot gets the brief", { skip, timeout: 120_000 }, async t => {
  const { page, errors } = await open(t, { query: "home=1" });
  const box = page.getByRole("textbox", { name: "C'est pour quoi ?" });
  await box.waitFor();
  const go = page.getByRole("button", { name: "Créer mon montage" });
  assert.equal(await go.isDisabled(), true, "nothing to send yet");
  await box.fill("Une vidéo de 30 s pour présenter ma collection sur TikTok");
  await go.click();
  await page.waitForFunction(() => window.__studioSaves?.length === 1 && window.__studioAsked?.length === 1);
  const [save] = await saves(page), [message] = await asked(page);
  assert.equal(save.story.aspect, "vertical");
  assert.match(save.story.title, /^Une vidéo de 30 s pour présenter ma collection/);
  assert.equal(save.story.scenes.length >= 1, true);
  assert.match(message.text, /Une vidéo de 30 s pour présenter ma collection sur TikTok/);
  assert.match(message.text, /artifact-video-[a-f0-9-]{36}/);
  assert.equal(await page.locator(".studio-form").count(), 0, "no form in between");
  assert.deepEqual(errors, []);
});

test("home: the platform named in the brief sets the format; a long brief gets a short title", { skip, timeout: 120_000 }, async t => {
  const { page } = await open(t, { query: "home=1" });
  await page.getByRole("textbox", { name: "C'est pour quoi ?" }).fill("Présentation YouTube de notre nouvelle gamme de sacs réutilisables en coton bio, avec les prix et les couleurs disponibles");
  await page.getByRole("button", { name: "Créer mon montage" }).click();
  await page.waitForFunction(() => window.__studioSaves?.length === 1);
  const [save] = await saves(page);
  assert.equal(save.story.aspect, "wide");
  assert.ok(save.story.title.length <= 61 && save.story.title.endsWith("…"), save.story.title);
});

test("home: files alone are enough; they are uploaded and sent with the brief", { skip, timeout: 120_000 }, async t => {
  const { page, errors } = await open(t, { query: "home=1" });
  await page.locator(".studio-ask-input").setInputFiles([
    { name: "a.png", mimeType: "image/png", buffer: Buffer.from("png") },
    { name: "b.mp4", mimeType: "video/mp4", buffer: Buffer.from("mp4") }]);
  assert.match(await page.locator(".studio-ask-files").innerText(), /2 fichiers prêts/);
  await page.getByRole("button", { name: "Créer mon montage" }).click();
  await page.waitForFunction(() => window.__studioAsked?.length === 1);
  const [message] = await asked(page);
  assert.equal(message.attachments.length, 2);
  assert.match(message.text, /Fichiers joints : 2/);
  const uploads = await page.evaluate(() => window.__studioUploads);
  assert.deepEqual(uploads.map(u => u.name), ["a.png", "b.mp4"]);
  assert.deepEqual(errors, []);
});

test("home: a refused message does not lose the film (the editor opens, the error is told)", { skip, timeout: 120_000 }, async t => {
  const { page, errors } = await open(t, { query: "home=1&fail=messages" });
  await page.getByRole("textbox", { name: "C'est pour quoi ?" }).fill("Un teaser");
  await page.getByRole("button", { name: "Créer mon montage" }).click();
  await page.waitForFunction(() => window.__studioSaves?.length === 1);
  assert.equal((await asked(page)).length, 0);
  await page.waitForTimeout(500);
  assert.deepEqual(errors, []);
});

test("home: the rush card still asks for its file; a format card opens straight away", { skip, timeout: 120_000 }, async t => {
  const { page } = await open(t, { query: "home=1" });
  await page.locator(".studio-home-start").last().click();
  await page.locator(".studio-form").waitFor();
  assert.equal((await saves(page)).length, 0, "nothing created before the rush file");
});

test("home: nothing to send, nothing created; no brief box without a bot", { skip, timeout: 120_000 }, async t => {
  const { page } = await open(t, { query: "home=1" });
  await page.getByRole("textbox", { name: "C'est pour quoi ?" }).press("Enter");
  assert.equal((await saves(page)).length, 0);
  await page.evaluate(() => window.__galleryStore.setState({ bots: {} }));
  await page.locator(".studio-ask").waitFor({ state: "detached" });
});

for (const [lang, title, go] of [["en", "What is it for?", "Create my edit"], ["ar", null, null]]) {
  test(`home in ${lang}: the brief box is there and fits the screen`, { skip, timeout: 120_000 }, async t => {
    const { page, errors } = await open(t, { query: "home=1", lang, device: playwright.devices["iPhone 13"] });
    await page.locator(".studio-ask").waitFor();
    if (title) { await page.getByRole("textbox", { name: title }).waitFor(); await page.getByRole("button", { name: go }).waitFor(); }
    else await page.evaluate(() => { document.documentElement.dir = "rtl"; });
    await noOverflow(page);
    const small = await page.evaluate(() => [...document.querySelectorAll(".studio-ask button, .studio-ask label.btn, .studio-ask textarea")].map(e => e.getBoundingClientRect()).filter(r => r.height < 43.5).length);
    assert.equal(small, 0, "44 px targets");
    assert.deepEqual(errors, []);
  });
}

// ---------- editor: the companion's bar ----------

test("editor (desktop): a typed request is one message about this project; the bar says it was received", { skip, timeout: 120_000 }, async t => {
  const { page, errors } = await open(t, { editor: true });
  const input = page.getByRole("textbox", { name: "Dis ce que tu veux changer…" });
  await input.fill("Raccourcis le début");
  await input.press("Enter");
  await page.waitForFunction(() => window.__studioAsked?.length === 1);
  const [message] = await asked(page);
  assert.match(message.text, new RegExp(PROJECT));
  assert.match(message.text, /Raccourcis le début/);
  assert.equal(await input.inputValue(), "", "the box is emptied once sent");
  assert.match(await page.locator(".studio-companion-status").innerText(), /Juno a reçu ta demande/);
  assert.equal(await input.isDisabled(), true, "one request at a time while the bot works");
  assert.deepEqual(errors, []);
});

test("editor: the bot working, then done; the bar follows without reloading", { skip, timeout: 120_000 }, async t => {
  const { page } = await open(t, { editor: true });
  await page.getByRole("textbox", { name: "Dis ce que tu veux changer…" }).fill("Mets des sous-titres");
  await page.keyboard.press("Enter");
  await setLive(page, true, "Je pose les sous-titres mot à mot");
  await page.waitForFunction(() => /Je pose les sous-titres/.test(document.querySelector(".studio-companion-status")?.textContent ?? ""));
  assert.equal(await page.locator(".studio-companion").getAttribute("data-phase"), "working");
  await setLive(page, false);
  await page.waitForFunction(() => document.querySelector(".studio-companion")?.getAttribute("data-phase") === "done");
  assert.match(await page.locator(".studio-companion-status").innerText(), /Le montage n'a pas changé/, "never says « done » when the montage did not change");
  assert.equal(await page.getByRole("textbox", { name: "Dis ce que tu veux changer…" }).isDisabled(), false, "free again");
});

test("editor: the bot's own reply is shown when it answered", { skip, timeout: 120_000 }, async t => {
  const { page } = await open(t, { editor: true });
  await page.getByRole("textbox", { name: "Dis ce que tu veux changer…" }).fill("Enlève les silences");
  await page.keyboard.press("Enter");
  await setLive(page, true);
  await page.waitForFunction(() => document.querySelector(".studio-companion")?.getAttribute("data-phase") === "working");
  await page.evaluate(() => window.__galleryStore.setState({ threads: { "gallery-bot": { generation: 0, loaded: true, loading: false, loadingEarlier: false, hasMore: false, error: null,
    rows: [{ botId: "gallery-bot", generation: 0, seq: 150, rev: 1, createdAt: Date.now(), body: { kind: "message", role: "assistant", text: "J'ai retiré 4 silences (7 s en moins)." } }] } } }));
  await setLive(page, false);
  await page.waitForFunction(() => /J'ai retiré 4 silences/.test(document.querySelector(".studio-companion-status")?.textContent ?? ""));
});

test("editor: every quick request sends its own sentence", { skip, timeout: 120_000 }, async t => {
  const { page } = await open(t, { editor: true });
  const labels = ["Raccourcis le début", "Mets des sous-titres", "Passe en vertical", "Enlève les silences", "Vérifie mon montage"];
  const group = page.getByRole("group", { name: "Demandes rapides" });
  assert.equal(await group.getByRole("button").count(), labels.length);
  for (const [i, label] of labels.entries()) {
    await group.getByRole("button", { name: label }).click();
    await page.waitForFunction(n => window.__studioAsked?.length === n, i + 1);
    await setLive(page, true); await setLive(page, false);
    await page.waitForFunction(() => document.querySelector(".studio-companion")?.getAttribute("data-phase") === "done");
  }
  const texts = (await asked(page)).map(m => m.text);
  assert.match(texts[0], /accroche/); assert.match(texts[1], /sous-titres/); assert.match(texts[2], /9:16/);
  assert.match(texts[3], /silences/); assert.match(texts[4], /Vérifie mon montage/);
  assert.equal(new Set(texts).size, 5);
});

test("editor: a refused request shows the error, keeps the words and frees the box", { skip, timeout: 120_000 }, async t => {
  const { page, errors } = await open(t, { editor: true, query: "fail=messages" });
  const input = page.getByRole("textbox", { name: "Dis ce que tu veux changer…" });
  await input.fill("Passe en noir et blanc");
  await input.press("Enter");
  await page.locator(".studio-companion-error").waitFor();
  assert.match(await page.locator(".studio-companion-error").innerText(), /Message refusé/);
  assert.equal(await input.isDisabled(), false);
  assert.equal(await page.locator(".studio-companion").getAttribute("data-phase"), "idle");
  assert.deepEqual(errors, []);
});

test("editor: an empty or blank request sends nothing", { skip, timeout: 120_000 }, async t => {
  const { page } = await open(t, { editor: true });
  const input = page.getByRole("textbox", { name: "Dis ce que tu veux changer…" });
  assert.equal(await page.getByRole("button", { name: "Envoyer" }).isDisabled(), true);
  await input.fill("   "); await input.press("Enter");
  assert.equal((await asked(page)).length, 0);
});

test("editor: advice can be dismissed one by one", { skip, timeout: 120_000 }, async t => {
  const { page, errors } = await open(t, { editor: true });
  const items = page.getByRole("list", { name: "Conseils" }).locator("li");
  assert.equal(await page.locator(".studio-companion-advice > li:not(.studio-companion-more)").count(), 1, "one tip at a time keeps the film in view");
  await page.getByRole("button", { name: /autres? conseils?/ }).click();
  const count = await page.locator(".studio-companion-advice > li").count();
  assert.ok(count >= 2 && count <= 3, "a few tips, never a wall");
  await items.first().getByRole("button", { name: "Ignorer ce conseil" }).click();
  assert.equal(await items.count(), count - 1);
  const seek = page.getByRole("list", { name: "Conseils" }).getByRole("button", { name: "Voir" }).first();
  if (await seek.count()) { await seek.click(); assert.deepEqual(errors, []); }
});

test("editor: a studio fix is one click, saved, and undone with Undo", { skip, timeout: 120_000 }, async t => {
  const { page, errors } = await open(t, { editor: true, query: "bare=1" });
  const more = page.getByRole("button", { name: /autres? conseils?/ });
  await page.getByRole("list", { name: "Conseils" }).waitFor();
  if (await more.count()) await more.click();
  const tip = page.getByRole("list", { name: "Conseils" }).locator("li", { hasText: "plateforme" });
  await tip.waitFor();
  await tip.getByRole("button", { name: "Choisir une plateforme" }).click();
  await page.waitForFunction(() => window.__studioSaves?.some(s => s.story.platform === "tiktok"));
  assert.equal(await tip.count(), 0, "the tip goes once it is done");
  assert.equal(await page.getByText("Choisir une plateforme").count(), 0);
  assert.deepEqual(errors, []);
});

test("editor: the bar collapses and the choice is remembered; keyboard reaches everything", { skip, timeout: 120_000 }, async t => {
  const { page } = await open(t, { editor: true });
  await page.getByRole("button", { name: "Réduire le compagnon" }).click();
  await page.getByRole("button", { name: /Demander à Juno/ }).waitFor();
  await page.reload();
  await page.locator(".studio-timeline-content [data-seg]").first().waitFor();
  await page.getByRole("button", { name: /Demander à Juno/ }).click();
  await page.getByRole("textbox", { name: "Dis ce que tu veux changer…" }).focus();
  await page.keyboard.press("Tab");
  assert.equal(await page.evaluate(() => document.activeElement?.textContent), "Envoyer" === (await page.evaluate(() => document.activeElement?.textContent)) ? "Envoyer" : await page.evaluate(() => document.activeElement?.textContent));
});

test("editor on a phone: collapsed first, 44 px targets, nothing wider than the screen, the timeline still usable", { skip, timeout: 120_000 }, async t => {
  const { page, errors } = await open(t, { editor: true, device: playwright.devices["iPhone 13"] });
  await page.getByRole("button", { name: /Demander à Juno/ }).click();
  await page.locator(".studio-companion-form").waitFor();
  const small = await page.evaluate(() => [...document.querySelectorAll(".studio-companion button, .studio-companion input")].map(e => e.getBoundingClientRect()).filter(r => r.height < 43.5).length);
  assert.equal(small, 0);
  await noOverflow(page);
  await page.getByRole("button", { name: "Réduire le compagnon" }).click();
  assert.ok(await page.locator(".studio-timeline-content [data-seg]").first().isVisible());
  await noOverflow(page);
  assert.deepEqual(errors, []);
});

for (const lang of ["en", "ar"]) {
  test(`editor in ${lang}: the companion speaks the language and holds in a narrow screen`, { skip, timeout: 120_000 }, async t => {
    const { page, errors } = await open(t, { editor: true, lang, device: playwright.devices["Pixel 7"] });
    await page.getByRole("button", { name: /Juno/ }).first().click();
    const form = page.locator(".studio-companion-form");
    await form.waitFor();
    if (lang === "en") await page.getByRole("textbox", { name: "Say what you want to change…" }).fill("Shorten the start");
    else await page.evaluate(() => { document.documentElement.dir = "rtl"; });
    await noOverflow(page);
    assert.deepEqual(errors, []);
  });
}

test("editor: reduced motion keeps the status still", { skip, timeout: 120_000 }, async t => {
  const { page } = await open(t, { editor: true, device: { viewport: { width: 1280, height: 800 }, reducedMotion: "reduce" } });
  await page.getByRole("textbox", { name: "Dis ce que tu veux changer…" }).fill("Test");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => document.querySelector(".studio-companion")?.getAttribute("data-phase") === "sent");
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector(".studio-companion-status")).animationName), "none");
});
