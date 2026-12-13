// Screenshots of the « Premium Light X-Field » pages (docs/experience/XFIELD-PAGES.md) from the dev gallery (section=app:
// the real shell on SAMPLE data). Two modes:
//
//   node web/scripts/shots-xfield.mjs compare <out-dir>   each page at 1586×992 (the size of the owner's mockups), light
//                                                         theme, French; web/scripts/xfield-compare.py then builds the
//                                                         side-by-side, the 50 % overlay and the diff score.
//   node web/scripts/shots-xfield.mjs pages <out-dir>     each page at 1440 light, 1440 dark, 390 light and 390 Arabic,
//                                                         plus the production studios.
//
// Starts its own Vite dev server; needs Playwright's Chromium. Motion is reduced so the pictures are stable.
import { createServer } from "vite";
import { mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const MODE = process.argv[2] === "pages" ? "pages" : "compare";
const OUT = resolve(process.argv[3] ?? join(ROOT, "../docs/screenshots/xfield"));
const ONLY = process.argv[4]?.split(",") ?? null;
mkdirSync(OUT, { recursive: true });

export const PAGES = [
  { name: "accueil", q: "view=home", wait: ".xf-stat" },
  { name: "missions", q: "view=missions", wait: ".mission-card" },
  { name: "agents", q: "view=agents", wait: ".team-card" },
  { name: "applications", q: "view=apps", wait: ".app-card" },
  { name: "connaissances", q: "view=knowledge", wait: ".readers-table" },
  { name: "atelier", q: "view=creations&creation=demo_cre_site", wait: ".atelier" },
];
const STUDIOS = [
  { name: "automatisations", q: "view=workflows", wait: ".main" },
  { name: "social", q: "view=social", wait: ".main" },
  { name: "design", q: "view=design", wait: ".main" },
  { name: "3d", q: "view=studio-3d", wait: ".main" },
  { name: "developer", q: "view=developer", wait: ".main" },
];

const server = await createServer({ root: ROOT, configFile: join(ROOT, "vite.config.ts"), logLevel: "error", server: { port: 0, strictPort: false, hmr: false } });
await server.listen();
const base = server.resolvedUrls?.local?.[0] ?? `http://localhost:${server.config.server.port}/`;
const browser = await chromium.launch();
const problems = [];
let count = 0;
try {
  const run = async (w, h, theme, ui, screens, suffix, dpr) => {
    const mobile = w < 721;
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: dpr, isMobile: mobile, hasTouch: mobile, locale: "fr-FR", colorScheme: theme, reducedMotion: "reduce" });
    for (const s of screens) {
      if (ONLY && !ONLY.includes(s.name)) continue;
      const page = await ctx.newPage();
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto(`${base}?dev=gallery&embed=1&section=app&mock=xfield&lang=fr&theme=${theme}${ui ? `&ui=${ui}` : ""}&${s.q}`, { waitUntil: "networkidle" });
      try { await page.waitForSelector(s.wait, { timeout: 15_000 }); } catch { problems.push(`${s.name} ${w} ${theme}${ui ? ` ${ui}` : ""}: ${s.wait} never showed`); }
      await page.waitForTimeout(900);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      if (overflow > 1) problems.push(`${s.name} ${w} ${theme}${ui ? ` ${ui}` : ""}: ${overflow}px horizontal overflow`);
      await page.screenshot({ path: join(OUT, `${s.name}${suffix}.png`) });
      count++;
      if (errors.length) problems.push(`${s.name} ${w} ${theme}: ${errors.join(" | ")}`);
      await page.close();
    }
    await ctx.close();
  };
  if (MODE === "compare") await run(1586, 992, "light", null, PAGES, "", 1);
  else {
    const all = [...PAGES, ...STUDIOS];
    await run(1440, 900, "light", null, all, "-1440-light", 1);
    await run(1440, 900, "dark", null, all, "-1440-dark", 1);
    await run(390, 844, "light", null, all, "-390-light", 2);
    await run(390, 844, "light", "ar", all, "-390-ar", 2);
  }
} finally {
  await browser.close();
  await server.close();
}
for (const p of problems) console.error(p);
console.log(`${count} screenshots in ${OUT}`);
