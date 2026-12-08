// Routines économes — browser test of the real RoutinePrecheck (web/src/components/RoutinePrecheck.tsx) in Chromium, on
// the dev gallery's routine page with its fake API (?dev=gallery&section=routines&test=1). Every POST / PUT is recorded.
//
//   npm test -w web        (skipped, with a note, when Playwright or its Chromium is not installed)
//
// What is checked: « Avant de réveiller le bot » shows the saved script check, its convention, and the savings line
// (passages sautés, tokens économisés) — also under the routine's history, next to a run « Sautée : rien à faire »;
// saving sends the kind, the script and the time limit; « Essayer maintenant » runs the check without saving; at phone
// width nothing sticks out sideways.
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
const skip = browser ? false : mustRun("SKLUBOT_REQUIRE_BROWSER", why);

before(async () => {
  if (skip) return;
  const { createServer } = await import("vite");
  server = await createServer({ root: ROOT, logLevel: "error", server: { port: 0, strictPort: false } });
  await server.listen();
  base = server.resolvedUrls?.local?.[0] ?? `http://localhost:${server.config.server.port}/`;
});
after(async () => { await browser?.close(); await server?.close(); });

/** Records every POST to /api before the gallery's fake API answers it. */
const RECORD = () => {
  window.__posts = [];
  const install = () => {
    const inner = window.fetch;
    if (inner.__recording) return;
    const rec = (input, init) => {
      const url = new URL(typeof input === "string" ? input : input.url, location.href);
      if (["POST", "PUT"].includes((init?.method ?? "GET").toUpperCase()) && url.pathname.startsWith("/api/")) window.__posts.push({ method: (init?.method ?? "GET").toUpperCase(), path: url.pathname.slice(4), body: init?.body ? JSON.parse(String(init.body)) : null });
      return inner(input, init);
    };
    rec.__recording = true;
    window.fetch = rec;
  };
  // The gallery installs its fake fetch while it starts: wrap whatever is there, again until the page is ready.
  const timer = setInterval(install, 20);
  setTimeout(() => clearInterval(timer), 120_000);
};

async function open(width, height) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, locale: "fr-FR", ...(width < 500 ? { isMobile: true, hasTouch: true } : {}) });
  await ctx.addInitScript(RECORD);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${base}?dev=gallery&embed=1&section=routines&test=1&lang=fr`, { waitUntil: "networkidle" });
  return { page, ctx, errors };
}
const posts = (page) => page.evaluate(() => window.__posts.splice(0));

test("« Avant de réveiller le bot »: the saved script check, its savings, saving and trying it", { skip }, async () => {
  const { page, ctx, errors } = await open(1440, 900);
  try {
    const form = page.locator(".routine-edit-form", { has: page.locator("option[value=script]") });
    await page.locator(".precheck-script").waitFor({ timeout: 15000 });
    await form.waitFor({ timeout: 15000 });
    const select = form.locator("select");
    assert.equal(await select.inputValue(), "script");
    assert.match(await form.locator(".precheck-script").inputValue(), /sklubot: rien/);
    assert.match(await form.textContent(), /dernière ligne affichée est « sklubot: rien »/);
    const savings = (await form.locator(".precheck-savings").textContent()).replace(/\s+/g, " ");
    assert.match(savings, /12 passages sautés par la vérification · environ 48 200 tokens économisés/);
    // Under the history: a skipped run says why, and the same counter.
    assert.match(await page.locator(".runs").first().textContent(), /Sautée : rien à faire — le script a répondu « sklubot: rien »/);
    assert.ok(await page.locator(".runs .precheck-savings").count() >= 1, "the counter under the history");
    await page.waitForTimeout(300);
    await posts(page);
    // Try: runs the check, saves nothing.
    await form.getByRole("button", { name: "Essayer maintenant" }).click();
    await form.locator(".precheck-tried").waitFor();
    assert.match(await form.locator(".precheck-tried").textContent(), /Serait sautée/);
    assert.deepEqual(await posts(page), [{ method: "POST", path: "/routines/rtn_gallery_nod/precheck/try", body: null }]);
    // Save: the kind, the script and the time limit.
    await form.locator(".precheck-timeout").fill("45");
    assert.equal(await form.getByRole("button", { name: "Essayer maintenant" }).isDisabled(), true, "try what is saved: save first");
    await form.getByRole("button", { name: "Enregistrer" }).click();
    await page.waitForTimeout(400);
    const sent = await posts(page);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].method, "PUT");
    assert.equal(sent[0].path, "/routines/rtn_gallery_nod/precheck");
    assert.equal(sent[0].body.kind, "script");
    assert.equal(sent[0].body.timeoutSec, 45);
    assert.match(sent[0].body.script, /sklubot: rien/);
    // « Seulement s'il y a du nouveau »: no script field.
    await select.selectOption("new");
    assert.equal(await form.locator(".precheck-script").count(), 0);
    assert.match(await form.textContent(), /Sans code/);
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

test("at phone width the check fits without sideways scroll", { skip }, async () => {
  const { page, ctx, errors } = await open(390, 844);
  try {
    await page.locator(".precheck-script").waitFor({ timeout: 15000 });
    const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(over <= 1, `no sideways scroll (${over}px)`);
    const box = await page.locator(".precheck-script").boundingBox();
    assert.ok(box && box.x >= 0 && box.x + box.width <= 390, "the script field inside the screen");
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});
