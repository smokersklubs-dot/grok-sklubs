// Browser tests of « Constellation de l'équipe » (the real CommandView → ConstellationView of web/src, in Chromium, on
// the dev gallery: ?dev=gallery&section=constellation&n=150&test=1, GalleryConstellation.tsx, demo team, fake API).
//
//   npm test -w web        (skipped, with a note, when Playwright or its Chromium is not installed)
//
// What is checked: 150 bots on ONE canvas (no DOM node per bot) with every character image cached; the keyboard moves
// between bots, says who is focused and Enter opens the chat; a filter chip and « Voir en liste » show the same bots; a
// streaming reply from the event stream marks the bot as writing; each bot shows its model's mark; under reduced motion
// nothing animates (no frame loop), even while messages pass; the hovered bot's card names its model.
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

async function open({ reduced = false, init = null } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, locale: "fr-FR", reducedMotion: reduced ? "reduce" : "no-preference" });
  if (init) await ctx.addInitScript(init);
  const page = await ctx.newPage();
  await page.goto(`${base}?dev=gallery&embed=1&section=constellation&n=150&test=1`, { waitUntil: "networkidle" });
  await page.waitForSelector(".cst-canvas");
  return { ctx, page };
}

test("150 bots on one canvas, each look drawn once and cached", { skip, timeout: 90_000 }, async () => {
  const { ctx, page } = await open();
  try {
    assert.equal(await page.locator(".cst-stage canvas").count(), 1);
    assert.ok(await page.locator(".cst-stage *").count() < 40, "no DOM node per bot");
    await page.waitForFunction(async () => {
      const m = await import("/src/components/constellation/sprites.tsx");
      const d = await import("/src/lib/constellationDemo.ts");
      return d.demoTeam(150, "fr").bots.every((b) => m.spriteOf(d.lookKey(b, b.primary ? 84 : 48)));
    }, null, { timeout: 60_000, polling: 500 });
    await page.waitForFunction(() => document.querySelectorAll(".cst-sprite-host .cst-sprite-cell").length === 0, null, { timeout: 5000 }); // the drawing box is emptied after use
  } finally { await ctx.close(); }
});

test("keyboard: arrows move between bots and say who it is, Enter opens the chat", { skip, timeout: 60_000 }, async () => {
  const { ctx, page } = await open();
  try {
    await page.locator(".cst-canvas").focus();
    await page.keyboard.press("Home");
    const status = page.locator(".cst-stage [role=status]");
    await assert.doesNotReject(() => status.filter({ hasText: "Juno" }).waitFor({ timeout: 5000 }));
    await page.keyboard.press("ArrowRight");
    await page.waitForFunction(() => !/^Juno/.test(document.querySelector(".cst-stage [role=status]")?.textContent ?? ""));
    const name = (await status.textContent()).split(",")[0];
    assert.ok(name.length > 1);
    assert.ok(await page.locator(".cst-tip.is-pinned").isVisible(), "the focused bot's card shows");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => window.__galleryStore.getState().view === "chat");
    const sel = await page.evaluate(() => { const s = window.__galleryStore.getState(); return s.bots[s.selectedId]?.name; });
    assert.equal(sel, name);
  } finally { await ctx.close(); }
});

test("filters and « Voir en liste » show the same bots; a streaming reply marks the bot as writing", { skip, timeout: 60_000 }, async () => {
  const { ctx, page } = await open();
  try {
    const chip = page.locator(".cst-chip.is-waiting");
    const n = Number(await chip.locator(".cst-chip-n").textContent());
    assert.ok(n > 0);
    await chip.click();
    await page.locator(".cst-list-btn").click();
    assert.equal(await page.locator(".cst-row").count(), n);
    assert.equal(await page.locator(".cst-row .cst-state.is-waiting").count(), n);
    await page.locator(".cst-chip").first().click();
    assert.equal(await page.locator(".cst-row").count(), 150);
    // Each bot says which model it thinks with: a small mark named for screen readers (« modèle : Claude »).
    assert.equal(await page.locator(".cst-row .cst-model[role=img]").count(), 150);
    assert.match(await page.locator(".cst-row .cst-model").first().getAttribute("aria-label"), /^modèle : \S/);
    assert.ok(await page.locator(".cst-row .cst-model svg path").count() > 50, "real provider marks, not only monograms");
    // A reply being written, as the live stream delivers it.
    const id = await page.evaluate(() => {
      const s = window.__galleryStore.getState();
      const bot = Object.values(s.bots).find((b) => !b.primary);
      window.__galleryEvents({ type: "rows", botId: bot.id, generation: 1, rows: [{ seq: 900, body: { kind: "message", role: "assistant", text: "Je regarde…", streaming: true } }] });
      return bot.id;
    });
    const name = await page.evaluate((x) => window.__galleryStore.getState().bots[x].name, id);
    await page.locator(".cst-row", { hasText: name }).locator(".cst-typing").waitFor({ timeout: 5000 });
  } finally { await ctx.close(); }
});

test("reduced motion: no frame loop once drawn (no pulse, no travelling dot)", { skip, timeout: 90_000 }, async () => {
  const count = () => { window.__frames = 0; const raf = window.requestAnimationFrame.bind(window); window.requestAnimationFrame = (cb) => { window.__frames++; return raf(cb); }; };
  const measure = async (page) => { await page.waitForTimeout(7000); const a = await page.evaluate(() => window.__frames); await page.waitForTimeout(1000); return (await page.evaluate(() => window.__frames)) - a; };
  const calm = await open({ reduced: true, init: count });
  const lively = await open({ reduced: false, init: count });
  try {
    // Messages keep passing on the reduced view: still no frame loop (no packet, no bounce).
    await calm.page.evaluate(() => { const d = window.__galleryEvents; const s = window.__galleryStore.getState(); const ids = Object.keys(s.bots); let n = 5000; window.setInterval(() => d({ type: "rows", botId: ids[3], generation: 1, rows: [{ botId: ids[3], generation: 1, rev: 1, createdAt: Date.now(), seq: n++, body: { kind: "message", role: "user", text: "…", origin: { kind: "bot", id: ids[9], name: "" } } }] }), 400); });
    const still = await measure(calm.page);
    const moving = await measure(lively.page);
    assert.ok(moving > 20, `the normal view animates (${moving} frames a second)`);
    assert.ok(still < 8, `reduced motion: ${still} frames a second`);
  } finally { await calm.ctx.close(); await lively.ctx.close(); }
});

test("the focused bot's card and announcement name its model", { skip, timeout: 60_000 }, async () => {
  const { ctx, page } = await open();
  try {
    await page.locator(".cst-canvas").focus();
    await page.keyboard.press("Home");
    await page.keyboard.press("ArrowRight");
    const tip = page.locator(".cst-tip.is-pinned");
    await tip.waitFor({ timeout: 5000 });
    assert.match(await tip.locator(".cst-model").getAttribute("aria-label"), /^modèle : /);
    assert.match(await page.locator(".cst-stage [role=status]").last().textContent(), /modèle : /);
  } finally { await ctx.close(); }
});

// Regression: the command header and wrapped filters must not clip the map's controls on a small phone.
test("small phones: 60 bots, reachable map controls and all legend entries in French and English", { skip, timeout: 90_000 }, async () => {
  for (const query of ["", "&theme=dark&lang=en"]) {
    const ctx = await browser.newContext({ viewport: { width: 360, height: 740 }, locale: "fr-FR", isMobile: true, hasTouch: true });
    const page = await ctx.newPage();
    const errors = []; page.on("pageerror", e => errors.push(e.message));
    try {
      await page.goto(`${base}?dev=gallery&embed=1&section=constellation&n=60${query}`, { waitUntil: "networkidle" });
      await page.waitForSelector(".cst-stage canvas");
      const legend = page.locator(".cst-legend-btn"), zoom = page.locator(".cst-zoom");
      const geometry = await page.evaluate(() => {
        const main = document.querySelector(".command-view").getBoundingClientRect();
        const stage = document.querySelector(".cst-stage").getBoundingClientRect();
        const legend = document.querySelector(".cst-legend-btn").getBoundingClientRect(), zoom = document.querySelector(".cst-zoom").getBoundingClientRect();
        return { stage: stage.height, bottom: Math.min(main.bottom, innerHeight), legend: legend.bottom, zoom: zoom.bottom };
      });
      assert.ok(geometry.stage >= 200, "the canvas keeps a usable height");
      assert.ok(geometry.legend <= geometry.bottom + 1 && geometry.zoom <= geometry.bottom + 1, JSON.stringify(geometry));
      await legend.tap();
      assert.equal(await legend.getAttribute("aria-expanded"), "true");
      const list = page.locator(".cst-legend-list");
      assert.equal(await list.locator("li").count(), 11, "all legend entries remain available");
      await list.locator("li").last().scrollIntoViewIfNeeded();
      const inside = await list.evaluate(el => {
        const list = el.getBoundingClientRect(), stage = el.closest(".cst-stage").getBoundingClientRect(), last = el.lastElementChild.getBoundingClientRect();
        return getComputedStyle(el).overflowY === "auto" && last.top >= list.top - 1 && last.bottom <= list.bottom + 1 && list.top >= stage.top - 1 && list.bottom <= stage.bottom + 1;
      });
      assert.ok(inside, "the last item can be reached by scrolling the legend itself, not a clipped parent");
      await legend.tap();
      assert.equal(await legend.getAttribute("aria-expanded"), "false");
      await zoom.getByRole("button").first().tap();
      assert.deepEqual(errors, []);
    } finally { await ctx.close(); }
  }
});
