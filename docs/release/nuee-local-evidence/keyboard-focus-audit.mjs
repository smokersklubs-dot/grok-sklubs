import { createServer } from "vite";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
// Usage (from the repo root): PW_CHROME=<path to chrome> node docs/release/nuee-local-evidence/keyboard-focus-audit.mjs
// Tabs through every dev-gallery page (1320 px) and lists focused elements whose own or parent style does not change.
// CSS transitions are turned off so the focused style is read at once. Known false positive: an indicator drawn on a
// child (chantier nodes). Tab inside an iframe leaves activeElement on the IFRAME: the audit keeps tabbing past it.
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../../web");
const PAGES = [...new Set([...readFileSync(join(ROOT, "scripts/check-responsive.mjs"), "utf8").matchAll(/"(section=[^"]+)"/g)].map((m) => m[1]))];
const server = await createServer({ root: ROOT, logLevel: "silent", server: { port: 0, strictPort: false, proxy: {} } });
await server.listen();
const base = server.resolvedUrls?.local?.[0];
const browser = await chromium.launch({ executablePath: process.env.PW_CHROME });
const ctx = await browser.newContext({ viewport: { width: 1320, height: 826 }, locale: "fr-FR" });
const out = {}; let total = 0, reached = 0;
for (const q of PAGES) {
  const page = await ctx.newPage();
  await page.goto(`${base}?dev=gallery&embed=1&${q}`, { waitUntil: "load" }); await page.waitForTimeout(400);
  await page.addStyleTag({ content: "*,*::before,*::after{transition:none!important;animation:none!important}" });
  await page.evaluate(() => { window.__k = []; });
  for (let i = 0; i < 30; i++) {
    await page.keyboard.press("Tab");
    const done = await page.evaluate(() => {
      const el = document.activeElement; if (!el || el === document.body) return false;
      if (window.__k.some((x) => x.el === el)) return el.tagName === "IFRAME" ? "inside-frame" : "loop";
      const snap = (e) => { const s = getComputedStyle(e); return [s.outlineStyle, s.outlineWidth, s.outlineColor, s.boxShadow, s.backgroundColor, s.borderColor, s.color, s.textDecorationLine, s.transform, s.opacity].join("|"); };
      window.__k.push({ el, a: snap(el), p: el.parentElement ? snap(el.parentElement) : "", desc: (el.tagName.toLowerCase() + (el.className && typeof el.className === "string" ? "." + el.className.trim().split(/\s+/).slice(0,2).join(".") : "") + " «" + (el.getAttribute("aria-label") || el.textContent || el.getAttribute("placeholder") || "").trim().slice(0, 40) + "»") });
      return true;
    });
    if (done === "loop" || done === false) break; // "inside-frame": keep tabbing until focus leaves the frame
  }
  const bad = await page.evaluate(() => { document.activeElement?.blur(); const snap = (e) => { const s = getComputedStyle(e); return [s.outlineStyle, s.outlineWidth, s.outlineColor, s.boxShadow, s.backgroundColor, s.borderColor, s.color, s.textDecorationLine, s.transform, s.opacity].join("|"); };
    const r = { n: window.__k.length, bad: [] }; for (const x of window.__k) { if (!x.el.isConnected) continue; if (snap(x.el) === x.a && (!x.el.parentElement || snap(x.el.parentElement) === x.p)) r.bad.push(x.desc); } return r; });
  total += bad.n; if (bad.n) reached++;
  if (bad.bad.length) out[q] = bad.bad;
  await page.close();
}
await browser.close(); await server.close();
const all = Object.values(out).flat(); const uniq = {}; for (const d of all) uniq[d.replace(/«.*»/, "")] = (uniq[d.replace(/«.*»/, "")] || 0) + 1;
console.log(JSON.stringify({ pages: PAGES.length, pagesWithFocusable: reached, focusedElements: total, invisibleFocus: all.length, byClass: Object.entries(uniq).sort((a,b)=>b[1]-a[1]), examples: Object.fromEntries(Object.entries(out).slice(0, 15)) }, null, 1));
process.exit(0);
