import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { mustRun } from "./require-env.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
let chromium;
try { ({ chromium } = await import("playwright")); } catch { /* Required by CI. */ }

test("shared controls: copy errors, failed confirmations and modal keyboard focus remain usable", {
  skip: mustRun("SKLUBOT_REQUIRE_BROWSER", !chromium && "Playwright is not installed"), timeout: 120_000,
}, async (context) => {
  const { createServer } = await import("vite");
  const cacheDir = await mkdtemp(join(tmpdir(), "sklubot-ui-controls-"));
  let server, browser;
  context.after(async () => { await browser?.close(); await server?.close(); await rm(cacheDir, { recursive: true, force: true }); });
  const entry = "/ui-controls-regression.mjs";
  server = await createServer({ root, cacheDir, logLevel: "error", server: { port: 0 }, plugins: [{
    name: "ui-controls-regression", enforce: "pre",
    resolveId(id) { return id === entry ? `\0${entry}` : undefined; },
    load(id) {
      if (id !== `\0${entry}`) return;
      return `
        import React, { useState } from "react";
        import { createRoot } from "react-dom/client";
        import { CopyButton, ConfirmButton, Modal } from "/src/components/ui.tsx";
        import { useStore } from "/src/store.ts";
        import "/src/styles/tokens.css";
        import "/src/styles/base.css";
        useStore.setState({ locale: "fr" });
        const h = React.createElement;
        function Controls() {
          const [view, setView] = useState(null);
          const [attempts, setAttempts] = useState(0);
          const toast = useStore(state => state.toast);
          return h(React.Fragment, null,
            h("main", { style: { padding: 20, display: "grid", gap: 16 } },
              h("h1", null, "Régression des contrôles partagés"),
              h(CopyButton, { text: "Qualification clipboard fixture", label: "Copier le texte de test" }),
              h(ConfirmButton, { label: "Action de test", confirmLabel: "Confirmer l’action de test", onConfirm: async () => {
                setAttempts(value => value + 1);
                if (!attempts) throw new Error("Échec simulé de l’action");
                useStore.getState().showToast("Action de test réussie");
              }}),
              h("output", { "aria-label": "Nombre de tentatives" }, String(attempts)),
              h("button", { type: "button", onClick: () => setView("visible") }, "Ouvrir le formulaire"),
              h("button", { type: "button", onClick: () => setView("busy") }, "Ouvrir la fenêtre occupée"),
              h("button", { type: "button" }, "Action de fond"),
              h("output", { "aria-label": "Retour de l’action", role: "status" }, toast?.text ?? "")),
            view && h(Modal, { title: "Fenêtre de test", hideTitle: view === "busy", onClose: () => setView(null) },
              view === "busy" ? h("button", { type: "button", disabled: true }, "Chargement") : h(React.Fragment, null,
                h("input", { "aria-label": "Champ masqué", "data-autofocus": true, style: { display: "none" } }),
                h("fieldset", { disabled: true }, h("input", { "aria-label": "Champ indisponible" })),
                h("input", { "aria-label": "Champ visible" }),
                h("button", { type: "button" }, "Dernier contrôle"))));
        }
        createRoot(document.getElementById("root")).render(h(React.StrictMode, null, h(Controls)));
      `;
    },
    configureServer(vite) {
      vite.middlewares.use("/__ui_controls", async (_request, response) => {
        response.setHeader("content-type", "text/html");
        response.end(await vite.transformIndexHtml("/__ui_controls", `<!doctype html><html lang="fr"><head><meta name="viewport" content="width=device-width, initial-scale=1"><title>UI controls regression</title></head><body><div id="root"></div><script type="module" src="${entry}"></script></body></html>`));
      });
    },
  }] });
  await server.listen();
  browser = await chromium.launch();
  for (const width of [390, 1440]) {
    const page = await browser.newPage({ viewport: { width, height: 900 }, locale: "fr-FR" });
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.addInitScript(() => Object.defineProperty(navigator, "clipboard", { configurable: true, value: {
      writeText: async () => { throw new DOMException("Fixture clipboard refusal", "NotAllowedError"); },
    } }));
    await page.goto(`${server.resolvedUrls.local[0]}__ui_controls`, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Copier le texte de test" }).click();
    await page.getByLabel("Retour de l’action").filter({ hasText: /Copie impossible/ }).waitFor();

    await page.getByRole("button", { name: "Action de test", exact: true }).click();
    assert.equal(await page.getByLabel("Nombre de tentatives").textContent(), "0", "first click only asks for confirmation");
    await page.getByRole("button", { name: "Confirmer l’action de test", exact: true }).click();
    await page.getByLabel("Retour de l’action").filter({ hasText: "Échec simulé de l’action" }).waitFor();
    assert(await page.getByRole("button", { name: "Action de test", exact: true }).isEnabled());
    await page.getByRole("button", { name: "Action de test", exact: true }).click();
    await page.getByRole("button", { name: "Confirmer l’action de test", exact: true }).click();
    await page.getByLabel("Retour de l’action").filter({ hasText: "Action de test réussie" }).waitFor();
    assert.equal(await page.getByLabel("Nombre de tentatives").textContent(), "2");

    const opener = page.getByRole("button", { name: "Ouvrir le formulaire", exact: true });
    await opener.click();
    assert(await page.getByLabel("Champ visible").evaluate(el => el === document.activeElement), "hidden autofocus and disabled fieldsets are ignored");
    await page.getByRole("button", { name: "Dernier contrôle", exact: true }).focus();
    await page.keyboard.press("Tab");
    assert(await page.getByRole("button", { name: "Fermer", exact: true }).evaluate(el => el === document.activeElement));
    await page.keyboard.press("Shift+Tab");
    assert(await page.getByRole("button", { name: "Dernier contrôle", exact: true }).evaluate(el => el === document.activeElement));
    await page.keyboard.press("Escape");
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    assert(await opener.evaluate(el => el === document.activeElement), "focus returns to the opener");

    const busyOpener = page.getByRole("button", { name: "Ouvrir la fenêtre occupée", exact: true });
    await busyOpener.click();
    await page.keyboard.press("Tab");
    assert(await page.getByRole("dialog").evaluate(el => el === document.activeElement), "a dialog with no enabled controls keeps focus");
    await page.keyboard.press("Shift+Tab");
    assert(await page.getByRole("dialog").evaluate(el => el === document.activeElement));
    await page.keyboard.press("Escape");
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    assert(await busyOpener.evaluate(el => el === document.activeElement));
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `no page overflow at ${width}px`);
    assert.deepEqual(errors, [], "no unhandled confirmation rejection");
    await page.close();
  }
});
