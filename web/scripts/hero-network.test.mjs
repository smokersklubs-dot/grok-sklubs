// Browser tests of the landing hero's living network (web/src/components/HeroNetwork.tsx, hero/field.ts), in Chromium,
// on the dev gallery (?dev=gallery&section=landing, the real Landing.tsx, fake API).
//
//   npm test -w web        (skipped, with a note, when Playwright or its Chromium is not installed)
//
// What is checked: the canvas is decorative (hidden from assistive tech) and really draws (not blank); it shows our
// « Compagnons » in their own colours (owner decision: the Palette H colour restriction is lifted for the characters,
// so violet, lilac, peach, coral and yellow companions must show as such, never recoloured into the palette); it moves; under reduced motion it draws one frame and then nothing changes and no
// frame loop runs.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { mustRun } from "./require-env.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
let chromium = null;
try { ({ chromium } = await import("playwright")); } catch { /* not installed */ }
let browser = null, server = null, base = "", why = chromium ? "" : "Playwright is not installed";
if (chromium) {
  try { browser = await chromium.launch({ executablePath: process.env.SKLUBOT_CHROMIUM_EXECUTABLE }); } catch (e) { why = `Chromium did not start (${String(e.message).split("\n")[0]})`; }
}
const skip = browser ? false : mustRun("SKLUBOT_REQUIRE_BROWSER", why);

before(async () => {
  if (skip) return;
  const { createServer } = await import("vite");
  server = await createServer({ root: ROOT, logLevel: "error", server: { port: 0, strictPort: false } });
  await server.listen();
  base = server.resolvedUrls?.local?.[0] ?? `http://localhost:${server.config.server.port}/`;
});
after(async () => { await browser?.close(); await server?.close(); });

async function open({ reduced = false } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 820 }, locale: "fr-FR", colorScheme: "dark", reducedMotion: reduced ? "reduce" : "no-preference" });
  await ctx.addInitScript(() => {
    window.__frames = 0;
    const raf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (cb) => { window.__frames++; return raf(cb); };
  });
  const page = await ctx.newPage();
  await page.goto(`${base}?dev=gallery&embed=1&section=landing&theme=dark`, { waitUntil: "networkidle" });
  await page.waitForSelector(".ln-net-canvas.is-ready", { timeout: 60_000 });
  return { ctx, page };
}

/** What the canvas shows: lit pixels, a fingerprint, and the share of strongly orange / violet ones (companion fur). */
const read = (page) => page.evaluate(() => {
  const c = document.querySelector(".ln-net-canvas");
  const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
  let lit = 0, coloured = 0, off = 0, sum = 0;
  for (let i = 0; i < d.length; i += 4) {
    const a = d[i + 3];
    if (a < 24) continue;
    lit++;
    sum = (sum + d[i] * 3 + d[i + 1] * 5 + d[i + 2] * 7 + a + i) % 1e9;
    const r = d[i] / 255, g = d[i + 1] / 255, b = d[i + 2] / 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
    const s = max === min ? 0 : (max - min) / (1 - Math.abs(2 * l - 1));
    if (a < 160 || s < 0.45 || l < 0.18 || l > 0.85) continue;
    coloured++;
    let h = max === r ? ((g - b) / (max - min)) % 6 : max === g ? (b - r) / (max - min) + 2 : (r - g) / (max - min) + 4;
    h = (h * 60 + 360) % 360;
    if ((h >= 5 && h <= 50) || (h >= 245 && h <= 330)) off++;
  }
  return { lit, coloured, off, sum, hidden: !!c.closest("[aria-hidden=true]") };
});

test("the hero network draws our companions, decorative, in their own colours, and moves", { skip, timeout: 90_000 }, async () => {
  const { ctx, page } = await open();
  try {
    await page.waitForTimeout(2500); // past the fade-in
    const a = await read(page);
    assert.ok(a.hidden, "the canvas is hidden from assistive tech");
    assert.ok(a.lit > 5000, `the canvas is not blank (${a.lit} lit pixels)`);
    assert.ok(a.coloured > 500, `coloured characters show (${a.coloured})`);
    assert.ok(a.off / a.coloured > 0.05, `the companions keep their own colours (violet, peach, coral…): ${a.off} of ${a.coloured} coloured pixels`);
    await page.waitForTimeout(600);
    const b = await read(page);
    assert.notEqual(a.sum, b.sum, "it moves");
  } finally { await ctx.close(); }
});

test("reduced motion: one settled frame, then nothing changes and no frame loop runs", { skip, timeout: 90_000 }, async () => {
  const { ctx, page } = await open({ reduced: true });
  try {
    await page.waitForTimeout(2000);
    const a = await read(page);
    assert.ok(a.lit > 5000, `the still frame is drawn (${a.lit} lit pixels)`);
    const f0 = await page.evaluate(() => window.__frames);
    await page.waitForTimeout(1500);
    const b = await read(page);
    const f1 = await page.evaluate(() => window.__frames);
    assert.equal(a.sum, b.sum, "the frame does not change");
    assert.ok(f1 - f0 < 12, `no frame loop (${f1 - f0} frames in 1.5 s)`);
  } finally { await ctx.close(); }
});
