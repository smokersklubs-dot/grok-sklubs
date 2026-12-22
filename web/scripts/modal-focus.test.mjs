// Closing a window gives the keyboard back to what opened it, also when a field of the window takes the focus by itself
// (autoFocus: the Ctrl+K palette, « Dupliquer », « Nouvelle création »…). The real Modal, by React, in Chromium.
//
//   cd web && node --experimental-strip-types --no-warnings --test scripts/modal-focus.test.mjs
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

const HTML = `<!doctype html><html lang="fr"><head><meta charset="utf-8"></head><body><div id="root"></div><script type="module">
import React, { useState, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Modal } from "/src/components/ui.tsx";
import { localeReady } from "/src/i18n/index.ts";
const e = React.createElement;
function App() {
  const [open, setOpen] = useState("");
  const close = () => setOpen("");
  return e("div", null,
    e("button", { id: "auto", onClick: () => setOpen("auto") }, "autoFocus"),
    e("button", { id: "data", onClick: () => setOpen("data") }, "data-autofocus"),
    open && e(Modal, { title: "Fenêtre", onClose: close }, e("button", null, "autre"), e("input", { id: "field", ...(open === "auto" ? { autoFocus: true } : { "data-autofocus": "" }) })));
}
await localeReady;
createRoot(document.getElementById("root")).render(location.hash === "#strict" ? e(StrictMode, null, e(App)) : e(App));
window.__ready = true;
</script></body></html>`;

for (const mode of ["", "#strict"]) {
  test(`the focus goes back to the button that opened the window${mode && " (React's strict mode)"}`, { skip, timeout: 60_000 }, async () => {
    const page = await browser.newPage({ viewport: { width: 1000, height: 700 } });
    try {
      const url = `${base}modal-focus.html`;
      const body = await server.transformIndexHtml("/modal-focus.html", HTML);
      await page.route(url, (r) => r.fulfill({ contentType: "text/html", body }));
      await page.goto(url + mode);
      await page.waitForFunction(() => window.__ready && document.getElementById("auto"), null, { timeout: 30_000 });
      const active = () => page.evaluate(() => document.activeElement?.id || document.activeElement?.tagName);
      for (const id of ["auto", "data"]) {
        await page.locator(`#${id}`).focus();
        await page.keyboard.press("Enter");
        await page.locator("[role=dialog]").waitFor();
        await page.waitForFunction(() => document.activeElement?.id === "field");
        await page.keyboard.press("Escape");
        await page.locator("[role=dialog]").waitFor({ state: "detached" });
        assert.equal(await active(), id);
      }
    } finally { await page.close(); }
  });
}
