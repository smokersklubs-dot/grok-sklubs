// Social Studio suite for pixel-close-live-receipt.mjs (SKLU_QA_SUITE=social).
// Captures the REAL authenticated Social Studio (same synthetic-account guard as the main receipt) at the size of each
// reference of docs/product/social-studio-references/manifest.json: desktop 1296x768 and mobile 752x1344, plus 390x844
// phone checks. The PNG references are never mounted or copied; no data is added to reach a score. Each screen records
// page errors, failed API calls, horizontal overflow and whether its state was actually reachable ("unavailable" says why).
import { writeFileSync, mkdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const REF_DIR = resolve(import.meta.dirname, "../../docs/product/social-studio-references");
// reference → [real state]. "tab" is the studio tab, "act" the real UI action that reaches the state.
const STATES = {
  SS01: { tab: "dashboard", label: "Tableau de bord / accueil Social Studio" },
  SS02: { tab: "calendar", act: "month", label: "Calendrier (vue mois)" },
  SS03: { tab: "calendar", act: "composer", label: "Composer" },
  SS04: { tab: "campaigns", label: "Campagnes" },
  SS05: { tab: "accounts", label: "Comptes et activité" },
  SS06: { tab: "analytics", label: "Statistiques" },
  SS07: "SS01", SS08: "SS02", SS09: "SS03", SS10: "SS04", SS11: "SS05", SS12: "SS06",
  SS13: { tab: "calendar", act: "schedule", label: "Programmation" },
  SS14: "SS13",
  SS15: { tab: "queue", label: "File, historique et erreurs" },
  SS16: { tab: "accounts", act: "connect", label: "Connexion OAuth" },
  SS17: { tab: "approvals", label: "Approbation" },
  SS18: { tab: "calendar", act: "detail", label: "Détail d'une publication" },
};
const resolveState = (id) => { let s = STATES[id]; while (typeof s === "string") s = STATES[s]; return s; };

async function reach(page, st) {
  const note = [];
  if (st.act === "month") await page.getByRole("button", { name: /^Mois$/ }).click();
  else if (st.act === "composer" || st.act === "schedule") {
    const b = page.getByRole("button", { name: "Nouvelle publication", exact: true });
    if (await b.isDisabled()) return "unavailable: « Nouvelle publication » is disabled";
    await b.click(); await page.locator(".sx-composer, [aria-label*=ublication]").first().waitFor({ timeout: 10000 }).catch(() => note.push("composer container not found"));
    if (st.act === "schedule") { const f = page.locator('input[type="datetime-local"]').first(); if (await f.count()) await f.scrollIntoViewIfNeeded(); else return "unavailable: no schedule field"; }
  } else if (st.act === "connect") {
    const b = page.getByRole("button", { name: /Connecter|Configurer/ }).first();
    if (!(await b.count())) return "unavailable: no connect action";
    await b.click();
  } else if (st.act === "detail") {
    // The synthetic draft is dated a few days ahead: go to the week that holds it, as a user would.
    for (let i = 0; i < 2 && !(await page.locator(".sx-cal-title").count()); i++) { await page.getByRole("button", { name: "Période suivante" }).click(); await page.waitForTimeout(200); }
    const item = page.locator(".sx-cal-title").first();
    if (!(await item.count())) return "unavailable: no publication in the synthetic account to open";
    await item.click();
  }
  await page.waitForTimeout(400);
  return note.join("; ") || "reached";
}

export async function captureSocial({ browser, origin, storageState, out, commit }) {
  const manifest = JSON.parse(readFileSync(join(REF_DIR, "manifest.json"), "utf8"));
  const dir = join(out, "social-studio"); mkdirSync(dir, { recursive: true });
  const report = { commit, suite: "social-studio", mode: "real_authenticated_qa", browser: browser.version(), locale: "fr-FR", references: "docs/product/social-studio-references/manifest.json", pixelQualification: "not_checked", screens: [], phone390: [] };
  const run = async (name, st, viewport, mobile, outFile) => {
    const ctx = await browser.newContext({ baseURL: origin.origin, storageState, viewport, deviceScaleFactor: 1, isMobile: mobile, hasTouch: mobile, locale: "fr-FR", timezoneId: "Europe/Paris", colorScheme: "light", reducedMotion: "reduce" });
    const page = await ctx.newPage(); const errors = [], failedRequests = [];
    page.on("pageerror", e => errors.push(e.message));
    page.on("response", r => { const u = new URL(r.url()); if (u.origin === origin.origin && u.pathname.startsWith("/api/") && r.status() >= 400) failedRequests.push({ path: u.pathname, status: r.status() }); });
    let reached = "reached", overflow = 0;
    try {
      await page.goto(`/?view=social&tab=${st.tab}`, { waitUntil: "domcontentloaded" });
      await page.locator(".sx-studio").waitFor({ state: "visible", timeout: 30000 });
      await page.locator(".sx-studio .muted[role=status]").waitFor({ state: "hidden", timeout: 15000 }).catch(() => {});
      await page.evaluate(() => document.fonts.ready);
      reached = await reach(page, st);
      overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      await page.screenshot({ path: join(dir, outFile), animations: "disabled", scale: "css" });
    } catch (e) { errors.push(String(e)); }
    await ctx.close();
    return { name, label: st.label, tab: st.tab, action: st.act ?? null, state: reached, horizontalOverflow: overflow, errors, failedRequests, passed: errors.length === 0 && failedRequests.length === 0 && overflow <= 1 && !reached.startsWith("unavailable") };
  };
  for (const e of manifest) {
    const id = e.name.replace(".png", ""), st = resolveState(id);
    report.screens.push({ ...(await run(e.name, st, { width: e.width, height: e.height }, e.width < 800, e.name)), size: [e.width, e.height] });
  }
  for (const id of ["SS01", "SS03", "SS04", "SS05", "SS06", "SS17"]) {
    const st = resolveState(id);
    report.phone390.push({ ...(await run(id + "@390x844", st, { width: 390, height: 844 }, true, `${id}-390x844.png`)), size: [390, 844] });
  }
  writeFileSync(join(out, "social-capture-report.json"), JSON.stringify(report, null, 2) + "\n");
  return report;
}
