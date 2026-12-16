// « À valider » — browser tests of the real InboxView, Cards and CardKeys of web/src in Chromium, on the dev gallery's
// pages with its fake API (?dev=gallery&section=inbox|chat&test=1). Every POST is recorded before the fake answers it.
//
//   npm test -w web        (skipped, with a note, when Playwright or its Chromium is not installed)
//
// What is checked: the list is titled « À valider » and answers in place (Entrée allows once, Échap refuses, a simple
// question's answer by its number, ↑ / ↓ move between cards); Enter does nothing on a card that looks like a payment;
// a background task's approval is answered with the same route; at phone width the list fits with no sideways scroll,
// and the chat's header shows « À valider » with its count.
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
      if ((init?.method ?? "GET").toUpperCase() === "POST" && url.pathname.startsWith("/api/")) window.__posts.push({ path: url.pathname.slice(4), body: init?.body ? JSON.parse(String(init.body)) : null });
      return inner(input, init);
    };
    rec.__recording = true;
    window.fetch = rec;
  };
  // The gallery installs its fake fetch while it starts: wrap whatever is there, again until the page is ready.
  const timer = setInterval(install, 20);
  setTimeout(() => clearInterval(timer), 120_000);
};

async function open(section, width, height) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, locale: "fr-FR", ...(width < 500 ? { isMobile: true, hasTouch: true } : {}) });
  await ctx.addInitScript(RECORD);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${base}?dev=gallery&embed=1&section=${section}&test=1&lang=fr`, { waitUntil: "networkidle" });
  return { page, ctx, errors };
}
const posts = (page) => page.evaluate(() => window.__posts.splice(0));
/** The card answered a moment ago is ready again (its keys come back once the answer and the list's reload are done). */
const ready = async (item) => { for (let i = 0; i < 100 && !(await item.getAttribute("data-card-keys")); i++) await new Promise((r) => setTimeout(r, 50)); };

test("« À valider »: Entrée allows once, Échap refuses, a number answers, ↑ ↓ move, a payment needs a click", { skip }, async () => {
  const { page, ctx, errors } = await open("inbox", 1440, 900);
  try {
    await page.waitForSelector("[data-inbox-item]", { timeout: 15000 });
    assert.equal((await page.textContent(".inbox-view h1")).trim(), "DécisionsÀ valider"); // DA header: title « Décisions » + badge « À valider »
    assert.equal((await page.textContent(".inbox-view h1 .owner-badge")).trim(), "À valider");
    await page.waitForTimeout(300);
    await posts(page);
    const plain = page.locator("[data-inbox-item]", { hasText: "Compte rendu du 7 décembre" });
    assert.equal(await plain.getAttribute("data-card-keys"), "cardKeys.both");
    await plain.focus();
    await page.keyboard.press("Enter");
    await page.waitForTimeout(200);
    assert.deepEqual(await posts(page), [{ path: "/approvals/ap_plain", body: { decision: "allow" } }], "allow once, never « always »");
    await ready(plain);
    await plain.focus();
    await page.keyboard.press("Escape");
    await page.waitForTimeout(200);
    assert.deepEqual(await posts(page), [{ path: "/approvals/ap_plain", body: { decision: "deny" } }]);

    // A background task that waits on an approval: the same route as its card in the chat.
    const taskItem = page.locator("[data-inbox-item]", { hasText: "Archives 2026" });
    await ready(taskItem);
    await taskItem.focus();
    await page.keyboard.press("Enter");
    await page.waitForTimeout(200);
    assert.deepEqual(await posts(page), [{ path: "/approvals/ap_task", body: { decision: "allow" } }]);

    // A card about Stripe: Enter does nothing (a click is needed), Escape still refuses.
    const pay = page.locator("[data-inbox-item]", { hasText: "Stripe" });
    assert.equal(await pay.getAttribute("data-card-keys"), "cardKeys.refuseOnly");
    await ready(pay);
    await pay.focus();
    await page.keyboard.press("Enter");
    await page.waitForTimeout(200);
    assert.deepEqual(await posts(page), [], "nothing allowed by a key");

    // A simple question: its answer by number, in place.
    const q = page.locator("[data-inbox-item]", { hasText: "récap" });
    await ready(q);
    await q.focus();
    await page.keyboard.press("2");
    await page.waitForTimeout(200);
    const answered = await posts(page);
    assert.equal(answered.length, 1);
    assert.match(answered[0].path, /^\/bots\/[^/]+\/cards\/\d+\/answer$/);
    assert.deepEqual(answered[0].body, { answer: "12 h" });

    // ↑ / ↓ go from one card to the next.
    await ready(plain);
    await plain.focus();
    await page.keyboard.press("ArrowDown");
    assert.equal(await page.evaluate(() => document.activeElement?.textContent?.includes("Archives 2026")), true);
    await page.keyboard.press("ArrowUp");
    assert.equal(await page.evaluate(() => document.activeElement?.textContent?.includes("Compte rendu")), true);
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

test("« À valider » at phone width: the list fits without sideways scroll; the chat header shows the count", { skip }, async () => {
  const { page, ctx, errors } = await open("inbox", 390, 844);
  try {
    await page.waitForSelector("[data-inbox-item]", { timeout: 15000 });
    const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(over <= 1, `no sideways scroll (${over}px)`);
    for (const box of await page.locator("[data-inbox-item] .btn").evaluateAll((els) => els.filter((e) => e.offsetParent).map((e) => e.getBoundingClientRect().right)))
      assert.ok(box <= 390, "every button inside the screen");
    const chat = await open("chat", 390, 844);
    try {
      await chat.page.waitForSelector(".inbox-head-btn", { timeout: 15000 });
      assert.ok(await chat.page.isVisible(".inbox-head-btn"));
      assert.match(await chat.page.getAttribute(".inbox-head-btn", "aria-label"), /^À valider, \d+ en attente$/);
    } finally { await chat.ctx.close(); }
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});
