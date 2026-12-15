// S31: the editor on a tablet (768×1024), a phone held sideways (844×390) and the smallest phone (320×568), with touch.
// What is measured, not looked at: the page never scrolls sideways, the viewer, the timeline and the top bar are all
// inside the screen, and every button the person can tap is at least 44 px. Dev gallery, section=studio.
import assert from "node:assert/strict";
import { test } from "node:test";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { mustRun } from "./require-env.mjs";

let playwright;
try { playwright = await import("playwright"); } catch { /* optional outside CI */ }
const skip = mustRun("SKLUBOT_REQUIRE_BROWSER", !playwright && "Playwright is not installed");

const sizes = [
  { name: "tablet portrait", width: 768, height: 1024 },
  { name: "phone landscape", width: 844, height: 390 },
  { name: "smallest phone", width: 320, height: 568 },
];

for (const size of sizes) {
  test(`${size.name} ${size.width}×${size.height}: nothing overflows, parts are on screen, taps are 44 px`, { skip, timeout: 120_000 }, async t => {
    const { createServer } = await import("vite");
    const root = join(dirname(fileURLToPath(import.meta.url)), "..");
    const server = await createServer({ root, logLevel: "error", server: { port: 0, strictPort: false } });
    await server.listen();
    const browser = await playwright.chromium.launch({ executablePath: process.env.SKLUBOT_CHROMIUM_EXECUTABLE });
    t.after(async () => { await browser.close(); await server.close(); });
    const base = server.resolvedUrls?.local?.[0] ?? `http://localhost:${server.config.server.port}/`;
    const ctx = await browser.newContext({ viewport: { width: size.width, height: size.height }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    await page.goto(`${base}?dev=gallery&embed=1&section=studio&lang=fr`);
    await page.locator(".studio-timeline-content [data-seg]").first().waitFor({ timeout: 30_000 });
    await page.waitForTimeout(500);
    const report = await page.evaluate(() => {
      const vw = innerWidth, vh = innerHeight, de = document.documentElement;
      const rect = sel => { const e = document.querySelector(sel); if (!e) return null; const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height }; };
      const visible = e => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none"; };
      const small = [...document.querySelectorAll(".studio button, .studio [role=button], .studio-phone-bar button, .studio-timeline button")]
        .filter(visible).map(e => ({ e, r: e.getBoundingClientRect() }))
        .filter(({ e, r }) => (r.width < 43.5 || r.height < 43.5) && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth && !e.closest("[aria-hidden=true]"))
        .map(({ e, r }) => (e.getAttribute("aria-label") || e.textContent || e.className).trim().slice(0, 40) + " " + Math.round(r.width) + "×" + Math.round(r.height));
      return {
        vw, vh, scrollW: de.scrollWidth, bodyScrollW: document.body.scrollWidth,
        viewer: rect(".studio-viewer, .studio-stage, .studio-preview"), timeline: rect(".studio-timeline"), top: rect(".studio-topbar, .studio-top"),
        small,
      };
    });
    console.log(size.name, JSON.stringify(report));
    assert.ok(report.scrollW <= report.vw + 1, `the page is ${report.scrollW} px wide on a ${report.vw} px screen`);
    assert.ok(report.bodyScrollW <= report.vw + 1, `the body is ${report.bodyScrollW} px wide`);
    for (const part of ["viewer", "timeline", "top"]) {
      const r = report[part];
      if (!r) continue;
      assert.ok(r.l >= -1 && r.r <= report.vw + 1, `${part} sticks out sideways: ${Math.round(r.l)}→${Math.round(r.r)} on ${report.vw}`);
    }
    assert.ok(report.timeline && report.timeline.t < report.vh - 40, `the timeline starts at ${Math.round(report.timeline?.t)} on a ${report.vh} px high screen: out of reach`);
    assert.deepEqual(report.small, [], "buttons under 44 px");
    assert.deepEqual(errors, []);
  });
}
