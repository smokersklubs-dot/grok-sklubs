// « Allégations à vérifier » (ValidatedFacts.tsx, ClaimsCardView), the card under a bot's reply: its actions happen in the
// conversation. Validating a claim is a visible button that answers on the spot; no button of the card opens Réglages.
// The API answers below are synthetic: no server, account or model is contacted.
//
//   npm test -w web     (skipped without Playwright, unless SKLUBOT_REQUIRE_BROWSER=1)
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { mustRun } from "./require-env.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const entry = "/claims-card-inline-test.mjs";
let chromium;
try { ({ chromium } = await import("playwright")); } catch { /* optional outside CI */ }

test("the claims card validates and ignores in place at 390 px, without opening Réglages", {
  skip: mustRun("SKLUBOT_REQUIRE_BROWSER", !chromium && "Playwright is not installed"), timeout: 180_000,
}, async (context) => {
  const { createServer } = await import("vite");
  const cacheDir = await mkdtemp(join(tmpdir(), "sklubot-claims-card-vite-"));
  const shots = process.env.SKLUBOT_UI_AUDIT_SHOTS;
  if (shots) { assert.ok(isAbsolute(shots), "screenshot directory must be absolute"); await mkdir(shots, { recursive: true }); }
  let vite, browser;
  context.after(async () => {
    await browser?.close();
    await vite?.close();
    await rm(cacheDir, { recursive: true, force: true, maxRetries: 3 });
  });
  vite = await createServer({ root, cacheDir, logLevel: "error", server: { port: 0 }, plugins: [{
    name: "claims-card-inline-test", enforce: "pre",
    resolveId(id) { if (id === entry) return `\0${entry}`; },
    load(id) {
      if (id !== `\0${entry}`) return;
      return `
        import React from "react";
        import { createRoot } from "react-dom/client";
        import { ClaimsCardView } from "/src/components/ValidatedFacts.tsx";
        import { useStore } from "/src/store.ts";
        import "/src/styles/tokens.css";
        import "/src/styles/base.css";
        import "/src/styles/shell.css";
        import "/src/styles/panels.css";
        import "/src/styles/chat.css";
        document.documentElement.dataset.theme = new URLSearchParams(location.search).get("theme") || "dark";
        useStore.setState({ locale: "fr", user: { id: "u1", name: "Compte simulé", email: "audit@example.invalid" }, bots: { b1: { id: "b1", name: "deisng" } } });
        window.__settings = () => useStore.getState().appSettings;
        const card = { type: "claims", sectionId: null, where: "cette réponse", total: 1, status: "pending",
          claims: [{ text: "111 k ⭐ sur GitHub", kinds: ["figure"] }] };
        createRoot(document.getElementById("root")).render(React.createElement("div", { className: "transcript", style: { padding: 16 } },
          React.createElement(ClaimsCardView, { card, botId: "b1", seq: 42 })));
      `;
    },
    configureServer(server) {
      server.middlewares.use("/__test_claims", async (_req, res) => {
        res.setHeader("content-type", "text/html");
        res.end(await server.transformIndexHtml("/__test_claims", `<!doctype html><html lang="fr"><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><div id="root"></div><script type="module" src="${entry}"></script></body></html>`));
      });
    },
  }] });
  await vite.listen();
  browser = await chromium.launch({ executablePath: process.env.SKLUBOT_CHROMIUM_EXECUTABLE });
  const origin = vite.resolvedUrls.local[0];

  for (const theme of ["dark", "light"]) {
    await context.test(`${theme} theme`, async () => {
      const page = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: "fr-FR", hasTouch: true });
      page.setDefaultTimeout(15_000);
      const errors = [], sent = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.route("**/api/**", async (route) => {
        const request = route.request();
        if (new URL(request.url()).pathname !== "/api/bots/b1/rows/42/claims") return route.fulfill({ status: 404, json: {} });
        sent.push(request.postDataJSON());
        return route.fulfill({ json: { card: {} } });
      });
      try {
        await page.goto(`${origin}__test_claims?theme=${theme}`);
        const card = page.locator(".claims-card");
        await card.getByText("Allégations à vérifier", { exact: true }).waitFor();
        // Nothing in the card sends the reader to Réglages.
        assert.equal(await card.getByRole("button", { name: "Faits validés" }).count(), 0, "the card must not offer a jump to Réglages");
        // The action is a real button, visible as one: a border or a filled background, not grey text.
        const validate = card.getByRole("button", { name: "Valider comme fait", exact: true });
        await validate.waitFor();
        if (shots) await page.screenshot({ path: join(shots, `claims-card-390-${theme}.png`), fullPage: true, animations: "disabled" });
        const look = await validate.evaluate((el) => { const s = getComputedStyle(el); return { border: s.borderTopStyle !== "none" && parseFloat(s.borderTopWidth) > 0, background: s.backgroundColor, height: el.getBoundingClientRect().height }; });
        assert.ok(look.border || !/rgba\(0, 0, 0, 0\)|transparent/.test(look.background), `« Valider comme fait » must look like a button: ${JSON.stringify(look)}`);
        assert.ok(look.height >= 32, `the button is large enough to tap: ${look.height}px`);
        for (const button of await card.getByRole("button").all()) {
          if ((await button.textContent()).includes("Ignorer")) continue;
          await button.click();
          assert.equal(await page.evaluate(() => window.__settings()), null, "a card button opened Réglages");
          break;
        }
        // Validating happens here: the form opens in the card and its answer is sent for this row.
        await card.getByLabel("Preuve", { exact: true }).fill("https://github.com/exemple/design");
        await card.getByRole("button", { name: "Valider", exact: true }).click();
        await page.waitForFunction(() => !document.querySelector(".claims-validate"));
        assert.deepEqual(sent, [{ action: "validate", index: 0, text: "111 k ⭐ sur GitHub", source: "https://github.com/exemple/design" }]);
        // Ignoring also answers in place.
        await card.getByRole("button", { name: "Ignorer", exact: true }).click();
        await page.waitForFunction(() => true);
        await page.evaluate(() => new Promise((r) => setTimeout(r, 200)));
        assert.deepEqual(sent.at(-1), { action: "dismiss" });
        assert.equal(await page.evaluate(() => window.__settings()), null, "Réglages stayed closed");
        assert.deepEqual(errors, []);
      } finally { await page.close(); }
    });
  }
});
