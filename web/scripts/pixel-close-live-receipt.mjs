// Capture real authenticated views from a Pixel Close candidate build. No fixtures or reference images are mounted.
import { chromium } from "playwright";
import { mkdirSync, writeFileSync, existsSync } from "node:fs";
import { resolve, join } from "node:path";
const raw = process.env.SKLU_QA_ORIGIN;
const storageState = process.env.SKLU_QA_STORAGE_STATE;
const commit = process.env.SKLU_QA_COMMIT;
if (!raw || !storageState || !existsSync(storageState) || !/^[0-9a-f]{40}$/.test(commit ?? "") || process.env.SKLU_QA_SYNTHETIC_ACCOUNT !== "1") {
  throw new Error("Set SKLU_QA_ORIGIN, SKLU_QA_STORAGE_STATE, SKLU_QA_COMMIT and SKLU_QA_SYNTHETIC_ACCOUNT=1 for an isolated non-production test account.");
}
const origin = new URL(raw);
if (origin.username || origin.password || !["http:", "https:"].includes(origin.protocol) || origin.pathname !== "/" || origin.search || origin.hash) throw new Error("Use a bare QA origin.");
const out = resolve(process.argv[2] ?? "artifacts/pixel-close-live");
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const report = { commit, mode: "real_authenticated_qa", viewport: [1320, 826], browser: browser.version(), locale: "fr-FR", theme: "light", pixelQualification: "not_checked", screens: [] };
const cases = [
  ["01-accueil", "home", ".home-view, .final-home"],
  ["02-applications", "apps", ".apps-view"],
  ["03-connaissances", "knowledge", ".knowledge-view"],
  ["05-agents", "agents", ".agents-view"],
];
try {
  const context = await browser.newContext({ baseURL: origin.origin, storageState, viewport: { width: 1320, height: 826 }, deviceScaleFactor: 1, locale: "fr-FR", timezoneId: "Europe/Paris", colorScheme: "light", reducedMotion: "reduce" });
  const session = await context.request.get("/api/me");
  if (!session.ok() || !(await session.json()).user?.id) throw new Error("No authenticated QA account.");
  for (const [screen, view, selector] of cases) {
    const page = await context.newPage();
    const errors = [];
    const failedRequests = [];
    page.on("pageerror", e => errors.push(e.message));
    page.on("response", r => { if (new URL(r.url()).origin === origin.origin && new URL(r.url()).pathname.startsWith("/api/") && r.status() >= 400) failedRequests.push({ path: new URL(r.url()).pathname, status: r.status() }); });
    try {
      await page.goto("/?view=" + view, { waitUntil: "domcontentloaded" });
      await page.locator(selector).first().waitFor({ state: "visible", timeout: 30000 });
      await page.evaluate(() => document.fonts.ready);
      // Wait for essential requests and stable loading, not arbitrary animation durations.
      if (view === "apps" || view === "knowledge" || view === "agents") {
        await page.locator(selector).first().locator(".loading, [aria-busy=true]").count().then(async n => {
          if (n) await page.locator(selector).first().locator(".loading, [aria-busy=true]").first().waitFor({ state: "hidden", timeout: 15000 });
        });
      }
      const horizontalOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      if (horizontalOverflow > 1) throw new Error("Horizontal overflow: " + horizontalOverflow);
      await page.screenshot({ path: join(out, screen + ".png"), animations: "disabled", scale: "css" });
      if (view === "apps" || view === "knowledge" || view === "agents") {
        const card = view === "agents"
          ? page.locator(".team-card").getByRole("button", { name: /^Profil(?:\s|$)/ }).first()
          : page.locator(view === "apps" ? ".owner-app-actions button" : ".owner-source-card .owner-app-actions button").first();
        // Empty synthetic data is not proof of a working detail route.
        await card.waitFor({ state: "visible", timeout: 15000 });
        await card.click();
        const param = view === "apps" ? "app" : view === "knowledge" ? "source" : "agent";
        await page.waitForURL(u => Boolean(u.searchParams.get(param)), { timeout: 10000 });
        await page.goBack();
        await page.waitForURL(u => u.searchParams.get("view") === view && !u.searchParams.has(param), { timeout: 10000 });
        await page.locator(selector).first().waitFor({ state: "visible", timeout: 15000 });
      }
    } catch (e) { errors.push(String(e)); }
    report.screens.push({ screen, view, errors, failedRequests, passed: errors.length === 0 && failedRequests.length === 0 });
    await page.close();
  }
  await context.close();
} finally {
  await browser.close();
  report.screens.push({ screen: "04-missions", passed: false, blocker: "Canonical mission API bridge not qualified" }, { screen: "06-atelier", passed: false, blocker: "Canonical creation/version API bridge not qualified" });
  writeFileSync(join(out, "capture-report.json"), JSON.stringify(report, null, 2) + "\n");
}
console.log(JSON.stringify(report, null, 2));
if (report.screens.some(s => !s.passed)) process.exitCode = 1;
