// Screenshots of the redesign, lot A (docs/experience/MISE-EN-OEUVRE.md) from the dev gallery (section=app: the real
// shell on fake data): Accueil, a conversation, Agents, Applications, Réglages and the phone's « Plus » sheet, at 1440,
// 768 and 390 px, light and dark, plus Arabic (right to left) at 390 px.
//
//   node web/scripts/shots-refonte.mjs [out-dir]     (starts its own Vite dev server; needs Playwright's Chromium)
//   default out-dir: docs/screenshots/refonte
import { createServer } from "vite";
import { mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = resolve(process.argv[2] ?? join(ROOT, "../docs/screenshots/refonte"));
mkdirSync(OUT, { recursive: true });
const server = await createServer({ root: ROOT, configFile: join(ROOT, "vite.config.ts"), logLevel: "error", server: { port: 0, strictPort: false, hmr: false } });
await server.listen();
const base = server.resolvedUrls?.local?.[0] ?? `http://localhost:${server.config.server.port}/`;
const browser = await chromium.launch();
const SCREENS = [
  { name: "accueil", q: "view=home", wait: ".home-view" },
  { name: "conversation", q: "view=conversations", wait: ".composer" },
  { name: "agents", q: "view=agents", wait: ".team-card" },
  { name: "applications", q: "view=apps", wait: ".cap-row" },
  { name: "reglages", q: "settings=general", wait: ".app-settings" },
];
const shots = [];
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
      if (s.plus) { await page.click('.phone-bar [data-dest="more"]'); await page.waitForSelector(".plus-sheet"); }
      await page.waitForTimeout(600);
      const file = join(OUT, `${s.name}-${w}-${theme}${ui ? `-${ui}` : ""}.png`);
      await page.screenshot({ path: file });
      shots.push(file);
      if (errors.length) console.error(`${s.name} ${w} ${theme}: ${errors.join(" | ")}`);
      await page.close();
    }
    await ctx.close();
  };
  for (const [w, h] of [[1440, 900], [768, 1024], [390, 844]]) {
    for (const theme of ["light", "dark"]) {
      await run(w, h, theme, null, w === 390 ? [...SCREENS, { name: "plus", q: "view=home", wait: ".phone-bar", plus: true }] : SCREENS);
    }
  }
  await run(390, 844, "light", "ar", [{ name: "accueil", q: "view=home", wait: ".home-view" }, { name: "plus", q: "view=home", wait: ".phone-bar", plus: true }, { name: "conversation", q: "view=conversations", wait: ".composer" }]);
} finally {
  await browser.close();
  await server.close();
}
console.log(`${shots.length} screenshots in ${OUT}`);
