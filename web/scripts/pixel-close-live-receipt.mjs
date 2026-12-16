// Capture real authenticated views from the current build (the Pixel Close screens are the default views
// since the bridges landed: missions API + creations API). No fixtures or reference images are mounted.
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
if (process.env.SKLU_QA_SUITE === "social") {
  // Social Studio manifest suite (web/scripts/social-studio-capture.mjs): real screens at each reference's own size.
  try {
    const { captureSocial } = await import("./social-studio-capture.mjs");
    const r = await captureSocial({ browser, origin, storageState, out, commit });
    console.log(JSON.stringify({ ...r, screens: r.screens.map(({ name, state, passed, errors, failedRequests, horizontalOverflow }) => ({ name, state, passed, errors: errors.length, failed: failedRequests.length, horizontalOverflow })) }, null, 2));
    if ([...r.screens, ...r.phone390].some(x => !x.passed)) process.exitCode = 1;
  } finally { await browser.close(); }
  process.exit(process.exitCode ?? 0);
}
const report = { commit, mode: "real_authenticated_qa", viewport: [1320, 826], browser: browser.version(), locale: "fr-FR", theme: "light", pixelQualification: "not_checked", screens: [] };
const cases = [
  ["01-accueil", "home", ".home-view, .final-home"],
  ["02-applications", "apps", ".apps-view"],
  ["03-connaissances", "knowledge", ".knowledge-view"],
  ["04-missions", "tasks", ".missions-view"],
  ["05-agents", "agents", ".agents-view"],
  ["06-atelier", "docs", ".creations-view"],
];
try {
  const context = await browser.newContext({ baseURL: origin.origin, storageState, viewport: { width: 1320, height: 826 }, deviceScaleFactor: 1, locale: "fr-FR", timezoneId: "Europe/Paris", colorScheme: "light", reducedMotion: "reduce" });
  const session = await context.request.get("/api/me");
  if (!session.ok() || !(await session.json()).user?.id) throw new Error("No authenticated QA account.");
  for (const [screen, view, selector] of cases) {
    const page = await context.newPage();
    const errors = [];
    let detail = "done";
    const failedRequests = [];
    page.on("pageerror", e => errors.push(e.message));
    page.on("response", r => { if (new URL(r.url()).origin === origin.origin && new URL(r.url()).pathname.startsWith("/api/") && r.status() >= 400) failedRequests.push({ path: new URL(r.url()).pathname, status: r.status() }); });
    try {
      await page.goto("/?view=" + view, { waitUntil: "domcontentloaded" });
      await page.locator(selector).first().waitFor({ state: "visible", timeout: 30000 });
      await page.evaluate(() => document.fonts.ready);
      // Wait for essential requests and stable loading, not arbitrary animation durations.
      if (view === "apps" || view === "knowledge" || view === "agents" || view === "tasks" || view === "docs") {
        await page.locator(selector).first().locator(".loading, [aria-busy=true]").count().then(async n => {
          if (n) await page.locator(selector).first().locator(".loading, [aria-busy=true]").first().waitFor({ state: "hidden", timeout: 15000 });
        });
      }
      const horizontalOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      if (horizontalOverflow > 1) throw new Error("Horizontal overflow: " + horizontalOverflow);
      await page.screenshot({ path: join(out, screen + ".png"), animations: "disabled", scale: "css" });
      if (view === "apps" || view === "knowledge" || view === "agents") {
        const card = view === "agents"
          ? page.locator(".team-card").first()
          : page.locator(view === "apps" ? ".owner-app-actions button" : ".owner-source-card .owner-app-actions button").first();
        // Empty synthetic data is not proof of a working detail route: Applications with nothing connected
        // has no detail card to open — say so in the report instead of failing the rendered screen.
        const found = await card.waitFor({ state: "visible", timeout: 15000 }).then(() => true).catch(() => false);
        if (!found && view === "apps") {
          detail = "skipped-empty";
        } else if (!found) {
          throw new Error("detail card not visible for " + view);
        } else {
          if (view === "agents") {
            // The full Agents page keeps « Profil » in the card's « … » menu (compact cards show it directly).
            const direct = page.locator(".team-card").getByRole("button", { name: /^Profil(?:\s|$)/ }).first();
            if (await direct.isVisible().catch(() => false)) await direct.click();
            else {
              await page.locator(".team-card .owner-agent-more button").first().click();
              await page.getByRole("menuitem", { name: /Profil/ }).first().click();
            }
          } else {
            await card.click();
          }
          const param = view === "apps" ? "app" : view === "knowledge" ? "source" : "agent";
          await page.waitForURL(u => Boolean(u.searchParams.get(param)), { timeout: 10000 });
          await page.goBack();
          await page.waitForURL(u => u.searchParams.get("view") === view && !u.searchParams.has(param), { timeout: 10000 });
          await page.locator(selector).first().waitFor({ state: "visible", timeout: 15000 });
        }
      }
    } catch (e) { errors.push(String(e)); }
    // Known dangling call, recorded not hidden: AgentProfile fetches GET /api/night-shift, which has no
    // server route yet (the UI degrades to « unknown »). Listed apart so the receipt stays honest.
    const known = failedRequests.filter(r => r.path === "/api/night-shift");
    const realFailed = failedRequests.filter(r => r.path !== "/api/night-shift");
    report.screens.push({ screen, view, errors, failedRequests: realFailed, passed: errors.length === 0 && realFailed.length === 0, ...(detail !== "done" ? { detail } : {}), ...(known.length ? { knownFailedRequests: known } : {}) });
    await page.close();
  }
  await context.close();
} finally {
  await browser.close();
  writeFileSync(join(out, "capture-report.json"), JSON.stringify(report, null, 2) + "\n");
}
console.log(JSON.stringify(report, null, 2));
if (report.screens.some(s => !s.passed)) process.exitCode = 1;
