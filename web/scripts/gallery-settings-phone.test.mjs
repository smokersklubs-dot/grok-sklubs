// Réglages in the dev gallery's app page (?dev=gallery&section=app&settings=…, GalleryApp.tsx) at 390 px (a phone)
// and 1440 px. The gallery's fake API had no answer for most settings routes: the shared fake server's catch-all `{}`
// reached the sections (TwoFactorSettings read `info.twoFactor.enabledAt`, ModelsSection `state.fallbackModels.length`,
// UsageSection `totals.costUsd`, …), which threw, and the settings were replaced by the « Cette partie n'a pas pu
// s'afficher » card over the chat. The real server always answers these routes in full, so real users were not
// affected. Each section must draw its title (and, for Compte and Modèles, a block inside), with no error at all.
//
//   npm test -w web        (skipped, with a note, when Playwright or its Chromium is not installed)
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { mustRun } from "./require-env.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
let chromium = null;
try { ({ chromium } = await import("playwright")); } catch { /* not installed */ }
let browser = null, server = null, base = "", why = chromium ? "" : "Playwright is not installed";
if (chromium) {
  try { browser = await chromium.launch({ executablePath: process.env.SKLUBOT_CHROMIUM_EXECUTABLE }); } catch (e) { why = `Chromium did not start (${String(e.message).split("\n")[0]})`; }
}
const skip = browser ? false : mustRun("SKLUBOT_REQUIRE_BROWSER", why); // CI: a skip is a failure (require-env.mjs)

before(async () => {
  if (skip) return;
  const { createServer } = await import("vite");
  server = await createServer({ root: ROOT, logLevel: "error", server: { port: 0, strictPort: false } });
  await server.listen();
  base = server.resolvedUrls?.local?.[0] ?? `http://localhost:${server.config.server.port}/`;
});
after(async () => { await browser?.close(); await server?.close(); });

/** Each section's title (fr.ts), and for Compte and Modèles a block that used to throw: 2FA, the free relay toggle. */
const SECTIONS = {
  account: ["Compte", "Double authentification"], models: ["Modèles", "Relais automatique entre modèles gratuits"],
  notifications: ["Notifications"], rules: ["Règles"], keys: ["Clés et connexions"], usage: ["Consommation"],
  checkins: ["Points quotidiens"], activity: ["Activité"], team: ["Équipe"], workspaces: ["Espaces d'équipe"],
  voice: ["Voix"], profile: ["Profil"],
};

for (const width of [390, 1440]) for (const [section, [title, text]] of Object.entries(SECTIONS)) {
  test(`Réglages « ${section} » draws at ${width} px, without a display error card`, { skip, timeout: 60_000 }, async () => {
    const phone = width === 390;
    const ctx = await browser.newContext({ viewport: { width, height: 844 }, isMobile: phone, hasTouch: phone, locale: "fr-FR" });
    try {
      const page = await ctx.newPage();
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("console", (m) => { if (m.type() === "error" && m.text().startsWith("[display:")) errors.push(m.text().split("\n")[0]); });
      await page.goto(`${base}?dev=gallery&embed=1&test=1&lang=fr&section=app&settings=${section}`, { waitUntil: "networkidle" });
      const pane = page.locator(".app-settings-content");
      await pane.locator(":is(h1,h2)").first().waitFor({ timeout: 15_000 });
      if (text) await pane.getByText(text, { exact: true }).first().waitFor({ timeout: 15_000 });
      await page.waitForTimeout(300); // a late answer that throws would replace the section now
      assert.equal(await page.locator(".display-error").count(), 0, `no « n'a pas pu s'afficher » card (${errors.join(" | ")})`);
      assert.equal((await pane.locator(":is(h1,h2)").first().textContent())?.trim(), title, "the section is still drawn");
      assert.deepEqual(errors, []);
    } finally { await ctx.close(); }
  });
}

// « Allégations à vérifier » → « Faits validés » (ValidatedFacts.tsx openValidatedFacts, owner's capture of 2026-12-21):
// the button opened Réglages → Pages at the top, on the long brand charter, and on a phone the facts it sends the owner
// to were out of sight. It must land on « Faits validés », heading in view and focused.
test("the claims card's « Faits validés » lands on the facts at 390 px, not on the brand charter", { skip, timeout: 60_000 }, async () => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: "fr-FR" });
  try {
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(`${base}?dev=gallery&embed=1&test=1&lang=fr&section=app&view=conversations`, { waitUntil: "networkidle" });
    await page.locator(".transcript [data-seq]").first().waitFor({ timeout: 15_000 });
    // A claims card as the server posts it under a reply (agent/facttools.ts postCard), in Juno's open conversation.
    await page.evaluate(async () => {
      const { useStore } = await import("/src/store.ts");
      const s = useStore.getState(), id = s.selectedId, th = s.threads[id];
      const seq = Math.max(...th.rows.map((r) => r.seq)) + 1;
      const card = { type: "claims", where: "cette réponse", claims: [{ text: "Le meilleur café de Lyon", kinds: ["superlative"] }], total: 1, status: "pending" };
      useStore.setState({ threads: { ...s.threads, [id]: { ...th, rows: [...th.rows, { botId: id, generation: th.generation, seq, rev: 1, createdAt: Date.now(), body: { kind: "card", card } }] } } });
    });
    const open = page.locator(".transcript").getByRole("button", { name: "Faits validés", exact: true });
    await open.scrollIntoViewIfNeeded();
    await open.click();
    const heading = page.locator(".app-settings-content section.facts .pane-heading");
    await heading.waitFor({ timeout: 15_000 });
    await page.waitForFunction(() => document.activeElement?.matches(".app-settings-content section.facts .pane-heading"), null, { timeout: 5_000 });
    const box = await heading.boundingBox();
    assert.ok(box && box.y >= 0 && box.y + box.height <= 844, `« Faits validés » is in view (${JSON.stringify(box)})`);
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});
