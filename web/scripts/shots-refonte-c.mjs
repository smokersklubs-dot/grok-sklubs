// Screenshots of the redesign, lot C (docs/experience/MISE-EN-OEUVRE.md « Lot C ») from the dev gallery (section=app:
// the real shell on SAMPLE data, dev/atelierFixtures.ts and commandFixtures.ts): the Atelier of a création — Aperçu,
// Code, Versions with a comparison, the banner of a version made by a bot while a draft waits, the conflict after
// « Enregistrer » —, an agent's profile, and the companions at 24, 40 and 80 px with their state; at 1440 and 390 px,
// light and dark, plus Arabic (right to left) at 390 px. Reduced motion is on (the state must stay readable).
//
//   node web/scripts/shots-refonte-c.mjs [out-dir]     (starts its own Vite dev server; needs Playwright's Chromium)
//   default out-dir: docs/screenshots/refonte-c
import { createServer } from "vite";
import { mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = resolve(process.argv[2] ?? join(ROOT, "../docs/screenshots/refonte-c"));
mkdirSync(OUT, { recursive: true });
const server = await createServer({ root: ROOT, configFile: join(ROOT, "vite.config.ts"), logLevel: "error", server: { port: 0, strictPort: false, hmr: false } });
await server.listen();
const base = server.resolvedUrls?.local?.[0] ?? `http://localhost:${server.config.server.port}/`;
const browser = await chromium.launch();
const SITE = "view=creations&creation=demo_cre_site";
const SCREENS = [
  { name: "atelier-apercu", q: SITE, wait: ".atelier .atelier-frame" },
  { name: "atelier-code", q: SITE, wait: ".atelier-tabs", tab: 1, then: ".code-editor-area" },
  { name: "atelier-versions", q: SITE, wait: ".atelier-tabs", tab: 2, then: ".version-list", compare: true, full: true },
  { name: "atelier-nouvelle-version", q: `${SITE}&draft=1`, wait: ".atelier-banner" },
  { name: "atelier-conflit", q: `${SITE}&draft=1`, wait: ".atelier-banner", save: true },
  { name: "agent-profil", q: "view=agents&agent=cmd_juno", wait: ".agent-hero", full: true },
  { name: "agents", q: "view=agents", wait: ".team-card" },
  { name: "compagnons-tailles", q: "sizes=1", wait: ".home-section" },
];
const shots = [];
const problems = [];
try {
  const run = async (w, h, theme, ui, screens) => {
    const mobile = w < 721;
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, isMobile: mobile, hasTouch: mobile, locale: "fr-FR", colorScheme: theme, reducedMotion: "reduce" });
    for (const s of screens) {
      const page = await ctx.newPage();
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto(`${base}?dev=gallery&embed=1&section=app&lang=fr&theme=${theme}${ui ? `&ui=${ui}` : ""}&${s.q}`, { waitUntil: "networkidle" });
      await page.waitForSelector(s.wait, { timeout: 15_000 });
      if (s.tab != null) { await page.locator(".atelier-tab").nth(s.tab).click(); await page.waitForSelector(s.then, { timeout: 10_000 }); }
      if (s.compare) { await page.locator(".version-row").last().locator(".version-actions button").first().click(); await page.waitForSelector(".atelier-diff", { timeout: 10_000 }); }
      if (s.save) { await page.locator(".atelier-head .btn-primary").click(); await page.waitForSelector(".atelier-conflict", { timeout: 10_000 }); }
      await page.waitForTimeout(700);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      if (overflow > 1) problems.push(`${s.name} ${w} ${theme}${ui ? ` ${ui}` : ""}: ${overflow}px horizontal overflow`);
      const file = join(OUT, `${s.name}-${w}-${theme}${ui ? `-${ui}` : ""}.png`);
      if (s.full) {
        // The destination page scrolls inside .dest-body: let it grow to its content for a whole-page picture.
        await page.addStyleTag({ content: ".dest-body{overflow:visible!important;flex:none!important}.main,.shell,body,html,#root{height:auto!important;max-height:none!important;overflow:visible!important}" });
        await page.waitForTimeout(200);
      }
      await page.screenshot({ path: file, fullPage: !!s.full });
      shots.push(file);
      if (errors.length) problems.push(`${s.name} ${w} ${theme}: ${errors.join(" | ")}`);
      await page.close();
    }
    await ctx.close();
  };
  for (const [w, h] of [[1440, 900], [390, 844]]) {
    for (const theme of ["light", "dark"]) await run(w, h, theme, null, SCREENS);
  }
  await run(390, 844, "light", "ar", SCREENS);
} finally {
  await browser.close();
  await server.close();
}
for (const p of problems) console.error(p);
console.log(`${shots.length} screenshots in ${OUT}`);
