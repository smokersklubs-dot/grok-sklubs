// Small layout promises the style sheets must keep once they are all loaded, in main.tsx's order: the tabs of a mission's
// conversation on a computer, the menu button and the dates of Social Studio, the name in the side bar.
// Real Chromium, the app's own sheets, the same elements as the components.
//
//   cd web && node --experimental-strip-types --no-warnings --test scripts/screen-details.test.mjs
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { mustRun } from "./require-env.mjs";

let chromium;
try { ({ chromium } = await import("playwright")); } catch { /* optional outside CI */ }
const skip = mustRun("SKLUBOT_REQUIRE_BROWSER", !chromium && "Playwright is not installed");

const src = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");
const css = [
  ...readdirSync(new URL("../src/components/", import.meta.url)).filter((f) => f.endsWith(".css")).sort().map((f) => `components/${f}`),
  "components/social/social.css",
  ...[...src("main.tsx").matchAll(/^import "\.\/(styles\/[\w-]+\.css)";$/gm)].map((m) => m[1]),
].map((f) => src(f).replace(/url\([^)]*\)/g, "none")).join("\n");

let browser;
before(async () => { if (!skip) browser = await chromium.launch({ executablePath: process.env.SKLUBOT_CHROMIUM_EXECUTABLE }); });
after(async () => { await browser?.close(); });

async function show(width, height, body, touch = false) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, hasTouch: touch, isMobile: touch });
  const page = await ctx.newPage();
  await page.setContent(`<!doctype html><html lang="fr" data-theme="light"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style></head><body>${body}</body></html>`);
  const box = (sel) => page.locator(sel).first().evaluate((e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, right: r.right, bottom: r.bottom }; });
  return { page, ctx, box };
}

const TABS = `<div class="shell"><section class="main chat"><div class="surface-tabs" role="tablist">
  <button class="surface-tab is-active" role="tab">Discussion</button><button class="surface-tab" role="tab">Travail</button>
  <button class="surface-tab" role="tab">Résultat<span class="home-count">3</span></button></div><div class="chat-body-row chat-discussion"></div></section></div>`;

test("a mission's conversation: three separate tabs, on a computer as on a phone", { skip }, async () => {
  for (const [w, h, touch] of [[1280, 800, false], [820, 900, false], [390, 844, true]]) {
    const { page, ctx, box } = await show(w, h, TABS, touch);
    try {
      const look = await page.locator(".surface-tab").evaluateAll((els) => els.map((e) => {
        const s = getComputedStyle(e), text = document.createRange(); text.selectNodeContents(e);
        const r = e.getBoundingClientRect(), t = text.getBoundingClientRect();
        return { left: t.left - r.left, gap: r.right - t.right, h: r.height, bg: s.backgroundColor, x: r.x, right: r.right };
      }));
      for (const t of look) assert.ok(t.left >= 8 && t.gap >= 8 && t.h >= 36, `${w}: room around each word ${JSON.stringify(t)}`);
      assert.ok(look[1].x > look[0].right && look[2].x > look[1].right, `${w}: the tabs do not touch`);
      assert.notEqual(look[0].bg, look[1].bg, `${w}: the open tab stands out`);
      const bar = await box(".surface-tabs"), main = await box(".main");
      if (w > 720) {
        assert.ok(bar.w <= 460, `${w}: the bar keeps to its tabs (${Math.round(bar.w)} px)`);
        assert.ok(bar.x - main.x >= 12, `${w}: not stuck to the edge (${bar.x - main.x})`);
      } else assert.ok(bar.w >= main.w - 32, `${w}: the whole width on a phone`);
    } finally { await ctx.close(); }
  }
});

const HERO = `<div class="shell"><section class="main sx-studio"><header class="sx-hero"><div class="sx-hero-bg"></div>
  <button type="button" class="icon-btn only-mobile sx-hero-menu" aria-label="Ouvrir le menu"></button>
  <div class="sx-hero-text"><div class="sx-hero-title"><h1>Social Studio</h1></div></div></header></section></div>`;

test("Social Studio on a phone: the menu button does not cover the title", { skip }, async () => {
  for (const w of [390, 360, 720]) {
    const { ctx, box } = await show(w, 844, HERO, true);
    try {
      const menu = await box(".sx-hero-menu"), title = await box(".sx-hero h1");
      assert.ok(menu.h > 0, "the menu button shows");
      assert.ok(title.y >= menu.bottom || title.x >= menu.right, `${w}: title ${JSON.stringify(title)}, menu ${JSON.stringify(menu)}`);
    } finally { await ctx.close(); }
  }
  const { page, ctx } = await show(1280, 800, HERO);
  try { assert.equal(await page.locator(".sx-hero").evaluate((e) => getComputedStyle(e).paddingTop), "22px", "the computer keeps the mockup's 22 px"); } finally { await ctx.close(); }
});

test("Social Studio's dates: a capital on the first letter only, like everywhere else", { skip }, async () => {
  const { page, ctx } = await show(1280, 800, `<div class="sx-cal-nav">${["21 déc. – 27 déc. 2026", "décembre 2026", "lundi 21 décembre"].map((t) => `<h2 class="sx-cal-heading">${t}</h2>`).join("")}</div>`);
  try {
    assert.deepEqual(await page.locator(".sx-cal-heading").evaluateAll((els) => els.map((e) => [getComputedStyle(e).textTransform, getComputedStyle(e, "::first-letter").textTransform])),
      Array(3).fill(["none", "uppercase"]));
  } finally { await ctx.close(); }
});

const icons = `<button type="button" class="icon-btn"></button>`.repeat(5);
const SIDE = `<div class="shell"><nav class="sidebar"><div class="sidebar-top"><span class="sidebar-brand"><img class="sidebar-logo" alt="" width="24" height="24"><span>Sklubot</span></span><span class="sidebar-top-actions">${icons}</span></div></nav><section class="main"></section></div>`;

test("the side bar: its name leaves room for the icons, and none sticks out", { skip }, async () => {
  for (const w of [1920, 1280, 1100, 800]) {
    const { page, ctx, box } = await show(w, 800, SIDE);
    try {
      const name = await page.locator(".sidebar-brand > span").evaluate((e) => ({ hidden: getComputedStyle(e).clipPath !== "none", right: e.getBoundingClientRect().x + Math.max(e.scrollWidth, e.offsetWidth) }));
      const actions = await box(".sidebar-top-actions"), side = await box(".sidebar"), icon = await box(".sidebar-top-actions .icon-btn");
      if (!name.hidden) assert.ok(actions.x - name.right >= 6, `${w}: the name ends at ${name.right}, the icons start at ${actions.x}`);
      assert.ok(actions.right <= side.right, `${w}: the icons stay in the bar`);
      assert.ok(icon.w >= 24 && icon.h >= 24, `${w}: the icons can still be aimed at`);
    } finally { await ctx.close(); }
  }
});

test("Developer Studio: a card grows with its text, on a computer as on a phone", { skip }, async () => {
  const entry = (title, text) => `<button type="button" class="btn dev-entry"><span class="dev-icon"></span><span class="dev-entry-copy"><strong>${title}</strong><small>${text}</small></span><svg width="16" height="16"></svg></button>`;
  const cards = entry("Terminal interactif (expérimental)", "Le terminal n’est pas proposé sur ce service hébergé : utilise l’écran de l’ordinateur du bot, ou demande au bot dans la conversation.") + entry("Conversation", "Échanger avec l’agent sélectionné.");
  for (const [w, h, touch] of [[1366, 820, false], [390, 844, true]]) {
    const { page, ctx } = await show(w, h, `<div class="shell"><section class="main dev-native-shell"><div class="dev-content"><div class="dev-grid" style="max-width:${Math.min(w, 620)}px">${cards}</div></div></section></div>`, touch);
    try {
      for (const c of await page.locator(".dev-entry").evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(), t = e.querySelector(".dev-entry-copy").getBoundingClientRect(); return { above: Math.round(t.top - r.top), below: Math.round(r.bottom - t.bottom), h: Math.round(r.height) }; })))
        assert.ok(c.above >= 8 && c.below >= 8 && c.h >= 72, `${w}: the text stays in its card ${JSON.stringify(c)}`);
    } finally { await ctx.close(); }
  }
});
