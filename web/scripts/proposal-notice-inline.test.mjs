// A bot's proposal in the conversation (ProposalNotice.tsx, rendered by Transcript.tsx): a fact to validate, a colour theme to
// apply. Both are answered with buttons in the notice, never in Réglages (AGENTS.md). « Changer de modèle » on a card opens
// the model menu above the box (lib/slashbuiltins.ts, openModelMenu), and says so when there is none.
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
const entry = "/proposal-notice-inline-test.mjs";
let chromium;
try { ({ chromium } = await import("playwright")); } catch { /* optional outside CI */ }

test("a bot's proposals are validated, applied or ignored in the notice at 390 px, without opening Réglages", {
  skip: mustRun("SKLUBOT_REQUIRE_BROWSER", !chromium && "Playwright is not installed"), timeout: 180_000,
}, async (context) => {
  const { createServer } = await import("vite");
  const cacheDir = await mkdtemp(join(tmpdir(), "sklubot-proposal-vite-"));
  const shots = process.env.SKLUBOT_UI_AUDIT_SHOTS;
  if (shots) { assert.ok(isAbsolute(shots), "screenshot directory must be absolute"); await mkdir(shots, { recursive: true }); }
  let vite, browser;
  context.after(async () => {
    await browser?.close();
    await vite?.close();
    await rm(cacheDir, { recursive: true, force: true, maxRetries: 3 });
  });
  vite = await createServer({ root, cacheDir, logLevel: "error", server: { port: 0 }, plugins: [{
    name: "proposal-notice-inline-test", enforce: "pre",
    resolveId(id) { if (id === entry) return `\0${entry}`; },
    load(id) {
      if (id !== `\0${entry}`) return;
      return `
        import React from "react";
        import { createRoot } from "react-dom/client";
        import { ProposalNoticeActions } from "/src/components/ProposalNotice.tsx";
        import { openModelMenu, OPEN_MODEL_MENU } from "/src/lib/slashbuiltins.ts";
        import { useStore } from "/src/store.ts";
        import "/src/styles/tokens.css";
        import "/src/styles/base.css";
        import "/src/styles/shell.css";
        import "/src/styles/panels.css";
        import "/src/styles/chat.css";
        document.documentElement.dataset.theme = new URLSearchParams(location.search).get("theme") || "dark";
        useStore.setState({ locale: "fr", user: { id: "u1", name: "Compte simulé", email: "audit@example.invalid" }, bots: { b1: { id: "b1", name: "Studio" } } });
        window.__settings = () => [useStore.getState().appSettings, useStore.getState().botSettings ?? null];
        window.__menu = [];
        window.addEventListener(OPEN_MODEL_MENU, (e) => window.__menu.push(e.detail));
        window.__openModelMenu = openModelMenu;
        const notice = (seq, text, action) => React.createElement("div", { className: "notice is-info has-action", key: seq, "data-seq": seq },
          React.createElement("span", null, text), React.createElement(ProposalNoticeActions, { action, botId: "b1", seq, readOnly: false }));
        createRoot(document.getElementById("root")).render(React.createElement("div", { className: "transcript", style: { padding: 16 } },
          notice(7, "Studio propose un fait à valider : « Torréfié à Lyon depuis 2012 »", { kind: "proposal", target: "fact", id: "fact_1", sectionId: null, status: "pending" }),
          notice(8, "Studio propose un thème de couleurs pour l'application : Sable", { kind: "proposal", target: "theme", id: "thm_1", status: "pending" }),
          notice(9, "Studio propose un fait à valider : « Médaille d'or 2025 »", { kind: "proposal", target: "fact", id: "fact_2", sectionId: null, status: "pending" })));
      `;
    },
    configureServer(server) {
      server.middlewares.use("/__test_proposal", async (_req, res) => {
        res.setHeader("content-type", "text/html");
        res.end(await server.transformIndexHtml("/__test_proposal", `<!doctype html><html lang="fr"><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><div id="root"></div><script type="module" src="${entry}"></script></body></html>`));
      });
    },
  }] });
  await vite.listen();
  browser = await chromium.launch({ executablePath: process.env.SKLUBOT_CHROMIUM_EXECUTABLE });
  const origin = vite.resolvedUrls.local[0];
  const light = { "--bg": "#f6efe3" }, dark = { "--bg": "#17130e" };

  for (const theme of ["dark", "light"]) {
    await context.test(`${theme} theme`, async () => {
      const page = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: "fr-FR", hasTouch: true });
      page.setDefaultTimeout(15_000);
      const errors = [], sent = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.route("**/api/**", async (route) => {
        const request = route.request();
        const m = /^\/api\/bots\/b1\/rows\/(\d+)\/proposal$/.exec(new URL(request.url()).pathname);
        if (!m) return route.fulfill({ status: 404, json: {} });
        const seq = Number(m[1]);
        sent.push({ seq, ...request.postDataJSON() });
        return route.fulfill({ json: { row: {}, ...(seq === 8 ? { themes: { applied: { id: "thm_1", light, dark } } } : {}) } });
      });
      try {
        await page.goto(`${origin}__test_proposal?theme=${theme}`);
        const fact = page.locator('.notice[data-seq="7"]'), themed = page.locator('.notice[data-seq="8"]'), other = page.locator('.notice[data-seq="9"]');
        const validate = fact.getByRole("button", { name: "Valider", exact: true });
        await validate.waitFor();
        if (shots) await page.screenshot({ path: join(shots, `proposal-notice-390-${theme}.png`), fullPage: true, animations: "disabled" });
        for (const n of [fact, themed, other]) assert.equal(await n.getByRole("button", { name: /Faits validés|Réglages|Ouvrir/ }).count(), 0, "no jump to Réglages");
        const box = await validate.boundingBox();
        assert.ok(box.height >= 28 && box.x + box.width <= 390, `Valider fits the phone and can be tapped: ${JSON.stringify(box)}`);
        // A fact: validated on the spot.
        await validate.click();
        await fact.getByText("Validé").waitFor();
        // A theme: applied on the spot, the colours change at once.
        await themed.getByRole("button", { name: "Appliquer", exact: true }).click();
        await themed.getByText("Appliqué").waitFor();
        // Another fact: ignored on the spot.
        await other.getByRole("button", { name: "Ignorer", exact: true }).click();
        await other.getByText("Ignoré", { exact: true }).waitFor();
        assert.deepEqual(sent, [{ seq: 7, choice: "accept" }, { seq: 8, choice: "accept" }, { seq: 9, choice: "decline" }]);
        assert.deepEqual(await page.evaluate(() => window.__settings()), [null, null], "Réglages stayed closed");
        // « Changer de modèle »: the menu above the box when there is one, otherwise the caller falls back (false).
        assert.equal(await page.evaluate(() => window.__openModelMenu("b1")), false, "no menu on this page: the card must fall back");
        await page.evaluate(() => { const b = document.createElement("button"); b.className = "composer-model"; document.body.append(b); });
        assert.equal(await page.evaluate(() => window.__openModelMenu("b1")), true);
        assert.deepEqual(await page.evaluate(() => window.__menu), ["b1"]);
        assert.deepEqual(errors, []);
      } finally { await page.close(); }
    });
  }
});
