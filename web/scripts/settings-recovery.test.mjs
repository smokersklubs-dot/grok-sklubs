import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { mustRun } from "./require-env.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const entry = "/settings-recovery-test.mjs";
let chromium;
try { ({ chromium } = await import("playwright")); } catch { /* optional outside CI */ }

// Every API response below is synthetic. No account, provider, SMTP server or model is contacted.
test("settings forms retain their errors, recover, and keep asynchronous controls usable", {
  skip: mustRun("SKLUBOT_REQUIRE_BROWSER", !chromium && "Playwright is not installed"), timeout: 180_000,
}, async (context) => {
  const { createServer } = await import("vite");
  const cacheDir = await mkdtemp(join(tmpdir(), "sklubot-settings-recovery-vite-"));
  const shots = process.env.SKLUBOT_UI_AUDIT_SHOTS;
  if (shots) { assert.ok(isAbsolute(shots), "screenshot directory must be absolute"); await mkdir(shots, { recursive: true }); }
  let vite, browser;
  context.after(async () => {
    await browser?.close();
    await vite?.close();
    await rm(cacheDir, { recursive: true, force: true, maxRetries: 3 });
  });
  const children = {
    "./AiAccounts": ["AiAccountCards"], "./OpenRouterConnect": ["OpenRouterFreePanel"],
    "./TeamModels": ["TeamModels"], "./ClaudeTeamAccess": ["ClaudeTeamAccess"],
    "./MonService": ["MonServiceSection"], "./ModelGroups": ["ModelGroupsPanel"],
    "./KeyQuota": ["KeyQuotaPanel"], "./SecretsFilesProviders": ["ApiProvidersSection", "ServerModelPricesSection"],
  };
  vite = await createServer({ root, cacheDir, logLevel: "error", server: { port: 0 }, plugins: [{
    name: "settings-recovery-test", enforce: "pre",
    resolveId(id, importer) {
      if (id === entry) return `\0${entry}`;
      if (importer?.endsWith("/Reliability.tsx") && children[id]) return `\0settings-child:${id}`;
      if (importer?.endsWith("/SecretsFilesProviders.tsx") && id === "./OpenAccess") return "\0settings-provider-keys";
      if (importer?.endsWith("/SecretsFilesProviders.tsx") && id === "./AiAccounts") return "\0settings-openrouter-card";
      if (importer?.endsWith("/AppSettings.tsx") && ["./GoogleLogin", "./ServerUpdate", "./BackupSettings", "./SettingsNavigation"].includes(id)) return `\0settings-account-child:${id}`;
    },
    load(id) {
      if (id === "\0settings-child:./AiAccounts") return "import React from 'react'; export const AiAccountCards = ({ onChanged }) => React.createElement('button', { type: 'button', onClick: onChanged }, 'Accord donné sur une carte');";
      if (id.startsWith("\0settings-child:")) return children[id.slice("\0settings-child:".length)].map((name) => `export const ${name} = () => null;`).join("\n");
      if (id === "\0settings-provider-keys") return "export const ProviderKeysBlock = () => null;";
      if (id === "\0settings-openrouter-card") return "export const OpenRouterCard = () => null;";
      if (id === "\0settings-account-child:./GoogleLogin") return "export const GoogleAccountBlock = ({ children }) => children; export const GoogleLoginSettings = () => null;";
      if (id === "\0settings-account-child:./ServerUpdate") return "export const ServerUpdateSettings = () => null;";
      if (id === "\0settings-account-child:./BackupSettings") return "export const BackupSettings = () => null;";
      if (id === "\0settings-account-child:./SettingsNavigation") return "export const SettingsNavigation = () => null; export const KeyboardShortcuts = () => null;";
      if (id !== `\0${entry}`) return;
      return `
        import React from "react";
        import { createRoot } from "react-dom/client";
        import { AccountEmailBlock, EmailConfirmPage, ForgotPassword, ResetPasswordPage, ServerMailSettings } from "/src/components/AccountRecovery.tsx";
        import { GoogleAccountBlock } from "/src/components/GoogleLogin.tsx";
        import { VerifyEmailPage } from "/src/components/VerifyEmail.tsx";
        import { OpenRouterSignInButton } from "/src/components/OpenRouterConnect.tsx";
        import { ApiProvidersSection } from "/src/components/SecretsFilesProviders.tsx";
        import { ModelsSection } from "/src/components/Reliability.tsx";
        import { ModelHealthLine } from "/src/components/ModelHealth.tsx";
        import { useStore } from "/src/store.ts";
        import "/src/styles/tokens.css";
        import "/src/styles/base.css";
        import "/src/styles/shell.css";
        import "/src/styles/panels.css";
        import "/src/components/GoogleLogin.css";
        const query = new URLSearchParams(location.search);
        document.documentElement.dataset.theme = query.get("theme") || "light";
        useStore.setState({ locale: "fr", user: { id: "audit-user", name: "Compte simulé", email: "audit@example.invalid" },
          serverOwner: query.get("serverOwner") === "false" ? false : query.get("serverOwner") === "true" ? true : null });
        const AppSettings = React.lazy(() => import("/src/components/AppSettings.tsx").then(m => ({ default: m.AppSettings })));
        const views = {
          email: [AccountEmailBlock, {}], smtp: [ServerMailSettings, {}],
          forgot: [ForgotPassword, { initialEmail: "audit@example.invalid", onBack() {} }],
          reset: [ResetPasswordPage, { token: "synthetic-test-token", onDone() {} }],
          confirm: [EmailConfirmPage, { token: "synthetic-confirmation-token" }],
          verify: [VerifyEmailPage, { token: "synthetic-confirmation-token", onDone() {} }],
          password: [GoogleAccountBlock, { children: "Formulaire habituel" }],
          security: [AppSettings, { section: "account" }],
          oauth: [OpenRouterSignInButton, {}], providers: [ApiProvidersSection, { onChanged() {} }],
          models: [ModelsSection, {}], health: [ModelHealthLine, { botId: "audit-bot", model: "audit-model" }],
        };
        const view = query.get("view") || "email";
        const [View, props] = views[view];
        const content = React.createElement(React.Suspense, { fallback: React.createElement("p", null, "Chargement…") }, React.createElement(View, props));
        // Match the real parents: reset/confirmation already own their sign-in card; account settings own their padding.
        const framed = view === "forgot"
          ? React.createElement("main", { className: "signin" }, React.createElement("div", { className: "signin-card" }, content))
          : ["reset", "confirm", "verify", "security"].includes(view) ? content
          : React.createElement("section", { className: "app-settings-content settings-pane", "aria-label": "Formulaire testé" }, content);
        function Ready({ children }) {
          React.useEffect(() => { document.body.dataset.settingsReady = "true"; }, []);
          return children;
        }
        createRoot(document.getElementById("root")).render(React.createElement(React.StrictMode, null,
          React.createElement(Ready, null,
            React.createElement("p", { className: "muted small", style: { maxWidth: 720, padding: "16px 14px 0", margin: "0 auto" } }, "Audit d’interface — API simulée"), framed)));
      `;
    },
    configureServer(server) {
      server.middlewares.use("/__test_settings", async (_req, res) => {
        res.setHeader("content-type", "text/html");
        res.end(await server.transformIndexHtml("/__test_settings", `<!doctype html><html lang="fr"><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><div id="root"></div><script type="module" src="${entry}"></script></body></html>`));
      });
    },
  }] });
  await vite.listen();
  browser = await chromium.launch({ executablePath: process.env.SKLUBOT_CHROMIUM_EXECUTABLE });
  const origin = vite.resolvedUrls.local[0];
  const open = async (page, view, theme = "light") => page.goto(`${origin}__test_settings?view=${view}&theme=${theme}`);
  const photo = async (page, name) => { if (shots) await page.screenshot({ path: join(shots, name), fullPage: true, animations: "disabled" }); };
  const fits = async (page) => {
    const layout = await page.evaluate(() => ({
      view: new URLSearchParams(location.search).get("view"), viewport: innerWidth, width: document.documentElement.scrollWidth,
      overflow: [...document.querySelectorAll("body *")].flatMap((element) => {
        const r = element.getBoundingClientRect();
        if (!r.width || !r.height || (r.left >= -1 && r.right <= innerWidth + 1)) return [];
        return [{ selector: element.tagName.toLowerCase() + (element.id ? "#" + element.id : "") + (element.getAttribute("class") ? "." + element.getAttribute("class").trim().replace(/\s+/g, ".") : ""),
          left: Math.round(r.left), right: Math.round(r.right), width: Math.round(r.width), text: element.textContent?.trim().slice(0, 100) }];
      }).slice(0, 12),
    }));
    assert.ok(layout.width <= layout.viewport + 1 && layout.overflow.length === 0, `form must not overflow the viewport: ${JSON.stringify(layout)}`);
  };

  await context.test("e-mail 2FA and failed reads are recoverable at 390/1440 px in both themes", async () => {
    for (const width of [390, 1440]) for (const theme of ["light", "dark"]) {
      const page = await browser.newPage({ viewport: { width, height: 900 }, locale: "fr-FR", hasTouch: width === 390 });
      page.setDefaultTimeout(15_000);
      const errors = [], sent = [];
      page.on("pageerror", (e) => errors.push(e.message));
      let failedRead = true, failedWrite = true;
      await page.route("**/api/**", async (route) => {
        const request = route.request();
        if (new URL(request.url()).pathname !== "/api/account/email") return route.fulfill({ status: 404, json: {} });
        if (request.method() === "GET") return failedRead
          ? route.fulfill({ status: 503, json: { error: "Lecture du compte indisponible." } })
          : route.fulfill({ json: { email: "audit@example.invalid", pending: null, mail: false, hasPassword: true, twoFactor: true } });
        sent.push(request.postDataJSON());
        if (failedWrite) return route.fulfill({ status: 401, json: { error: "Code de double authentification invalide." } });
        failedRead = true;
        return route.fulfill({ json: { applied: true, pending: null } });
      });
      await open(page, "email", theme);
      await page.getByRole("alert").filter({ hasText: "Lecture du compte indisponible." }).waitFor();
      await photo(page, `settings-email-load-error-${width}-${theme}.png`);
      await fits(page);
      failedRead = false;
      await page.getByRole("button", { name: "Réessayer", exact: true }).click();
      const email = page.getByLabel("Nouvelle adresse", { exact: true });
      const password = page.getByLabel("Ton mot de passe, pour confirmer", { exact: true });
      const code = page.getByLabel("Code de l'appli ou code de secours", { exact: true });
      await email.fill("changed@example.invalid");
      await password.fill("synthetic-password");
      const save = page.getByRole("button", { name: "Changer d'adresse", exact: true });
      assert.equal(await save.isDisabled(), true, "2FA is required before submitting");
      await code.fill("111111");
      await save.click();
      await page.getByRole("alert").filter({ hasText: "Code de double authentification invalide." }).waitFor();
      assert.deepEqual(sent.at(-1), { email: "changed@example.invalid", password: "synthetic-password", code: "111111" });
      assert.equal(await email.inputValue(), "changed@example.invalid");
      assert.equal(await password.inputValue(), "synthetic-password");
      await photo(page, `settings-email-2fa-error-${width}-${theme}.png`);
      await fits(page);
      failedWrite = false;
      await code.fill("222222");
      await save.click();
      await page.getByText("Adresse changée.", { exact: true }).waitFor();
      await page.getByRole("alert").filter({ hasText: "Lecture du compte indisponible." }).waitFor();
      assert.equal(await email.isVisible(), true, "a failed refresh must not erase the form after success");
      failedRead = false;
      await page.getByRole("button", { name: "Réessayer", exact: true }).click();
      await page.getByRole("alert").filter({ hasText: "Lecture du compte indisponible." }).waitFor({ state: "hidden" });
      assert.equal(sent.length, 2);
      assert.deepEqual(errors, []);
      await page.close();
    }
  });

  await context.test("SMTP and password recovery distinguish temporary failures from absent settings or expired links", async () => {
    const page = await browser.newPage({ viewport: { width: 390, height: 900 }, locale: "fr-FR" });
    page.setDefaultTimeout(15_000);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    let failed = true;
    await page.route("**/api/**", async (route) => {
      const path = new URL(route.request().url()).pathname;
      if (failed) return route.fulfill({ status: 503, json: { error: "Service momentanément indisponible." } });
      if (path === "/api/settings/smtp") return route.fulfill({ json: { configured: false, source: null, host: "", port: 587, tlsMode: "starttls", username: "", hasPassword: false, from: "" } });
      if (path === "/api/auth/password/status") return route.fulfill({ json: { mail: true } });
      if (path === "/api/auth/password/reset/check") return route.fulfill({ json: { valid: true } });
      return route.fulfill({ status: 404, json: {} });
    });
    for (const width of [360, 390]) for (const view of ["smtp", "forgot", "reset"]) {
      await page.setViewportSize({ width, height: 900 });
      failed = true;
      await open(page, view);
      await page.getByRole("alert").filter({ hasText: "Service momentanément indisponible." }).waitFor();
      assert.equal(await page.getByText("Ce serveur ne peut pas envoyer d'e-mails", { exact: true }).count(), 0);
      assert.equal(await page.getByText("Ce lien a expiré ou a déjà servi. Demande-en un nouveau.", { exact: true }).count(), 0);
      failed = false;
      await page.getByRole("button", { name: "Réessayer", exact: true }).click();
      if (view === "smtp") {
        await page.getByLabel("Serveur SMTP", { exact: true }).waitFor();
        await page.getByLabel("Serveur SMTP", { exact: true }).fill("smtp.example.invalid");
        await page.getByLabel("Port", { exact: true }).fill("99999");
        assert.equal(await page.getByRole("button", { name: "Enregistrer", exact: true }).isDisabled(), true);
        const relayButton = page.getByRole("button", { name: "Reprendre les réglages du relais des bots (onglet E-mail)", exact: true });
        assert.equal(await relayButton.evaluate((element) => element.scrollWidth <= element.clientWidth + 1 && element.scrollHeight <= element.clientHeight + 1), true, "the relay button label must remain fully visible");
      } else if (view === "forgot") {
        await page.getByRole("alert").waitFor({ state: "hidden" });
        // Clearing the previous error happens before the retry's /status response.
        // Wait for the enabled control itself, not just for the alert to disappear.
        await page.getByRole("button", { name: "Envoyer le lien", exact: true, disabled: false }).waitFor();
        assert.equal(await page.getByRole("button", { name: "Envoyer le lien", exact: true }).isEnabled(), true);
      } else {
        await page.getByLabel("Nouveau mot de passe", { exact: true }).waitFor();
      }
      await photo(page, `settings-${view}-${width}-light.png`);
      await fits(page);
    }
    assert.deepEqual(errors, []);
    await page.close();
  });

  await context.test("SMTP settings stay hidden without a request when the signed-in account is not the server owner", async () => {
    const page = await browser.newPage({ viewport: { width: 390, height: 900 }, locale: "fr-FR" });
    page.setDefaultTimeout(15_000);
    const requests = [], errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.route("**/api/**", async (route) => {
      const request = route.request();
      requests.push({ path: new URL(request.url()).pathname, method: request.method() });
      return route.fulfill({ json: { configured: false, source: null, host: "", port: 587, tlsMode: "starttls", username: "", hasPassword: false, from: "" } });
    });
    try {
      await page.goto(`${origin}__test_settings?view=smtp&serverOwner=false`);
      // The parent effect runs after the settings' mount effects, including their StrictMode replay.
      await page.waitForFunction(() => document.body.dataset.settingsReady === "true");
      const settings = page.getByRole("region", { name: "Formulaire testé", exact: true });
      await settings.locator(".pane-heading").waitFor({ state: "hidden" });
      assert.deepEqual(requests, [], "a known non-owner must not request the owner-only SMTP endpoint");
      assert.equal((await settings.textContent()).trim(), "", "neither SMTP controls nor a retry button should be displayed");
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });

  await context.test("closed OAuth popups release the button and late replies never navigate the main page", async () => {
    const page = await browser.newPage({ viewport: { width: 390, height: 900 }, locale: "fr-FR" });
    page.setDefaultTimeout(15_000);
    let release, requested;
    const received = new Promise((resolve) => { requested = resolve; });
    const response = new Promise((resolve) => { release = resolve; });
    await page.route("**/api/**", async (route) => {
      if (!route.request().url().endsWith("/api/openrouter/oauth/start")) return route.fulfill({ status: 404, json: {} });
      requested();
      await response;
      return route.fulfill({ json: { url: `${origin}__oauth_simulated` } });
    });
    try {
      await open(page, "oauth");
      const url = page.url();
      const button = page.getByRole("button", { name: "Se connecter avec OpenRouter", exact: true });
      const [popup] = await Promise.all([page.waitForEvent("popup"), button.click()]);
      await received;
      await popup.close();
      await button.waitFor();
      assert.equal(await button.isEnabled(), true);
      const completed = page.waitForResponse((r) => r.url().endsWith("/api/openrouter/oauth/start"));
      release();
      await completed;
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      assert.equal(page.url(), url, "cancelling the popup must not redirect the application");
      const [second] = await Promise.all([page.waitForEvent("popup"), button.click()]);
      await second.close();
      await button.waitFor();
      assert.equal(await button.isEnabled(), true);
    } finally { release(); await page.close(); }
  });

  await context.test("StrictMode confirms a single-use e-mail link once and keeps its successful result", async () => {
    const page = await browser.newPage({ viewport: { width: 390, height: 900 }, locale: "fr-FR" });
    page.setDefaultTimeout(15_000);
    let confirmations = 0;
    await page.route("**/api/**", async (route) => {
      assert.equal(new URL(route.request().url()).pathname, "/api/auth/email/confirm");
      confirmations++;
      return confirmations === 1
        ? route.fulfill({ json: { email: "confirmed@example.invalid" } })
        : route.fulfill({ status: 400, json: { error: "Ce lien a déjà servi." } });
    });
    await open(page, "confirm");
    await page.getByRole("status").filter({ hasText: "Ton adresse est maintenant confirmed@example.invalid." }).waitFor();
    assert.equal(confirmations, 1);
    assert.equal(await page.getByRole("alert").count(), 0);
    await page.close();
  });

  await context.test("a confirmation link opened outside the account asks for its password, says when it is wrong, then confirms", async () => {
    const why = "Ce navigateur n'est pas connecté à ce compte. Tape le mot de passe du compte pour confirmer.";
    for (const [view, path, done] of [["verify", "/api/auth/verify-email", "ton adresse est confirmée"], ["confirm", "/api/auth/email/confirm", "Ton adresse est maintenant confirmed@example.invalid."]]) {
      const page = await browser.newPage({ viewport: { width: 390, height: 900 }, locale: "fr-FR" });
      page.setDefaultTimeout(15_000);
      const sent = [];
      await page.route("**/api/**", async (route) => {
        const url = new URL(route.request().url()).pathname;
        if (url === "/api/me") return route.fulfill({ json: { user: null } });
        assert.equal(url, path);
        const b = route.request().postDataJSON();
        assert.equal(b.token, "synthetic-confirmation-token");
        if (!b.password) return route.fulfill({ status: 403, json: { error: why, code: "confirm_password" } });
        sent.push(b.password);
        return b.password === "synthetic-right"
          ? route.fulfill({ json: { ok: true, email: "confirmed@example.invalid" } })
          : route.fulfill({ status: 401, json: { error: "Le mot de passe est faux.", code: "confirm_password" } });
      });
      await open(page, view);
      await page.getByText(why).waitFor();
      await photo(page, `${view}-password-390.png`);
      const button = page.getByRole("button", { name: "Confirmer", exact: true });
      assert.equal(await button.isDisabled(), true);
      await page.getByLabel("Ton mot de passe").fill("synthetic-wrong");
      await button.click();
      await page.getByRole("alert").filter({ hasText: "Le mot de passe est faux." }).waitFor();
      await fits(page);
      await page.getByLabel("Ton mot de passe").fill("synthetic-right");
      await button.click();
      await page.getByRole("status").filter({ hasText: done }).waitFor();
      assert.deepEqual(sent, ["synthetic-wrong", "synthetic-right"]);
      assert.equal(await page.getByLabel("Ton mot de passe").count(), 0);
      await page.close();
    }
  });

  await context.test("a first password is chosen from an e-mailed link when the server sends e-mail, else in the page", async () => {
    for (const mail of [true, false]) {
      const page = await browser.newPage({ viewport: { width: 390, height: 900 }, locale: "fr-FR" });
      page.setDefaultTimeout(15_000);
      const sent = [];
      let hasPassword = false;
      await page.route("**/api/**", async (route) => {
        const request = route.request(), url = new URL(request.url()).pathname;
        if (url === "/api/account/google") return route.fulfill({ json: { enabled: true, linked: true, email: "google@example.invalid", hasPassword, mail } });
        assert.equal(url, "/api/account/google/password");
        sent.push(request.postDataJSON());
        if (!mail) hasPassword = true;
        return route.fulfill({ json: mail ? { ok: true, sent: true } : { ok: true } });
      });
      await open(page, "password");
      if (mail) {
        await page.getByText("ouvre le lien que nous envoyons à audit@example.invalid").waitFor();
        assert.equal(await page.locator("input[type=password]").count(), 0);
        await page.getByRole("button", { name: "Envoyer le lien" }).click();
        await page.getByRole("status").filter({ hasText: "Lien envoyé à audit@example.invalid." }).waitFor();
        await photo(page, "first-password-link-390.png");
        assert.deepEqual(sent, [{}]);
      } else {
        for (const n of [0, 1]) await page.locator("input[type=password]").nth(n).fill("synthetic-password");
        await page.getByRole("button", { name: "Choisir ce mot de passe" }).click();
        await page.getByText("Formulaire habituel").waitFor();
        assert.deepEqual(sent, [{ next: "synthetic-password" }]);
      }
      await fits(page);
      await page.close();
    }
  });

  await context.test("StrictMode starts 2FA once and the real account page immediately updates the e-mail code requirement", async () => {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, locale: "fr-FR", acceptDownloads: true });
    page.setDefaultTimeout(20_000);
    const errors = [], changes = [];
    page.on("pageerror", (e) => errors.push(e.message));
    let enabled = false, setups = 0;
    const state = () => ({ enabled, enabledAt: enabled ? 1_700_000_000_000 : null, recoveryLeft: enabled ? 1 : 0, hasPassword: true });
    await page.route("**/api/**", async (route) => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      if (path === "/api/account/email") {
        if (request.method() === "GET") return route.fulfill({ json: { email: "audit@example.invalid", pending: null, mail: false, hasPassword: true, twoFactor: enabled } });
        changes.push(request.postDataJSON());
        return route.fulfill({ json: { applied: true, pending: null } });
      }
      if (path === "/api/account/2fa") return route.fulfill({ json: { twoFactor: state(), sessions: 1 } });
      if (path === "/api/account/2fa/setup") {
        setups++;
        const secret = setups === 1 ? "JBSWY3DPEHPK3PXP" : "MFRGGZDFMZTWQ2LK";
        return route.fulfill({ json: { secret, uri: `otpauth://totp/Sklubot:audit?secret=${secret}&issuer=Sklubot` } });
      }
      if (path === "/api/account/2fa/confirm") {
        assert.deepEqual(request.postDataJSON(), { code: "123456" });
        enabled = true;
        return route.fulfill({ json: { recoveryCodes: ["abcd-efgh-ijkl"], twoFactor: state() } });
      }
      if (path === "/api/account/2fa/disable") {
        assert.deepEqual(request.postDataJSON(), { code: "333333", password: "synthetic-password" });
        enabled = false;
        return route.fulfill({ json: { twoFactor: state() } });
      }
      if (path === "/api/settings/smtp") return route.fulfill({ status: 403, json: { error: "Réglages réservés au propriétaire." } });
      return route.fulfill({ status: 404, json: {} });
    });
    try {
      await open(page, "security");
      const form = page.locator("form.editor").filter({ has: page.getByLabel("Nouvelle adresse", { exact: true }) });
      const code = form.getByLabel("Code de l'appli ou code de secours", { exact: true });
      const save = form.getByRole("button", { name: "Changer d'adresse", exact: true });
      await form.getByLabel("Nouvelle adresse", { exact: true }).fill("enabled@example.invalid");
      await form.getByLabel("Ton mot de passe, pour confirmer", { exact: true }).fill("synthetic-password");
      assert.equal(await code.count(), 0);
      assert.equal(await save.isEnabled(), true);
      await page.getByRole("button", { name: "Activer", exact: true }).click();
      const setupForm = page.locator("form.tfa-panel");
      await setupForm.getByLabel("Tape le code affiché par l'appli", { exact: true }).fill("123456");
      await setupForm.getByRole("button", { name: "Activer", exact: true }).click();
      await code.waitFor();
      assert.equal(setups, 1, "the pending secret must not be replaced by a StrictMode replay");
      assert.equal(await save.isDisabled(), true, "enabling 2FA must require its code without reopening settings");
      assert.equal(await form.getByLabel("Nouvelle adresse", { exact: true }).inputValue(), "enabled@example.invalid", "changing 2FA preserves the e-mail draft");
      const [download] = await Promise.all([
        page.waitForEvent("download"),
        page.getByRole("link", { name: "Télécharger", exact: true }).click(),
      ]);
      assert.equal(await download.failure(), null, "StrictMode must leave a usable recovery-code download");
      assert.equal(download.suggestedFilename(), "sklubot-codes-de-secours.txt");
      const stream = await download.createReadStream();
      assert.ok(stream);
      const chunks = [];
      for await (const chunk of stream) chunks.push(chunk);
      assert.equal(Buffer.concat(chunks).toString("utf8"), "Codes de secours Sklubot (chacun ne sert qu'une fois)\n\nabcd-efgh-ijkl\n");
      await code.fill("222222");
      await save.click();
      await form.getByText("Adresse changée.", { exact: true }).waitFor();
      assert.deepEqual(changes.at(-1), { email: "enabled@example.invalid", password: "synthetic-password", code: "222222" });
      await page.getByRole("button", { name: "Je les ai notés", exact: true }).click();
      await page.getByRole("button", { name: "Désactiver", exact: true }).click();
      const disableForm = page.locator("form.tfa-panel");
      await disableForm.getByLabel("Mot de passe actuel", { exact: true }).fill("synthetic-password");
      await disableForm.getByLabel("Code de l'appli ou code de secours", { exact: true }).fill("333333");
      await disableForm.getByRole("button", { name: "Désactiver", exact: true }).click();
      await code.waitFor({ state: "hidden" });
      await form.getByLabel("Nouvelle adresse", { exact: true }).fill("disabled@example.invalid");
      await form.getByLabel("Ton mot de passe, pour confirmer", { exact: true }).fill("synthetic-password");
      await save.click();
      await form.getByText("Adresse changée.", { exact: true }).waitFor();
      assert.deepEqual(changes.at(-1), { email: "disabled@example.invalid", password: "synthetic-password" });
      assert.equal(changes.length, 2);
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });

  await context.test("switching providers, retrying diagnostics, and rejected autosaves preserve the correct state", async () => {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: "fr-FR" });
    page.setDefaultTimeout(15_000);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    let healthFails = true, saveFails = true, releaseSave, saving;
    const saveStarted = new Promise((resolve) => { saving = resolve; });
    const saveResponse = new Promise((resolve) => { releaseSave = resolve; });
    const settings = { freeRelay: true, fallbackModels: [], envFallbacks: [], maxRetries: 2, maxContinuations: 1, mutualAid: false, freeServicesAccepted: {}, freeServices: ["Kilo", "OpenRouter"] };
    const agreements = [];
    await page.route("**/api/**", async (route) => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      if (path === "/api/api-providers") return route.fulfill({ json: {
        providers: ["Alpha", "Beta"].map((name) => ({ id: name.toLowerCase(), name, baseUrl: `https://${name.toLowerCase()}.example.invalid/v1`, hasKey: true, models: [], images: false, preset: null })),
        presets: { deepseek: { preset: "deepseek", name: "DeepSeek", baseUrl: "https://deepseek.example.invalid/v1", images: false, models: [] } },
      } });
      if (path === "/api/bots/audit-bot/model-health") return healthFails
        ? route.fulfill({ status: 503, json: { error: "Le diagnostic est indisponible." } })
        : route.fulfill({ json: { health: { ref: "audit-model", label: "Modèle simulé", status: "ok", reason: null, ms: 500, checkedAt: 1, fix: null } } });
      if (path === "/api/models") return route.fulfill({ json: { models: [{ ref: "api:synthetic", kind: "api", provider: "Fournisseur simulé", model: "Modèle simulé" }] } });
      if (path === "/api/reliability") {
        if (request.method() === "GET") return route.fulfill({ json: settings });
        if (saveFails) { saving(); await saveResponse; return route.fulfill({ status: 503, json: { error: "Enregistrement momentanément indisponible." } }); }
        const { freeServiceAccepted, ...patch } = request.postDataJSON();
        if (freeServiceAccepted !== undefined) { agreements.push(freeServiceAccepted); settings.freeServicesAccepted = freeServiceAccepted.Kilo ? { Kilo: 1 } : {}; }
        Object.assign(settings, patch);
        return route.fulfill({ json: settings });
      }
      return route.fulfill({ status: 404, json: {} });
    });
    try {
      await open(page, "providers");
      await page.locator(".provider-list li").filter({ hasText: "Alpha" }).getByRole("button", { name: "Modifier", exact: true }).click();
      assert.equal(await page.locator(".provider-form").getByLabel("Nom", { exact: true }).inputValue(), "Alpha");
      await page.locator(".provider-list li").filter({ hasText: "Beta" }).getByRole("button", { name: "Modifier", exact: true }).click();
      assert.equal(await page.locator(".provider-form").getByLabel("Nom", { exact: true }).inputValue(), "Beta");
      await open(page, "health");
      await page.getByText("Le diagnostic est indisponible.", { exact: true }).waitFor();
      healthFails = false;
      await page.getByRole("button", { name: "Vérifier à nouveau", exact: true }).click();
      await page.getByText(/^Modèle simulé répond/).waitFor();
      await open(page, "models");
      const retries = page.getByLabel("Nouveaux essais avant de changer");
      await retries.selectOption("4");
      await saveStarted;
      assert.equal(await retries.isDisabled(), true);
      assert.equal(await page.getByLabel("Suites automatiques").isDisabled(), true);
      releaseSave();
      await page.getByRole("alert").filter({ hasText: "Enregistrement momentanément indisponible." }).waitFor();
      assert.equal(await retries.inputValue(), "2", "a rejected autosave must restore the server value");
      assert.equal(await retries.isEnabled(), true);
      saveFails = false;
      await retries.selectOption("4");
      await page.getByText("Enregistré", { exact: true }).waitFor();
      assert.equal(await retries.inputValue(), "4");
      // The external free service: off until the account agrees, and the agreement can be taken back.
      const free = page.getByRole("switch", { name: "Service gratuit externe — Kilo", exact: true });
      await page.getByText(/^Kilo : un service extérieur.*Sans ton accord, rien ne lui est envoyé\.$/).waitFor();
      assert.equal(await free.getAttribute("aria-checked"), "false");
      await free.click();
      await page.locator('[role="switch"][aria-checked="true"][aria-label="Service gratuit externe — Kilo"]').waitFor();
      await free.click();
      await page.locator('[role="switch"][aria-checked="false"][aria-label="Service gratuit externe — Kilo"]').waitFor();
      assert.deepEqual(agreements, [{ Kilo: true }, { Kilo: false }]);
      assert.equal(await page.getByRole("switch", { name: "Service gratuit externe — OpenRouter", exact: true }).getAttribute("aria-checked"), "false", "each service is agreed to by its own name");
      // Agreed to on the service's own card below: the switch says so at once, ready to take it back.
      settings.freeServicesAccepted = { Kilo: 1 };
      await page.getByRole("button", { name: "Accord donné sur une carte", exact: true }).click();
      await page.locator('[role="switch"][aria-checked="true"][aria-label="Service gratuit externe — Kilo"]').waitFor({ timeout: 5000 });
      await fits(page);
      assert.deepEqual(errors, []);
    } finally { releaseSave(); await page.close(); }
  });
});
