// Magpie audit items 2 and 5 (docs/audits/AUDIT-MAGPIE.md): the ready-made providers in Settings → Models (each with
// « Ajouter » and a « Créer une clé » link that opens the vendor's page in a new tab) and « Masquage des secrets »
// (« Essayer » shows a placeholder, never the value; « Ne jamais masquer » / « Bloquer »). Runs the real components in the
// dev gallery (GalleryMasking.tsx, section=masquage) in Chromium, at phone and desktop width.
import test from "node:test";
import assert from "node:assert/strict";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { mustRun } from "./require-env.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
let chromium = null;
try { ({ chromium } = await import("playwright")); } catch { /* not installed */ }

test("presets: a tile per provider, « Créer une clé » opens the vendor's page; masking: « Essayer » never shows the value", { skip: mustRun("SKLUBOT_REQUIRE_BROWSER", !chromium && "Playwright is not installed"), timeout: 120_000 }, async () => {
  const { createServer } = await import("vite");
  const server = await createServer({ root: ROOT, logLevel: "error", server: { port: 0, strictPort: false } });
  await server.listen();
  const browser = await chromium.launch();
  try {
    for (const width of [390, 1440]) {
      const page = await browser.newPage({ viewport: { width, height: 900 }, locale: "fr-FR" });
      await page.goto(`${server.resolvedUrls.local[0]}?dev=gallery&embed=1&section=masquage`, { waitUntil: "networkidle" });
      await page.locator(".preset-grid").waitFor();
      assert.equal(await page.locator(".preset-tile").count(), 12, "every ready-made provider but OpenRouter and DeepSeek (their own buttons)");
      const links = await page.locator(".preset-tile a").evaluateAll((as) => as.map((a) => ({ href: a.getAttribute("href"), target: a.target, rel: a.rel })));
      assert.equal(links.length, 10, "a key link on every non-local provider");
      for (const l of links) { assert.match(l.href, /^https:\/\//); assert.equal(l.target, "_blank"); assert.match(l.rel, /noopener/); }
      await page.locator(".preset-tile", { hasText: "Z.AI" }).getByRole("button", { name: /Ajouter/ }).click();
      const hints = await page.locator(".preset-hints").innerText();
      assert.match(hints, /Créer une clé chez Z\.AI/);
      assert.match(hints, /tape un nom de modèle/, "a provider without a model list asks for one name");
      assert.equal(await page.locator(".provider-form input").nth(1).inputValue(), "https://api.z.ai/api/paas/v4");
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), `no sideways scroll at ${width}`);

      await page.goto(`${server.resolvedUrls.local[0]}?dev=gallery&embed=1&section=masquage&view=masking`, { waitUntil: "networkidle" });
      const secret = "sk-proj-exemple-0123456789abcdefghij";
      await page.fill(".mask-try textarea", `clé ${secret}`);
      await page.getByRole("button", { name: "Essayer" }).click();
      await page.locator(".mask-preview").waitFor();
      assert.equal(await page.locator(".mask-preview").innerText(), "clé «secret_1»");
      assert.doesNotMatch(await page.locator(".mask-result .list").innerText(), new RegExp(secret), "the found list never shows the value");
      assert.equal(await page.getByRole("button", { name: "Ne jamais masquer" }).count(), 1);
      assert.equal(await page.getByRole("button", { name: "Bloquer" }).count(), 1);
      assert.match(await page.locator(".mask-events").innerText(), /Compta/, "which bot");
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), `no sideways scroll at ${width}`);
      await page.close();
    }
  } finally { await browser.close(); await server.close(); }
});
