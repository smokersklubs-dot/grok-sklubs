import assert from "node:assert/strict";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { mustRun } from "./require-env.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const entry = "/ai-accounts-test.mjs";
let chromium;
try { ({ chromium } = await import("playwright")); } catch { /* optional browser test outside CI */ }

test("one click starts Claude or Codex for the selected bot; switching waits for sign-in", {
  skip: mustRun("SKLUBOT_REQUIRE_BROWSER", !chromium && "Playwright is not installed"), timeout: 90_000,
}, async () => {
  const { createServer } = await import("vite");
  const vite = await createServer({ root, logLevel: "error", server: { port: 0 }, plugins: [{
    name: "ai-accounts-test",
    enforce: "pre",
    resolveId(id, importer) {
      if (id === entry) return `\0${entry}`;
      if (id === "./LiveScreen" && importer?.endsWith("/AiAccounts.tsx")) return "\0ai-accounts-test-screen";
    },
    load(id) {
      if (id === "\0ai-accounts-test-screen") return "export const LiveScreen = () => null;";
      if (id !== `\0${entry}`) return;
      return `
      import React from "react";
      import { createRoot } from "react-dom/client";
      import { AiAccountCards } from "/src/components/AiAccounts.tsx";
      import { useStore } from "/src/store.ts";
      useStore.setState({ locale: "fr", selectedId: "bot-one" });
      createRoot(document.getElementById("root")).render(React.createElement(React.StrictMode, null,
        React.createElement(AiAccountCards, { hideOpenRouter: true })));
      `;
    },
    configureServer(server) {
      server.middlewares.use("/__test_ai_accounts", async (_req, res) => {
        res.setHeader("content-type", "text/html");
        res.end(await server.transformIndexHtml("/__test_ai_accounts", `<div id="root"></div><script type="module" src="${entry}"></script>`));
      });
    },
  }] });
  await vite.listen();
  const browser = await chromium.launch({ executablePath: process.env.SKLUBOT_CHROMIUM_EXECUTABLE });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 900 }, locale: "fr-FR" });
    const starts = [], uses = [];
    let signedIn = false;
    await page.route("**/api/**", async (route) => {
      const { pathname } = new URL(route.request().url());
      if (pathname === "/api/connect-subscription") return route.fulfill({ json: {
        allowed: true, personalChatGPT: false, mainBotId: "bot-one",
        bots: [{ id: "bot-one", name: "Premier", primary: true, model: "" }, { id: "bot-two", name: "Deuxième", primary: false, model: "" }],
      } });
      if (pathname === "/api/coarena") return route.fulfill({ json: { ref: null } });
      if (pathname === "/api/connect-subscription/status") return route.fulfill({ json: { signedIn } });
      if (pathname === "/api/connect-subscription/start") {
        const body = route.request().postDataJSON();
        starts.push(body);
        return route.fulfill({ json: { botId: body.botId } });
      }
      if (pathname === "/api/connect-subscription/use") {
        uses.push(route.request().postDataJSON());
        return route.fulfill({ json: { model: "codex:default" } });
      }
      return route.fulfill({ status: 404, json: {} });
    });
    await page.goto(`${vite.resolvedUrls.local[0]}__test_ai_accounts`);
    await page.getByLabel("Sur l'ordinateur de quel bot ?").selectOption("bot-two");
    for (const [label, engine] of [["Connecter Claude Code", "claude-code"], ["Connecter ChatGPT / Codex", "codex"]]) {
      const started = page.waitForRequest((req) => req.url().endsWith("/api/connect-subscription/start"));
      await page.getByRole("button", { name: label, exact: true }).click();
      await started;
      const flow = page.getByRole("dialog", { name: /^Connexion à/ });
      await flow.getByRole("button", { name: "Vérifier", exact: true }).waitFor();
      assert.deepEqual(starts.at(-1), { botId: "bot-two", engine, personal: false });
      assert.equal(uses.length, 0);
      if (engine === "claude-code") {
        await flow.press("Escape");
        await flow.waitFor({ state: "hidden" });
      } else {
        signedIn = true;
        await flow.getByRole("button", { name: "Vérifier", exact: true }).click();
        await flow.getByRole("button", { name: "Terminer", exact: true }).click();
        await flow.waitFor({ state: "hidden" });
      }
    }
    assert.equal(starts.length, 2, "React StrictMode does not start twice");
    assert.deepEqual(uses, [{ botId: "bot-two", engine: "codex" }]);
  } finally { await browser.close(); await vite.close(); }
});
