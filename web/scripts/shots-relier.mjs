// Screenshots of « Mes appareils reliés » → « Relier cet ordinateur » (RelayLink.tsx) from the dev gallery
// (section=relais, fake data), at 390 and 1440 px: a browser on Windows (then « Rien ne s'est ouvert ? »), a phone,
// inside an older app (then « Relier quand même avec un code »), inside the app (not linked, after « Oui », a failure,
// asked from the app's menu, linked, linked to another account, relay too old), plus the folded code and the remedies.
//
//   node web/scripts/shots-relier.mjs [outDir]   (starts its own Vite dev server; needs Playwright's Chromium)
import { createServer } from "vite";
import { mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = resolve(process.argv[2] ?? join(ROOT, "../docs/screenshots/relier"));
mkdirSync(OUT, { recursive: true });
const server = await createServer({ root: ROOT, logLevel: "error", server: { port: 0, strictPort: false } });
await server.listen();
const base = server.resolvedUrls?.local?.[0] ?? `http://localhost:${server.config.server.port}/`;
const browser = await chromium.launch();
const STATES = [
  ["navigateur-windows", "os=windows"],
  ["telephone", "os=android"],
  ["ancienne-appli", "os=windows&desk=old"],
  ["appli-pas-reliee", "os=windows&desk=unlinked"],
  ["appli-erreur", "os=windows&desk=unlinked&deskanswer=unreachable"],
  ["appli-menu-relier", "os=windows&desk=unlinked&deskrequest=1"],
  ["appli-reliee", "os=windows&desk=linked"],
  ["appli-autre-compte", "os=windows&desk=other"],
  ["appli-trop-ancienne", "os=windows&desk=outdated"],
];
try {
  for (const [w, h] of [[390, 844], [1440, 900]]) {
    const mobile = w < 800;
    for (const [name, query] of STATES) {
      const ctx = await browser.newContext({ viewport: { width: w, height: h }, isMobile: mobile, hasTouch: mobile, locale: "fr-FR", colorScheme: "light" });
      const page = await ctx.newPage();
      await page.goto(`${base}?dev=gallery&embed=1&section=relais&theme=light&${query}`, { waitUntil: "networkidle" });
      await page.waitForSelector("#g-appareils .relay-pair");
      await page.waitForTimeout(400);
      await page.locator("#g-appareils .app-settings-pane").screenshot({ path: join(OUT, `${name}-${w}.png`) });
      if (name === "appli-pas-reliee") {
        await page.locator("#g-appareils .relay-big").click();
        await page.waitForSelector("#g-appareils .relay-done");
        await page.locator("#g-appareils .relay-pair").screenshot({ path: join(OUT, `appli-apres-oui-${w}.png`) });
      }
      if (name === "appli-erreur") {
        await page.locator("#g-appareils .relay-big").click();
        await page.waitForSelector("#g-appareils .relay-outcome");
        await page.locator("#g-appareils .relay-pair").screenshot({ path: join(OUT, `appli-erreur-apres-${w}.png`) });
        await page.getByRole("button", { name: "Relier avec un code" }).click();
        await page.locator("#g-appareils .relay-pair").screenshot({ path: join(OUT, `appli-erreur-code-${w}.png`) });
      }
      if (name === "appli-menu-relier") {
        await page.waitForSelector("#g-appareils .relay-done");
        await page.locator("#g-appareils .relay-pair").screenshot({ path: join(OUT, `appli-menu-relier-apres-${w}.png`) });
      }
      if (name === "ancienne-appli") {
        await page.getByRole("button", { name: "Relier quand même avec un code" }).click();
        await page.locator("#g-appareils .relay-pair").screenshot({ path: join(OUT, `ancienne-appli-code-${w}.png`) });
      }
      if (name === "navigateur-windows") {
        await page.getByRole("link", { name: "Ouvrir l’appli Sklubot" }).click();
        await page.locator("#g-appareils .relay-progress").screenshot({ path: join(OUT, `navigateur-ouverture-${w}.png`) }).catch(() => undefined);
        await page.waitForSelector("#g-appareils .relay-nothing", { timeout: 8000 });
        await page.locator("#g-appareils .relay-pair").screenshot({ path: join(OUT, `navigateur-rien-ouvert-${w}.png`) });
        await page.goto(`${base}?dev=gallery&embed=1&section=relais&theme=light&${query}`, { waitUntil: "networkidle" });
        await page.waitForSelector("#g-appareils .relay-pair");
        await page.locator("#g-appareils .relay-other").evaluateAll((els) => els.forEach((e) => { e.open = true; }));
        await page.locator("#g-appareils .relay-fallback").evaluateAll((els) => els.forEach((e) => { e.open = true; }));
        await page.locator("#g-appareils .relay-pair").screenshot({ path: join(OUT, `replis-ouverts-${w}.png`) });
        await page.locator("#g-appareils .gallery-page").nth(1).screenshot({ path: join(OUT, `remedes-${w}.png`) });
      }
      await ctx.close();
    }
  }
  // « Piloter mes bots depuis Claude Code »: the guide, then « Tester la connexion » and « Ça ne marche pas ? » opened.
  for (const [w, h] of [[390, 844], [1440, 900]]) {
    const mobile = w < 800;
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, isMobile: mobile, hasTouch: mobile, locale: "fr-FR", colorScheme: "light" });
    const page = await ctx.newPage();
    await page.goto(`${base}?dev=gallery&embed=1&section=relais&theme=light&os=mac`, { waitUntil: "networkidle" });
    await page.waitForSelector("#g-claude-code .claude-guide");
    await page.locator("#g-claude-code .claude-guide").screenshot({ path: join(OUT, `claude-code-${w}.png`) });
    await page.locator("#g-claude-code .claude-test .btn").click();
    await page.waitForSelector("#g-claude-code .claude-test .relay-linked");
    await page.locator("#g-claude-code .claude-help").evaluate((e) => { e.open = true; });
    await page.locator("#g-claude-code .claude-guide").screenshot({ path: join(OUT, `claude-code-teste-${w}.png`) });
    await ctx.close();
  }
  // Dark theme, desktop width, the browser view.
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "fr-FR", colorScheme: "dark" });
  const page = await ctx.newPage();
  await page.goto(`${base}?dev=gallery&embed=1&section=relais&theme=dark&os=windows`, { waitUntil: "networkidle" });
  await page.waitForSelector("#g-appareils .relay-pair");
  await page.waitForTimeout(400);
  await page.locator("#g-appareils .app-settings-pane").screenshot({ path: join(OUT, "navigateur-windows-sombre-1440.png") });
  await ctx.close();
} finally {
  await browser.close();
  await server.close();
}
console.log(`screenshots in ${OUT}`);
