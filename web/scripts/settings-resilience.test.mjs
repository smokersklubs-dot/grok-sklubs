// Settings and automations keep working when one request or one block fails (the real components of web/src, in
// Chromium, with a synthetic API: nothing leaves the machine).
//   - a display error in one section of Réglages stays in the pane: header, « Retour », the cross and the navigation
//     still work, and picking another section clears it (AppSettings.tsx);
//   - Consommation: a failed /usage offers « Réessayer » and no longer hides the blocks that load on their own;
//   - the spend checkpoint says when its value could not be read (SpendSkillsFiles.tsx);
//   - Automatisations: one bot whose routines fail no longer empties the flows and the other routines (WorkBoard.tsx).
//
//   npm test -w web        (skipped, with a note, when Playwright or its Chromium is not installed)
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { mustRun } from "./require-env.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const entry = "/settings-resilience-test.mjs";
let chromium;
try { ({ chromium } = await import("playwright")); } catch { /* optional outside CI */ }

const figures = { costUsd: 1.5, inputTokens: 1000, outputTokens: 500, turns: 3, equivalentUsd: 1.5, savedUsd: 0, unknownTokens: 0, estimatedUsd: 0 };
const usage = { month: "2026-12", totals: figures, byBot: [], unknownModels: [], budgetUsd: null, subscriptions: [], nearBudget: false };

test("settings and automations survive one failing request or block", {
  skip: mustRun("SKLUBOT_REQUIRE_BROWSER", !chromium && "Playwright is not installed"), timeout: 180_000,
}, async (context) => {
  const { createServer } = await import("vite");
  const cacheDir = await mkdtemp(join(tmpdir(), "sklubot-settings-resilience-vite-"));
  let vite, browser;
  context.after(async () => {
    await browser?.close();
    await vite?.close();
    await rm(cacheDir, { recursive: true, force: true, maxRetries: 3 });
  });
  vite = await createServer({ root, cacheDir, logLevel: "error", server: { port: 0 }, plugins: [{
    name: "settings-resilience-test", enforce: "pre",
    resolveId(id) { if (id === entry) return `\0${entry}`; },
    load(id) {
      if (id !== `\0${entry}`) return;
      return `
        import React from "react";
        import { createRoot } from "react-dom/client";
        import { useStore } from "/src/store.ts";
        import { ErrorBoundary } from "/src/components/ErrorBoundary.tsx";
        import { AppSettings } from "/src/components/AppSettings.tsx";
        import { SpendSettingsBlock } from "/src/components/SpendSkillsFiles.tsx";
        import { AutomationsPanel } from "/src/components/WorkBoard.tsx";
        import "/src/styles/tokens.css";
        import "/src/styles/base.css";
        import "/src/styles/shell.css";
        import "/src/styles/panels.css";
        const query = new URLSearchParams(location.search);
        const bot = (id, name) => ({ id, kind: "agent", name, label: name, description: "" });
        useStore.setState({ locale: "fr", user: { id: "audit-user", name: "Compte simulé", email: "audit@example.invalid" },
          bots: { b1: bot("b1", "Alpha"), b2: bot("b2", "Bravo"), b3: bot("b3", "Charlie") } });
        // Like App.tsx: Réglages sits in its own boundary and follows the store's section.
        function Settings() {
          const section = useStore((s) => s.appSettings);
          return section ? React.createElement(ErrorBoundary, { area: "settings" }, React.createElement(AppSettings, { section })) : React.createElement("p", null, "Réglages fermés");
        }
        const view = query.get("view");
        if (view === "settings") useStore.getState().openAppSettings(query.get("section") || "usage");
        const View = view === "settings" ? Settings : view === "spend" ? SpendSettingsBlock : AutomationsPanel;
        createRoot(document.getElementById("root")).render(React.createElement(View));
      `;
    },
    configureServer(server) {
      server.middlewares.use("/__test_resilience", async (_req, res) => {
        res.setHeader("content-type", "text/html");
        res.end(await server.transformIndexHtml("/__test_resilience", `<!doctype html><html lang="fr"><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><div id="root"></div><script type="module" src="${entry}"></script></body></html>`));
      });
    },
  }] });
  await vite.listen();
  browser = await chromium.launch({ executablePath: process.env.SKLUBOT_CHROMIUM_EXECUTABLE });
  const origin = vite.resolvedUrls.local[0];
  const newPage = async (routes) => {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: "fr-FR" });
    page.setDefaultTimeout(15_000);
    await page.route("**/api/**", async (route) => {
      const path = new URL(route.request().url()).pathname.replace(/^\/api/, "");
      const answer = routes(path, route.request().method());
      if (answer) return route.fulfill(answer);
      return route.fulfill({ status: 404, json: { error: "Absent du test." } });
    });
    return page;
  };

  await context.test("a broken section leaves the header, the navigation and the cross usable", async () => {
    // A /usage reply without its totals: the section throws while drawing.
    const page = await newPage((path) => path === "/usage" ? { json: { month: "2026-12" } } : null);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    try {
      await page.goto(`${origin}__test_resilience?view=settings&section=usage`);
      const card = page.locator(".display-error");
      await card.first().waitFor();
      assert.equal(await page.locator('.display-error[data-area="settings-pane"]').count(), 1, "the error card sits in the pane");
      assert.equal(await page.locator('.display-error[data-area="settings"]').count(), 0, "the whole window is not replaced");
      assert.equal(await page.getByRole("button", { name: "Retour", exact: true }).isVisible(), true);
      assert.equal(await page.getByRole("button", { name: "Fermer les réglages", exact: true }).isVisible(), true);
      await page.locator(".settings-nav-item").filter({ hasText: "Général" }).first().click();
      await card.waitFor({ state: "detached" });
      await page.getByRole("button", { name: "Fermer les réglages", exact: true }).click();
      await page.getByText("Réglages fermés", { exact: true }).waitFor();
    } finally { await page.close(); }
  });

  await context.test("Consommation: a failed /usage can be retried and does not hide the independent blocks", async () => {
    let fail = true;
    const page = await newPage((path) => {
      if (path === "/usage") return fail ? { status: 503, json: { error: "Consommation momentanément indisponible." } } : { json: usage };
      if (path === "/spend") return { json: { settings: { checkpointUsd: 5 } } };
      return null;
    });
    try {
      await page.goto(`${origin}__test_resilience?view=settings&section=usage`);
      await page.getByRole("alert").filter({ hasText: "Consommation momentanément indisponible." }).waitFor();
      assert.equal(await page.getByText("Point d'étape de dépense", { exact: true }).isVisible(), true, "the spend checkpoint stays shown");
      assert.equal(await page.getByLabel("Me demander après chaque").inputValue(), "5");
      fail = false;
      // The first « Réessayer » is the section's own, right under its error (the independent blocks below have theirs).
      await page.locator(".settings-pane > button", { hasText: "Réessayer" }).first().click();
      await page.getByText("Coût estimé", { exact: true }).waitFor();
      assert.equal(await page.getByRole("alert").filter({ hasText: "Consommation momentanément indisponible." }).count(), 0);
    } finally { await page.close(); }
  });

  await context.test("the spend checkpoint says when its value could not be read", async () => {
    const page = await newPage((path, method) => path === "/spend" ? (method === "PUT" ? { json: { settings: { checkpointUsd: 7 } } } : { status: 503, json: { error: "Réglage de dépense indisponible." } }) : null);
    try {
      await page.goto(`${origin}__test_resilience?view=spend`);
      await page.getByRole("alert").filter({ hasText: "Réglage de dépense indisponible." }).waitFor();
      // A later successful save clears the read's error.
      await page.getByLabel("Me demander après chaque").fill("7");
      await page.getByRole("button", { name: "Enregistrer", exact: true }).click();
      await page.getByRole("alert").filter({ hasText: "Réglage de dépense indisponible." }).waitFor({ state: "detached" });
    } finally { await page.close(); }
  });

  await context.test("Automatisations: one bot's failing routines keep the flows and the other routines", async () => {
    const page = await newPage((path) => {
      if (path === "/triggers") return { json: { triggers: [
        { id: "t1", event: "board.task_done", botId: "b1", action: "flow", target: "f1" },
        { id: "t2", event: "board.task_done", botId: "b1", action: "routine", target: "r1" },
      ] } };
      if (path === "/flows") return { json: { flows: [{ id: "f1", name: "Parcours du matin", steps: [] }] } };
      if (path === "/bots/b1/routines") return { json: { routines: [{ id: "r1", name: "Routine du soir" }] } };
      if (path === "/bots/b2/routines") return { status: 500, json: { error: "Bot introuvable." } };
      if (path === "/bots/b3/routines") return { json: { routines: [] } };
      return null;
    });
    try {
      await page.goto(`${origin}__test_resilience?view=automations`);
      await page.getByText("« Parcours du matin »").waitFor();
      await page.getByText("« Routine du soir »").waitFor();
      assert.equal(await page.getByText("« ? »").count(), 0);
    } finally { await page.close(); }
  });
});
