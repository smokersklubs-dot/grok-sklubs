// Screenshots of the magpie audit items 2 and 5 (docs/audits/AUDIT-MAGPIE.md): the ready-made model providers
// (Settings → Models, ProviderPresets.tsx), a preset's form (Z.AI: « Créer une clé », model names, source) and
// « Masquage des secrets » (SecretMasking.tsx) with a tried text, from the dev gallery (section=masquage, fake data),
// at 390 and 1440 px, light and dark → docs/screenshots/masquage/.
//
//   node web/scripts/shots-masquage.mjs        (starts its own Vite dev server; needs Playwright's Chromium)
import { createServer } from "vite";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "../docs/screenshots/masquage");
mkdirSync(OUT, { recursive: true });
const server = await createServer({ root: ROOT, logLevel: "error", server: { port: 0, strictPort: false } });
await server.listen();
const base = server.resolvedUrls?.local?.[0] ?? `http://localhost:${server.config.server.port}/`;
const browser = await chromium.launch();
const problems = [];
try {
  for (const [w, h] of [[390, 844], [1440, 900]]) {
    for (const theme of ["light", "dark"]) {
      for (const view of ["presets", "form", "masking"]) {
        const mobile = w < 800;
        const ctx = await browser.newContext({ viewport: { width: w, height: h }, isMobile: mobile, hasTouch: mobile, locale: "fr-FR", colorScheme: theme });
        const page = await ctx.newPage();
        await page.goto(`${base}?dev=gallery&embed=1&section=masquage&theme=${theme}${view === "masking" ? "&view=masking" : ""}`, { waitUntil: "networkidle" });
        if (view === "masking") {
          await page.waitForSelector(".mask-try textarea");
          await page.fill(".mask-try textarea", "Déploie avec OPENAI_API_KEY=sk-proj-exemple-0123456789abcdefghij puis préviens-moi.");
          await page.click(".mask-try button[type=submit]");
          await page.waitForSelector(".mask-preview");
        } else {
          await page.waitForSelector(".preset-grid");
          if (view === "form") {
            await page.locator(".preset-tile", { hasText: "Z.AI" }).getByRole("button").click();
            await page.waitForSelector(".preset-hints");
          }
        }
        await page.waitForTimeout(300);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        if (overflow > 1) problems.push(`horizontal overflow ${overflow}px at ${w} ${theme} ${view}`);
        await page.locator("#g-masquage").screenshot({ path: join(OUT, `masquage-${view}-${w}-${theme}.png`) });
        await ctx.close();
      }
    }
  }
} finally {
  await browser.close();
  await server.close();
}
if (problems.length) { console.log(problems.join("\n")); process.exitCode = 1; }
console.log(`screenshots in ${OUT}`);
