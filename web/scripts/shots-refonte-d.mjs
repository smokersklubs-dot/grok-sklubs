// Screenshots of the redesign, lot D (docs/experience/MISE-EN-OEUVRE.md « Lot D ») from the dev gallery (section=app:
// the real shell on SAMPLE data, dev/appsKnowledgeFixtures.ts — capability states computed with the server's own rules):
// Applications (the catalogue, one app's page), Connaissances (the sources, a source with the provenance of its notes),
// an agent's capabilities from the server on its profile, and the Agents page; at 1440 and 390 px, light and dark, plus
// Arabic (right to left) at 390 px. Reduced motion is on.
//
//   node web/scripts/shots-refonte-d.mjs [out-dir]     (starts its own Vite dev server; needs Playwright's Chromium)
//   default out-dir: docs/screenshots/refonte-d
import { createServer } from "vite";
import { mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = resolve(process.argv[2] ?? join(ROOT, "../docs/screenshots/refonte-d"));
mkdirSync(OUT, { recursive: true });
const server = await createServer({ root: ROOT, configFile: join(ROOT, "vite.config.ts"), logLevel: "error", server: { port: 0, strictPort: false, hmr: false } });
await server.listen();
const base = server.resolvedUrls?.local?.[0] ?? `http://localhost:${server.config.server.port}/`;
const browser = await chromium.launch();
const SCREENS = [
  { name: "applications", q: "view=apps", wait: ".app-grid .app-card", full: true },
  { name: "application-gmail", q: "view=apps&app=demo_nac_gmail", wait: ".app-log-line", full: true },
  { name: "application-telephonie", q: "view=apps&app=telephony", wait: ".app-log-line" },
  { name: "connaissances", q: "view=knowledge", wait: ".readers-table", full: true },
  { name: "connaissances-source", q: "view=knowledge&source=memory-cmd_juno", wait: ".k-origin", full: true },
  { name: "agent-capacites", q: "view=agents&agent=cmd_juno", wait: "#agent-capabilities .cap-row", element: "#agent-capabilities" },
  { name: "agents", q: "view=agents", wait: ".team-card-caps" },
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
      try { if(s.name==="agents"){await page.waitForSelector(".team-card-details summary",{timeout:15000});await page.locator(".team-card-details summary").first().click();} await page.waitForSelector(s.wait, { timeout: 15_000 }); } catch { problems.push(`${s.name} ${w} ${theme}${ui ? ` ${ui}` : ""}: ${s.wait} never showed`); }
      await page.waitForTimeout(700);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      if (overflow > 1) problems.push(`${s.name} ${w} ${theme}${ui ? ` ${ui}` : ""}: ${overflow}px horizontal overflow`);
      const file = join(OUT, `${s.name}-${w}-${theme}${ui ? `-${ui}` : ""}.png`);
      if (s.full || s.element) {
        // The destination page scrolls inside .dest-body: let it grow to its content for a whole-page picture.
        await page.addStyleTag({ content: ".dest-body{overflow:visible!important;flex:none!important}.main,.shell,body,html,#root{height:auto!important;max-height:none!important;overflow:visible!important}" });
        await page.waitForTimeout(200);
      }
      if (s.element) await page.locator(s.element).screenshot({ path: file });
      else await page.screenshot({ path: file, fullPage: !!s.full });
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
