// Browser tests of the public landing page (web/src/components/Landing.tsx, components/landing/*), in Chromium, on the
// dev gallery (?dev=gallery&section=landing: the real page, fake API). Replaces the tests of the former hero network
// (canvas swarm) and scroll demo, which the owner-approved redesign of December 2026 removed.
//
//   npm test -w web        (skipped, with a note, when Playwright or its Chromium is not installed)
//
// Checked: the page is light even in the app's dark theme; the hero's seven companions are decoration; the team
// network's stage arrives lazily, is hidden from assistive tech, draws companions, model hubs and links, moves, and
// cascades a mission typed in the field; under reduced motion its nodes stay still and no frame loop runs; the app
// window's tabs are real tabs and « Approuver » works; touching a model card switches Sage's brain; the model notice is
// there; every video is muted, inline, preload="none" and loads nothing until it comes near; nothing scrolls sideways
// at 390 px.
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

async function open({ reduced = false, width = 1440, height = 900, theme = "light" } = {}) {
  const phone = width < 600;
  const ctx = await browser.newContext({ viewport: { width, height }, isMobile: phone, hasTouch: phone, locale: "fr-FR", colorScheme: theme, reducedMotion: reduced ? "reduce" : "no-preference" });
  await ctx.addInitScript(() => {
    window.__frames = 0;
    const raf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (cb) => { window.__frames++; return raf(cb); };
  });
  const page = await ctx.newPage();
  await page.goto(`${base}?dev=gallery&embed=1&section=landing&theme=${theme}`, { waitUntil: "networkidle" });
  await page.waitForSelector(".lx-hero");
  return { ctx, page };
}

const toNetwork = async (page) => {
  await page.locator("#equipe").scrollIntoViewIfNeeded();
  await page.waitForSelector(".lx-stage[data-ready] .lx-nb", { timeout: 30_000 });
  await page.locator(".lx-stage").scrollIntoViewIfNeeded();
};
const positions = (page) => page.evaluate(() => [...document.querySelectorAll(".lx-nb")].map((n) => n.style.transform).join("|"));

test("light page, decorative hero crew, videos that wait, the model notice", { skip, timeout: 120_000 }, async () => {
  const { ctx, page } = await open({ theme: "dark" });
  try {
    const bg = await page.evaluate(() => getComputedStyle(document.querySelector(".pub.lx")).backgroundColor);
    assert.equal(bg, "rgb(247, 244, 240)", "pearl background even in the dark theme");
    const crew = await page.evaluate(() => ({ n: document.querySelectorAll(".lx-crew .lx-cb img").length, hidden: document.querySelector(".lx-crew").getAttribute("aria-hidden") }));
    assert.deepEqual(crew, { n: 7, hidden: "true" });
    const vids = await page.evaluate(() => [...document.querySelectorAll("video")].map((v) => ({ muted: v.muted, inline: v.playsInline, preload: v.getAttribute("preload"), src: v.getAttribute("src"), label: v.getAttribute("aria-label") })));
    assert.ok(vids.length >= 9, `${vids.length} videos`);
    for (const v of vids) {
      assert.ok(v.muted && v.inline && v.preload === "none" && v.label, JSON.stringify(v));
      assert.equal(v.src, null, "no video is fetched before it comes near");
    }
    assert.ok(await page.getByText("Les noms et logos des modèles appartiennent à leurs propriétaires respectifs.").isVisible());
    assert.equal((await page.$$("img:not([alt])")).length, 0, "every picture has an alt text");
  } finally { await ctx.close(); }
});

test("the network arrives lazily, is decorative, moves, and a mission reaches the whole team", { skip, timeout: 120_000 }, async () => {
  const { ctx, page } = await open();
  try {
    assert.equal(await page.$(".lx-stage .lx-nb"), null, "no network node before the section comes near");
    await toNetwork(page);
    const s = await page.evaluate(() => ({ nodes: document.querySelectorAll(".lx-nb").length, hubs: document.querySelectorAll(".lx-nb.is-md").length, links: document.querySelectorAll(".lx-stage path.lx-lk").length, hidden: document.querySelector(".lx-stage").getAttribute("aria-hidden") }));
    assert.ok(s.nodes >= 25 && s.hubs >= 5 && s.links > s.nodes, JSON.stringify(s));
    assert.equal(s.hidden, "true");
    const a = await positions(page);
    await page.waitForTimeout(700);
    assert.notEqual(await positions(page), a, "the nodes drift");
    await page.fill("#lx-mission", "Préparer la fête");
    await page.press("#lx-mission", "Enter");
    await page.waitForFunction(() => document.querySelector(".lx-feed.is-net")?.textContent.includes("Préparer la fête"), null, { timeout: 5000 });
    await page.waitForFunction(() => document.querySelectorAll(".lx-lk.is-on").length > 0, null, { timeout: 5000 });
  } finally { await ctx.close(); }
});

test("reduced motion: the network is still and no frame loop runs", { skip, timeout: 120_000 }, async () => {
  const { ctx, page } = await open({ reduced: true });
  try {
    await toNetwork(page);
    const a = await positions(page);
    const f0 = await page.evaluate(() => window.__frames);
    await page.waitForTimeout(1500);
    assert.equal(await positions(page), a, "nothing drifts");
    const f1 = await page.evaluate(() => window.__frames);
    assert.ok(f1 - f0 < 12, `no frame loop (${f1 - f0} frames in 1.5 s)`);
  } finally { await ctx.close(); }
});

test("the app window's tabs and « Approuver », and Sage's brain switch, work", { skip, timeout: 120_000 }, async () => {
  const { ctx, page } = await open();
  try {
    await page.locator("#app").scrollIntoViewIfNeeded();
    const approve = page.locator(".lx-app").getByRole("button", { name: "Approuver" });
    await approve.waitFor({ timeout: 15_000 });
    await approve.click();
    await page.locator(".lx-app").getByText("Juno te prévient", { exact: false }).waitFor();
    const tab = page.getByRole("tab", { name: "Ordinateur" });
    await tab.click();
    assert.equal(await tab.getAttribute("aria-selected"), "true");
    assert.ok(await page.locator("#lx-pane .lx-screen").isVisible());
    await page.getByRole("button", { name: /^Gemini/ }).click();
    await page.locator(".lx-bcard h3").getByText("Gemini").waitFor();
  } finally { await ctx.close(); }
});

test("phone: nothing scrolls sideways", { skip, timeout: 120_000 }, async () => {
  const { ctx, page } = await open({ width: 390, height: 844 });
  try {
    const sw = await page.evaluate(() => document.documentElement.scrollWidth);
    assert.ok(sw <= 390, `scrollWidth ${sw}`);
  } finally { await ctx.close(); }
});
