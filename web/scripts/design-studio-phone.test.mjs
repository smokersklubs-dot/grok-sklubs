// Design Studio on a phone: the drawing has a real height, nothing covers the page buttons, and the finger can always
// scroll from the drawing to the pages and the layers. On a computer nothing scrolls, as before.
// The real component and style sheets in Chromium.
//
//   cd web && node --experimental-strip-types --no-warnings --test scripts/design-studio-phone.test.mjs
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

const HTML = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><div id="root"></div><script type="module">
import React from "react";
import { createRoot } from "react-dom/client";
import DesignStudio from "/src/components/DesignStudio.tsx";
import "/src/styles/tokens.css"; import "/src/styles/base.css"; import "/src/styles/shell.css"; import "/src/styles/panels.css"; import "/src/styles/adaptive.css"; import "/src/styles/atelier.css";
import { localeReady } from "/src/i18n/index.ts";
await localeReady;
createRoot(document.getElementById("root")).render(React.createElement(DesignStudio, { onClose() {} }));
</script></body></html>`;

async function open(width, height, phone = true) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, locale: "fr-FR", hasTouch: phone, isMobile: phone });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/api/**", (r) => r.fulfill({ status: 404, json: { error: "test" } }));
  const url = `${base}design-phone.html`;
  const body = await server.transformIndexHtml("/design-phone.html", HTML);
  await page.route(url, (r) => r.fulfill({ contentType: "text/html", body }));
  await page.goto(url);
  await page.locator(".ds-canvas canvas").first().waitFor({ state: "attached", timeout: 45_000 });
  await page.waitForTimeout(400);
  return { page, ctx, errors };
}
const box = (page, sel) => page.locator(sel).first().evaluate((e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, bottom: r.bottom }; });
/** What is under the middle of an element once it is scrolled into view: itself, or what covers it. */
const reach = (loc) => loc.evaluate((e) => {
  e.scrollIntoView({ block: "center", behavior: "instant" });
  const r = e.getBoundingClientRect(), hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
  return hit === e || e.contains(hit) ? "ok" : `covered by ${hit?.className || hit?.tagName || "nothing"}`;
});

for (const [w, h] of [[390, 664], [390, 844], [430, 932]]) {
  test(`phone ${w}x${h}: the drawing is there, and every button can be reached`, { skip, timeout: 120_000 }, async () => {
    const { page, ctx, errors } = await open(w, h);
    try {
      const stage = await box(page, ".ds-stage"), rail = await box(page, ".ds-rail");
      assert.ok(stage.h >= h * 0.4, `drawing area ${Math.round(stage.w)}x${Math.round(stage.h)}`);
      assert.ok(stage.y + stage.h <= rail.y + 1, `the whole drawing area shows on opening, above the tools (${Math.round(stage.bottom)} > ${Math.round(rail.y)})`);
      await page.locator(".ds-tool", { hasText: "Rectangle" }).click();
      const canvas = await box(page, ".ds-canvas canvas");
      assert.ok(canvas.w >= 200 && canvas.h >= 200, `the drawing is ${Math.round(canvas.w)}x${Math.round(canvas.h)}`);
      // The zoom bar sits under the drawing, whole, and stays there once zoomed in: the finger could not bring it back.
      const zoomBar = async () => { const s = await box(page, ".ds-stage"), z = await box(page, ".ds-zoom"); return { z, out: Math.round(Math.max(0, z.bottom - s.bottom, s.y - z.y)) }; };
      const rest = await zoomBar();
      assert.equal(rest.out, 0, "the zoom bar is whole inside the drawing area");
      assert.ok(rest.z.y >= canvas.bottom, `the zoom bar is below the drawing (${rest.z.y} < ${canvas.bottom})`);
      for (let i = 0; i < 4; i++) await page.locator(".ds-zoom .ds-ico").nth(1).click();
      assert.ok((await box(page, ".ds-canvas canvas")).h > stage.h, "zoomed in");
      assert.equal((await zoomBar()).out, 0, "and still there once zoomed in");
      await page.locator(".ds-zval").click();
      for (const name of ["Dupliquer la page", "Retirer la page", /^Voir l.animation/]) assert.equal(await reach(page.getByRole("button", { name })), "ok", String(name));
      assert.equal(await reach(page.locator(".ds-layers li").first()), "ok", "the new layer's line");
      for (const name of ["Annuler", "Exporter en JSON"]) assert.equal(await reach(page.locator(`.ds-top [title="${name}"], .ds-top [aria-label="${name}"]`).first()), "ok", name);
      assert.equal(await reach(page.locator(".ds-tool", { hasText: "Texte" })), "ok", "the tools stay at hand");
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "no sideways scroll of the page");
      // The finger: on the drawing it moves the layers, beside it and on the panels it scrolls.
      const touch = (sel) => page.locator(sel).first().evaluate((e) => getComputedStyle(e).touchAction);
      assert.equal(await touch(".ds-canvas"), "none");
      assert.notEqual(await touch(".ds-stage"), "none");
      assert.deepEqual(errors, []);
    } finally { await ctx.close(); }
  });
}

test("the other screens still scroll on a phone, and the computer layout does not", { skip, timeout: 120_000 }, async () => {
  const phone = await open(390, 664);
  try {
    await phone.page.getByRole("button", { name: "Formats et modèles" }).click();
    const last = phone.page.locator(".ds button:visible").last();
    assert.equal(await reach(last), "ok");
    assert.deepEqual(phone.errors, []);
  } finally { await phone.ctx.close(); }
  const pc = await open(1280, 800, false);
  try {
    const m = await pc.page.locator(".ds").evaluate((e) => ({ over: e.scrollHeight - e.clientHeight, y: getComputedStyle(e).overflowY }));
    assert.deepEqual(m, { over: 0, y: "visible" });
    assert.ok((await box(pc.page, ".ds-stage")).h > 400);
    assert.deepEqual(pc.errors, []);
  } finally { await pc.ctx.close(); }
});
