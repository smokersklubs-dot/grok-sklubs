import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { mustRun } from "./require-env.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const entry = "/ai-accounts-test.mjs";
let chromium;
try { ({ chromium } = await import("playwright")); } catch { /* optional browser test outside CI */ }

test("AI account controls use the selected bot and no longer offer Ergo", {
  skip: mustRun("SKLUBOT_REQUIRE_BROWSER", !chromium && "Playwright is not installed"), timeout: 90_000,
}, async (testContext) => {
  const { createServer } = await import("vite");
  // The other browser suites start Vite at the same time. Give this virtual entry its own optimized dependencies.
  const cacheDir = await mkdtemp(join(tmpdir(), "sklubot-ai-accounts-vite-"));
  let vite;
  let browser;
  testContext.after(async () => {
    await browser?.close();
    await vite?.close();
    await rm(cacheDir, { recursive: true, force: true, maxRetries: 3 });
  });
  vite = await createServer({ root, cacheDir, logLevel: "error", server: { port: 0 }, plugins: [{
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
  browser = await chromium.launch({ executablePath: process.env.SKLUBOT_CHROMIUM_EXECUTABLE });
  const page = await browser.newPage({ viewport: { width: 390, height: 900 }, locale: "fr-FR" });
  const starts = [], uses = [];
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  let signedIn = false;
  const agreements = [], models = [];
  await page.route("**/api/**", async (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname === "/api/connect-subscription") return route.fulfill({ json: {
      allowed: true, personalChatGPT: false, mainBotId: "bot-one",
      bots: [{ id: "bot-one", name: "Premier", primary: true, model: "" }, { id: "bot-two", name: "Deuxième", primary: false, model: "" }],
    } });
    if (pathname === "/api/freellmapi") return route.fulfill({ json: {
      available: true, accepted: agreements.length > 0, freeRef: "up-freellmapi:kilo-auto/free", dailyLimit: 30,
      providers: [{ id: "openrouter", name: "OpenRouter", link: "https://openrouter.ai/keys", ref: "up-freellmapi:openrouter/free", connected: false }],
    } });
    if (pathname === "/api/reliability") { agreements.push(route.request().postDataJSON()); return route.fulfill({ json: {} }); }
    if (pathname === "/api/bots/bot-two" && route.request().method() === "PATCH") { models.push(route.request().postDataJSON()); return route.fulfill({ json: {} }); }
    if (pathname === "/api/freellmapi/openrouter") return route.fulfill({ status: 400, json: { error: "Le fournisseur a refusé la clé." } });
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
  try { await page.getByLabel("Sur l'ordinateur de quel bot ?").selectOption("bot-two"); }
  catch (error) { throw new Error(`Account controls did not load. Browser errors: ${errors.join(" | ") || "none"}`, { cause: error }); }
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
  assert.equal(await page.getByRole("heading", { name: "Amazon Ergo 1.0", exact: true }).count(), 0);
  const card = page.getByRole("article").filter({ has: page.getByRole("heading", { name: "FreeLLMAPI", exact: true }) });
  // The service without a key says what it may do with the messages, and is used only once agreed to.
  await card.getByText(/^Kilo : un service extérieur.*peut garder tes messages et les réutiliser/).waitFor();
  assert.equal(await card.getByRole("button", { name: "Utiliser sans clé", exact: true }).count(), 0);
  assert.deepEqual([agreements, models], [[], []]);
  await card.getByRole("button", { name: "J'accepte le service gratuit externe", exact: true }).click();
  await card.getByRole("button", { name: "Utiliser sans clé", exact: true }).waitFor();
  assert.deepEqual([agreements, models], [[{ freeServiceAccepted: { Kilo: true } }], [{ model: "up-freellmapi:kilo-auto/free" }]]);
  await card.getByPlaceholder("Colle la clé").fill("synthetic-invalid-key");
  await card.getByRole("button", { name: "Tester et enregistrer la clé", exact: true }).click();
  await card.getByText("Le fournisseur a refusé la clé.", { exact: true }).waitFor();
  assert.deepEqual(errors, []);
});
