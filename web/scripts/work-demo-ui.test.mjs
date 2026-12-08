// Browser tests of « Sklubot au travail », the landing page's scroll-driven demo (LandingWork.tsx, WorkDemo.tsx), in
// Chromium on the dev gallery (?dev=gallery&section=landing: the real Landing.tsx, fake API).
//
//   npm test -w web        (skipped, with a note, when Playwright or its Chromium is not installed)
//
// Checked: scrubbing the page shows the scenario's steps in order, and scrolling back takes them away again; the
// moving window is hidden from assistive tech while the scenario is there as an ordered list, with a link to skip the
// section; under reduced motion the section is a still, readable composition (final state, every step listed, no frame
// loop); the window's own interface (not the characters, who keep their colours) has no orange and no violet; the right-hand
// panel has « Mon ordinateur » (linked at the end) and « Appel vocal », and both fit; the light theme is light throughout.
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

async function open({ reduced = false, width = 1440, height = 900, theme = "dark" } = {}) {
  const phone = width < 600;
  const ctx = await browser.newContext({ viewport: { width, height }, isMobile: phone, hasTouch: phone, locale: "fr-FR", colorScheme: theme, reducedMotion: reduced ? "reduce" : "no-preference" });
  await ctx.addInitScript(() => {
    window.__frames = 0;
    const raf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (cb) => { window.__frames++; return raf(cb); };
  });
  const page = await ctx.newPage();
  await page.goto(`${base}?dev=gallery&embed=1&section=landing&theme=${theme}`, { waitUntil: "networkidle" });
  await page.waitForSelector(".ln-work");
  return { ctx, page };
}

/** Scrolls to a fraction of the section's run and reads what the window shows. */
async function at(page, f) {
  await page.evaluate((f) => { const s = document.querySelector(".ln-work"); const top = s.getBoundingClientRect().top + scrollY; window.scrollTo(0, top + (s.offsetHeight - innerHeight) * f); }, f);
  await page.waitForSelector(".wd-win", { timeout: 60_000 });
  await page.waitForTimeout(250);
  return page.evaluate(() => {
    const items = [...document.querySelectorAll(".wd-thread-in > .wd-item")];
    return {
      on: items.map((e) => e.classList.contains("is-on")),
      count: document.querySelector(".wd-task-count b")?.textContent,
      steps: document.querySelectorAll(".wd-steps li.is-on").length,
      approve: document.querySelector(".wd-ask")?.classList.contains("is-on") ?? false,
      tabs: [...document.querySelectorAll(".wd-panel .wd-tab, .wd-pstrip .wd-tab")].map((e) => e.textContent),
      tab: document.querySelector(".wd-panel .wd-tab.is-active, .wd-pstrip .wd-tab.is-active")?.textContent,
      files: document.querySelectorAll(".wd-panel .wd-files li").length,
      panel: !!document.querySelector(".wd-panel"),
      sections: [...document.querySelectorAll(".wd-panel .wd-pane-activity .wd-sec > .wd-section-head b")].map((e) => e.textContent),
      pc: document.querySelector(".wd-panel .wd-screen-text")?.textContent,
      buttons: [...document.querySelectorAll(".wd-panel .wd-ghost-btn")].map((e) => e.textContent),
      preview: !!document.querySelector(".wd-panel .wd-thumb .wd-cmp"),
      strip: !!document.querySelector(".wd-pstrip"),
      mine: document.querySelector(".wd-panel .wd-mine-pc")?.textContent ?? null,
      linked: !!document.querySelector(".wd-panel .wd-mine-pc .wd-badge"),
      voice: document.querySelector(".wd-panel .wd-disclosure")?.textContent ?? null,
    };
  });
}
const shown = (s) => s.on.filter(Boolean).length;
const prefix = (s) => s.on.every((v, i) => v || !s.on.slice(i).some(Boolean));

for (const width of [1440, 390]) {
  test(`scrolling plays the scenario in order, and back (${width} px)`, { skip, timeout: 120_000 }, async () => {
    const { ctx, page } = await open({ width, height: width < 600 ? 844 : 900 });
    try {
      const marks = [0.02, 0.22, 0.3, 0.33, 0.37, 0.42, 0.46, 0.5, 0.6, 0.7, 0.74, 0.8];
      const seen = [];
      for (const f of marks) seen.push(await at(page, f));
      assert.equal(seen[0].on.length, 9, "nine scenario items in the chat");
      assert.equal(shown(seen[0]), 0, "nothing at the start");
      for (let i = 0; i < seen.length; i++) assert.ok(prefix(seen[i]), `items appear in their order (at ${marks[i]}: ${seen[i].on})`);
      for (let i = 1; i < seen.length; i++) assert.ok(shown(seen[i]) >= shown(seen[i - 1]), `more and more steps (at ${marks[i]})`);
      assert.equal(shown(seen.at(-1)), 9, "everything is there at the end");
      assert.ok(seen.at(-1).approve, "the approval card arrives last");
      assert.deepEqual([seen[4].count, seen[5].count, seen.at(-1).count], ["0", "1", "3"], "the task counter climbs: 0/4, 1/4 … 3/4");
      assert.ok(seen[8].steps > seen[7].steps, "the bots' live steps advance");
      // The right-hand panel (DetailsPanel's tabs), live with the scenario; on a phone, the same tabs as a strip.
      const phone = width < 600;
      assert.equal(seen[0].panel, !phone, "the details column is always there on a computer");
      assert.equal(seen[0].strip, phone, "on a phone, the tabs sit above the chat");
      assert.deepEqual(seen[0].tabs, ["Activité", "Tâches", "Bibliothèque"]);
      assert.deepEqual([seen[2].tab, seen[4].tab, seen[7].tab, seen[9].tab, seen.at(-1).tab], ["Activité", "Tâches", "Activité", "Bibliothèque", "Tâches"], "the tab follows the work");
      if (!phone) {
        const one = await at(page, 0.68);
        assert.deepEqual([seen[8].files, one.files, seen[9].files], [0, 1, 2], "files appear in the library as they are made");
        assert.deepEqual(seen[0].sections, ["À venir", "Pépites", "Incidents", "Ordinateur", "Mon ordinateur"], "Activité has the app's sections, in its order");
        assert.deepEqual(seen[0].buttons, ["Lancer la chasse aux pépites", "Se connecter à un site"]);
        assert.equal(seen[0].mine, "Mon ordinateurGérerRelie ton propre ordinateur pour que tes bots puissent le voir et l’utiliser, avec ton accord à chaque fois.Relier un ordinateur", "« Mon ordinateur » as in the app, not linked yet");
        assert.equal(seen[0].voice, "Appel vocal", "« Appel vocal », folded, below it");
        assert.deepEqual([seen[0].pc, seen[7].pc], ["Ordinateur Linux de LinaEn veille — se réveille au besoin", "Ordinateur Linux de AtlasAu travail"], "the computer wakes up while the researcher searches");
        assert.deepEqual([seen[0].preview, seen[7].preview, seen.at(-1).preview], [false, true, false], "the screen preview shows the price comparison during the search");
      }
      const end = await at(page, 0.86);
      assert.equal(end.tab, "Activité", "once the owner has decided, the panel is back on Activité");
      if (!phone) {
        assert.ok(end.linked && /MacBook Pro.*Relié.*Connecté/.test(end.mine), `« Mon ordinateur » is linked at the end (${end.mine})`);
        const fit = await page.evaluate(() => {
          const panel = document.querySelector(".wd-panel").getBoundingClientRect();
          const box = (s) => document.querySelector(`.wd-panel .wd-pane.is-on ${s}`)?.getBoundingClientRect();
          return { panel: panel.bottom, mine: box(".wd-mine-pc")?.bottom, voice: box(".wd-disclosure")?.bottom, screen: innerHeight };
        });
        assert.ok(fit.mine && fit.voice && fit.voice <= fit.panel && fit.voice <= fit.screen, `« Mon ordinateur » and « Appel vocal » fit in the panel (${JSON.stringify(fit)})`);
      }
      const back = await at(page, 0.3);
      assert.deepEqual(back.on, seen[2].on, "scrolling back takes the later steps away");
      const a11y = await page.evaluate(() => ({
        hidden: !!document.querySelector(".wd")?.closest("[aria-hidden=true]"),
        list: document.querySelectorAll(".ln-work-steps ol li").length,
        skip: document.querySelector(".ln-work-skip")?.getAttribute("href"),
        target: !!document.getElementById("ln-work-end"),
        focusable: document.querySelectorAll(".wd a, .wd button, .wd input, .wd [tabindex]").length,
      }));
      assert.ok(a11y.hidden, "the moving window is hidden from assistive tech");
      assert.equal(a11y.list, 6, "the scenario is an ordered list of six steps");
      assert.equal(a11y.skip, "#ln-work-end");
      assert.ok(a11y.target, "the skip link has a target after the section");
      assert.equal(a11y.focusable, 0, "nothing in the decorative window takes the focus");
    } finally { await ctx.close(); }
  });
}

test("reduced motion: a still composition, the final state and every step, no frame loop", { skip, timeout: 120_000 }, async () => {
  const { ctx, page } = await open({ reduced: true });
  try {
    await page.evaluate(() => document.querySelector(".ln-work").scrollIntoView());
    await page.waitForSelector(".wd-win", { timeout: 60_000 });
    await page.waitForTimeout(800);
    const s = await page.evaluate(() => {
      const sec = document.querySelector(".ln-work"), stage = document.querySelector(".ln-work-stage"), list = document.querySelector(".ln-work-steps");
      return {
        tall: sec.offsetHeight / innerHeight,
        sticky: getComputedStyle(stage).position,
        approve: document.querySelector(".wd-ask").classList.contains("is-on"),
        on: document.querySelectorAll(".wd-thread-in > .wd-item.is-on").length,
        listVisible: list.offsetWidth > 100 && list.offsetHeight > 100,
        items: list.querySelectorAll("li").length,
      };
    });
    assert.ok(s.tall < 2.5, `the section is not a tall scroll track (${s.tall.toFixed(1)} screens)`);
    assert.notEqual(s.sticky, "sticky");
    assert.ok(s.approve && s.on === 9, "the window shows the final state");
    assert.ok(s.listVisible && s.items === 6, "every step is listed, visibly");
    const f0 = await page.evaluate(() => window.__frames);
    await page.mouse.wheel(0, 300);
    await page.waitForTimeout(1200);
    const f1 = await page.evaluate(() => window.__frames);
    assert.ok(f1 - f0 < 12, `no frame loop (${f1 - f0} frames)`);
  } finally { await ctx.close(); }
});

test("the window's interface is in Palette H: no orange, no violet (characters keep their own colours)", { skip, timeout: 120_000 }, async () => {
  for (const theme of ["dark", "light"]) {
    const { ctx, page } = await open({ theme });
    try {
      await at(page, 0.58);
      await at(page, 0.8);
      const off = await page.evaluate(() => {
        const bad = [];
        const hue = (c) => {
          const m = /rgba?\(([\d.]+)[, ]+([\d.]+)[, ]+([\d.]+)(?:[, /]+([\d.]+))?/.exec(c);
          if (!m || (m[4] !== undefined && +m[4] < 0.2)) return null;
          const [r, g, b] = [m[1], m[2], m[3]].map((x) => x / 255);
          const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
          const s = max === min ? 0 : (max - min) / (1 - Math.abs(2 * l - 1));
          if (s < 0.45 || l < 0.12 || l > 0.92) return null;
          const h = ((max === r ? ((g - b) / (max - min)) % 6 : max === g ? (b - r) / (max - min) + 2 : (r - g) / (max - min) + 4) * 60 + 360) % 360;
          return h;
        };
        for (const el of document.querySelectorAll(".ln-work *")) {
          if (el.closest(".chr")) continue; // the characters' own colours
          const st = getComputedStyle(el);
          for (const prop of ["color", "background-color", "border-top-color"]) {
            const h = hue(st[prop]);
            if (h !== null && ((h >= 5 && h <= 50) || (h >= 245 && h <= 330))) bad.push(`${el.className} ${prop} ${st[prop]}`);
          }
        }
        return bad;
      });
      assert.deepEqual(off, [], `${theme}: orange or violet in the interface`);
    } finally { await ctx.close(); }
  }
});

for (const width of [1440, 390]) {
  test(`light theme: window, chat, cards and panel take the app's light look (${width} px)`, { skip, timeout: 120_000 }, async () => {
    const looks = {};
    for (const theme of ["light", "dark"]) {
      const { ctx, page } = await open({ theme, width, height: width < 600 ? 844 : 900 });
      try {
        await at(page, 0.86);
        looks[theme] = await page.evaluate(() => {
          const lum = (c) => { const m = /rgba?\(([\d.]+)[, ]+([\d.]+)[, ]+([\d.]+)/.exec(c); if (!m) return null; const [r, g, b] = [m[1], m[2], m[3]].map((x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
          const css = (s, pseudo) => { const e = document.querySelector(s); return e ? getComputedStyle(e, pseudo) : null; };
          return {
            theme: document.documentElement.dataset.theme,
            win: lum(css(".wd-win", "::before").backgroundColor),
            chat: lum(css(".wd-main", "::before").backgroundColor),
            text: lum(css(".wd-head-who").color),
            card: lum(css(".wd-ask").backgroundColor),
            bar: lum(css(".wd-composer").backgroundColor),
            page: lum(getComputedStyle(document.querySelector(".pub")).backgroundColor),
            panel: document.querySelector(".wd-panel .wd-mine-pc") ? lum(css(".wd-panel .wd-mine-pc .wd-screen-card").backgroundColor) : null,
          };
        });
      } finally { await ctx.close(); }
    }
    const L = looks.light, D = looks.dark;
    assert.equal(L.theme, "light");
    assert.equal(D.theme, "dark");
    for (const k of ["win", "chat", "card", "bar"]) {
      assert.ok(L[k] > 0.8, `light: ${k} is light (${L[k]})`);
      assert.ok(D[k] < 0.05, `dark: ${k} is dark (${D[k]})`);
    }
    assert.ok(L.text < 0.05 && D.text > 0.8, "the text follows the theme");
    assert.ok(Math.abs(L.win - L.page) < 0.1 && Math.abs(D.win - D.page) < 0.05, "the window sits on the page's own background, in both themes");
    if (width >= 600) assert.ok(L.panel > 0.8 && D.panel < 0.05, "the right-hand panel follows the theme");
  });
}
