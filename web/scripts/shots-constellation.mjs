// Screenshots of « Constellation de l'équipe » from the dev gallery (section=constellation, the demo team of 120 bots,
// teammates messaging each other: &live=1): the app shell at 1440 px light and dark, a bot hovered, the list
// alternative, the phone at 390 px, the landing page's section « Ton équipe, en direct », and a 10-second video of the
// movement (1440 light, constellation-motion.webm). Out: $SHOTS_OUT, else docs/screenshots/constellation/.
//
//   node web/scripts/shots-constellation.mjs        (starts its own Vite dev server; needs Playwright's Chromium)
import { createServer } from "vite";
import { mkdirSync, renameSync } from "node:fs";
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
const shot = async (name, { w, h, theme = "light", q = "", mobile = false, reduced = false, then, video = false }) => {
  if (ONLY && !name.includes(ONLY)) return;
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: video ? 1 : 2, ...(video ? { recordVideo: { dir: OUT, size: { width: w, height: h } } } : {}), isMobile: mobile, hasTouch: mobile, locale: "fr-FR", colorScheme: theme, reducedMotion: reduced ? "reduce" : "no-preference" });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.error(`${name}: ${e.message}`));
  await page.goto(`${base}?dev=gallery&embed=1&theme=${theme}&${q}`, { waitUntil: "networkidle" });
  await page.waitForTimeout(Number(process.env.SHOTS_WAIT || 6000));
  if (then) await then(page);
  if (!video) await page.screenshot({ path: join(OUT, `${name}.png`), type: "png" });
  await ctx.close();
  if (video) renameSync(await page.video().path(), join(OUT, `${name}.webm`));
};
/** Hovers a bot away from the centre (one that has partners lights their ways). */
const hoverBot = async (page) => {
  const box = await page.locator(".cst-canvas").boundingBox();
  for (const [dx, dy] of [[-150, -110], [170, 90], [-210, 60], [120, -150], [0, 0]]) {
    await page.mouse.move(box.x + box.width / 2 + dx, box.y + box.height / 2 + dy, { steps: 4 });
    await page.waitForTimeout(250);
    if (await page.locator(".cst-tip").count()) break;
    for (let r = 10; r <= 50; r += 10) {
      for (let a = 0; a < 6.28; a += 0.8) {
        await page.mouse.move(box.x + box.width / 2 + dx + Math.cos(a) * r, box.y + box.height / 2 + dy + Math.sin(a) * r);
        if (await page.locator(".cst-tip").count()) break;
      }
      if (await page.locator(".cst-tip").count()) break;
    }
    if (await page.locator(".cst-tip").count()) break;
  }
  await page.waitForTimeout(600);
};
try {
  await shot("desktop-1440-dark", { w: 1440, h: 900, theme: "dark", q: "section=constellation&live=1" });
  await shot("desktop-1440-light", { w: 1440, h: 900, theme: "light", q: "section=constellation&live=1" });
  await shot("desktop-1440-hover", { w: 1440, h: 900, theme: "light", q: "section=constellation", then: hoverBot });
  await shot("desktop-1440-hover-dark", { w: 1440, h: 900, theme: "dark", q: "section=constellation", then: hoverBot });
  await shot("desktop-1440-list", { w: 1440, h: 900, theme: "light", q: "section=constellation&list=1" });
  await shot("phone-390-dark", { w: 390, h: 844, theme: "dark", q: "section=constellation&live=1", mobile: true });
  await shot("phone-390-light", { w: 390, h: 844, theme: "light", q: "section=constellation&live=1", mobile: true });
  await shot("constellation-motion", { w: 1440, h: 900, theme: "light", q: "section=constellation&live=1", video: true, then: async (page) => { await page.waitForTimeout(10000); } });
  for (const theme of ["dark", "light"]) {
    await shot(`landing-${theme}`, { w: 1440, h: 900, theme, q: "section=landing", then: async (page) => { await page.locator("#live").scrollIntoViewIfNeeded(); await page.evaluate(() => document.getElementById("live")?.scrollIntoView({ block: "start" })); await page.waitForTimeout(3000); } });
  }
  await shot("landing-390", { w: 390, h: 844, theme: "dark", q: "section=landing", mobile: true, then: async (page) => { await page.evaluate(() => document.getElementById("live")?.scrollIntoView({ block: "start" })); await page.waitForTimeout(3000); } });
} finally {
  await browser.close();
  await server.close();
}
console.log(`screenshots in ${OUT}`);
