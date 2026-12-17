// Screenshots of the new languages on the real shell of the dev gallery (sample data): Accueil, Missions, the video
// studio and the language picker in Settings, Arabic (right to left) at 1440 and 390 px, Japanese and Hindi at 1440 px.
//   node web/scripts/shots-langues-main.mjs <out-dir>
// Starts its own Vite dev server; needs Playwright's Chromium. Reports horizontal overflow and page errors.
import { createServer } from "vite";
import { mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = resolve(process.argv[2] ?? join(ROOT, "../docs/screenshots/langues"));
mkdirSync(OUT, { recursive: true });
const SCREENS = [
  { name: "accueil", q: "section=app&mock=xfield&view=home", wait: ".xf-stat" },
  { name: "missions", q: "section=app&mock=xfield&view=missions", wait: ".mission-card" },
  { name: "studio", q: "section=studio", wait: ".studio-room, .studio" },
  { name: "reglages-langue", q: "section=app&mock=xfield&settings=general", wait: ".lang-choices" },
];
const RUNS = [["ar", 1440, 900], ["ar", 390, 844], ["ja", 1440, 900], ["hi", 1440, 900]];
const server = await createServer({ root: ROOT, configFile: join(ROOT, "vite.config.ts"), logLevel: "error", server: { port: 0, strictPort: false, hmr: false } });
await server.listen();
const base = server.resolvedUrls?.local?.[0] ?? `http://localhost:${server.config.server.port}/`;
const browser = await chromium.launch();
const problems = [];
let count = 0;
try {
  for (const [ui, w, h] of RUNS) {
    const mobile = w < 721;
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: mobile ? 2 : 1, isMobile: mobile, hasTouch: mobile, locale: ui, colorScheme: "light", reducedMotion: "reduce" });
    await ctx.addInitScript((l) => { try { localStorage.setItem("sklubot.locale", l); } catch { /* none */ } }, ui);
    for (const s of SCREENS) {
      const page = await ctx.newPage();
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto(`${base}?dev=gallery&embed=1&lang=en&theme=light&ui=${ui}&${s.q}`, { waitUntil: "networkidle" });
      try { await page.waitForSelector(s.wait, { timeout: 15_000 }); } catch { problems.push(`${s.name} ${ui} ${w}: ${s.wait} never showed`); }
      await page.waitForTimeout(1200);
      const info = await page.evaluate(() => ({ dir: document.documentElement.dir, lang: document.documentElement.lang, overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth }));
      if (info.lang !== ui) problems.push(`${s.name} ${ui} ${w}: <html lang="${info.lang}">`);
      if ((ui === "ar") !== (info.dir === "rtl")) problems.push(`${s.name} ${ui} ${w}: dir="${info.dir}"`);
      if (info.overflow > 1) problems.push(`${s.name} ${ui} ${w}: ${info.overflow}px horizontal overflow`);
      await page.screenshot({ path: join(OUT, `${s.name}-${ui}-${w}.png`) });
      count++;
      if (errors.length) problems.push(`${s.name} ${ui} ${w}: ${errors.join(" | ")}`);
      await page.close();
    }
    await ctx.close();
  }
} finally {
  await browser.close();
  await server.close();
}
for (const p of problems) console.error(p);
console.log(`${count} screenshots in ${OUT}${problems.length ? `, ${problems.length} problem(s)` : ""}`);
