// Screenshots of « Constellation de l'équipe » from the dev gallery (section=constellation, the demo team of 120 bots):
// the app shell at 1440 px light and dark, a bot hovered, the list alternative, the phone at 390 px, and the landing
// page's section « Ton équipe, en direct ». Out: $SHOTS_OUT, else docs/screenshots/constellation/.
//
//   node web/scripts/shots-constellation.mjs        (starts its own Vite dev server; needs Playwright's Chromium)
import { createServer } from "vite";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = process.env.SHOTS_OUT || join(ROOT, "../docs/screenshots/constellation");
const ONLY = process.env.SHOTS_ONLY || "";
mkdirSync(OUT, { recursive: true });
const server = await createServer({ root: ROOT, logLevel: "error", server: { port: 0, strictPort: false } });
await server.listen();
const base = server.resolvedUrls?.local?.[0] ?? `http://localhost:${server.config.server.port}/`;
const browser = await chromium.launch();
const shot = async (name, { w, h, theme = "light", q = "", mobile = false, reduced = false, then }) => {
  if (ONLY && !name.includes(ONLY)) return;
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, isMobile: mobile, hasTouch: mobile, locale: "fr-FR", colorScheme: theme, reducedMotion: reduced ? "reduce" : "no-preference" });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.error(`${name}: ${e.message}`));
  await page.goto(`${base}?dev=gallery&embed=1&theme=${theme}&${q}`, { waitUntil: "networkidle" });
  await page.waitForTimeout(Number(process.env.SHOTS_WAIT || 6000));
  if (then) await then(page);
  await page.screenshot({ path: join(OUT, `${name}.png`), type: "png" });
  await ctx.close();
};
try {
  await shot("desktop-1440-dark", { w: 1440, h: 900, theme: "dark", q: "section=constellation" });
  await shot("desktop-1440-light", { w: 1440, h: 900, theme: "light", q: "section=constellation" });
  await shot("desktop-1440-hover", { w: 1440, h: 900, theme: "dark", q: "section=constellation", then: async (page) => {
    const box = await page.locator(".cst-canvas").boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.waitForTimeout(400);
  } });
  await shot("desktop-1440-list", { w: 1440, h: 900, theme: "light", q: "section=constellation&list=1" });
  await shot("phone-390-dark", { w: 390, h: 844, theme: "dark", q: "section=constellation", mobile: true });
  await shot("phone-390-light", { w: 390, h: 844, theme: "light", q: "section=constellation", mobile: true });
  for (const theme of ["dark", "light"]) {
    await shot(`landing-${theme}`, { w: 1440, h: 900, theme, q: "section=landing", then: async (page) => { await page.locator("#live").scrollIntoViewIfNeeded(); await page.evaluate(() => document.getElementById("live")?.scrollIntoView({ block: "start" })); await page.waitForTimeout(3000); } });
  }
  await shot("landing-390", { w: 390, h: 844, theme: "dark", q: "section=landing", mobile: true, then: async (page) => { await page.evaluate(() => document.getElementById("live")?.scrollIntoView({ block: "start" })); await page.waitForTimeout(3000); } });
} finally {
  await browser.close();
  await server.close();
}
console.log(`screenshots in ${OUT}`);
