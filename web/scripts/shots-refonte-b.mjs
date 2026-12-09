// Screenshots of the redesign, lot B (docs/experience/MISSIONS-CREATIONS.md, MISE-EN-OEUVRE.md) from the dev gallery
// (section=app: the real shell on SAMPLE data, dev/workFixtures.ts): Missions and a mission's page, Créations and a
// création's page, a conversation with its mission chip, and on a phone the conversation's Discussion / Travail /
// Résultat — at 1440 and 390 px, light and dark, plus Arabic (right to left) at 390 px.
//
//   node web/scripts/shots-refonte-b.mjs [out-dir]     (starts its own Vite dev server; needs Playwright's Chromium)
//   default out-dir: docs/screenshots/refonte-b
import { createServer } from "vite";
import { mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = resolve(process.argv[2] ?? join(ROOT, "../docs/screenshots/refonte-b"));
mkdirSync(OUT, { recursive: true });
const server = await createServer({ root: ROOT, configFile: join(ROOT, "vite.config.ts"), logLevel: "error", server: { port: 0, strictPort: false, hmr: false } });
await server.listen();
const base = server.resolvedUrls?.local?.[0] ?? `http://localhost:${server.config.server.port}/`;
const browser = await chromium.launch();
const SCREENS = [
  { name: "missions", q: "view=missions", wait: ".missions-view .work-card" },
  { name: "mission", q: "view=missions&mission=demo_mis_pack", wait: ".mission-page[data-mission] .work-activity" },
  { name: "creations", q: "view=creations", wait: ".creations-view .creation-card" },
  { name: "creation", q: "view=creations&creation=demo_cre_pack", wait: ".creation-page .version-text" },
  { name: "conversation", q: "view=conversations", wait: ".composer", chip: true },
];
const PHONE = [
  { name: "travail", q: "view=conversations", wait: ".surface-tabs", tab: "work", then: ".surface-body .mission-page[data-mission]" },
  { name: "resultat", q: "view=conversations", wait: ".surface-tabs", tab: "result", then: ".surface-body .creation-card" },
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
      if (s.chip && !mobile) await page.waitForSelector(".chat-head .mission-chip", { timeout: 10_000 });
      if (s.tab) { await page.click(`#surface-tab-${s.tab}`); await page.waitForSelector(s.then, { timeout: 10_000 }); }
      await page.waitForTimeout(700);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      if (overflow > 1) problems.push(`${s.name} ${w} ${theme}${ui ? ` ${ui}` : ""}: ${overflow}px horizontal overflow`);
      const file = join(OUT, `${s.name}-${w}-${theme}${ui ? `-${ui}` : ""}.png`);
      await page.screenshot({ path: file });
      shots.push(file);
      if (errors.length) problems.push(`${s.name} ${w} ${theme}: ${errors.join(" | ")}`);
      await page.close();
    }
    await ctx.close();
  };
  for (const [w, h] of [[1440, 900], [390, 844]]) {
    for (const theme of ["light", "dark"]) await run(w, h, theme, null, w === 390 ? [...SCREENS, ...PHONE] : SCREENS);
  }
  await run(390, 844, "light", "ar", [...SCREENS, ...PHONE]);
} finally {
  await browser.close();
  await server.close();
}
for (const p of problems) console.error(p);
console.log(`${shots.length} screenshots in ${OUT}`);
