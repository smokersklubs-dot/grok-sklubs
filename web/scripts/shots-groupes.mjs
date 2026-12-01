// Screenshots of the model groups, the quota gauge per key and the usage page's « Clé utilisée » (ModelGroups.tsx,
// KeyQuota.tsx, UsageKeys.tsx), from the dev gallery (section=groupes, fake data; long=1 for long names), at 390 and
// 1440 px, light and dark, with the group editor open → docs/screenshots/model-groups/.
//
//   node web/scripts/shots-groupes.mjs        (starts its own Vite dev server; needs Playwright's Chromium)
import { createServer } from "vite";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "../docs/screenshots/model-groups");
mkdirSync(OUT, { recursive: true });
const server = await createServer({ root: ROOT, logLevel: "error", server: { port: 0, strictPort: false } });
await server.listen();
const base = server.resolvedUrls?.local?.[0] ?? `http://localhost:${server.config.server.port}/`;
const browser = await chromium.launch();
try {
  for (const [w, h] of [[390, 844], [1440, 900]]) {
    for (const theme of ["light", "dark"]) {
      for (const long of [0, 1]) {
        const mobile = w < 800;
        const ctx = await browser.newContext({ viewport: { width: w, height: h }, isMobile: mobile, hasTouch: mobile, locale: "fr-FR", colorScheme: theme });
        const page = await ctx.newPage();
        await page.goto(`${base}?dev=gallery&embed=1&section=groupes&theme=${theme}${long ? "&long=1" : ""}`, { waitUntil: "networkidle" });
        await page.waitForSelector(".model-group-row");
        await page.waitForSelector(".key-quota-row");
        // The editor: a new free group with two free models, set as the free plan's default.
        await page.getByRole("button", { name: "Nouveau groupe" }).click();
        await page.locator(".model-group-editor input.input").first().fill("gratuit-du-soir");
        const pick = page.locator(".model-group-editor select.input").nth(1);
        await page.locator(".model-group-editor input[type=checkbox]").first().check();
        for (const ref of ["orfree:google/gemma-4-31b-it:free", "orfree:openrouter/free"]) {
          await pick.selectOption(ref);
          await page.locator(".model-group-editor .fallback-add button").click();
        }
        await page.locator(".model-group-editor input[type=checkbox]").nth(1).check();
        await page.waitForTimeout(300);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        if (overflow > 1) console.log(`horizontal overflow ${overflow}px at ${w} ${theme} long=${long}`);
        const tag = `${w}-${theme}${long ? "-long" : ""}`;
        await page.locator(".key-quota").screenshot({ path: join(OUT, `quota-${tag}.png`) });
        await page.locator(".model-groups").screenshot({ path: join(OUT, `groups-${tag}.png`) });
        await page.locator("#g-groupes").screenshot({ path: join(OUT, `all-${tag}.png`) });
        await ctx.close();
      }
    }
  }
} finally {
  await browser.close();
  await server.close();
}
console.log(`screenshots in ${OUT}`);
