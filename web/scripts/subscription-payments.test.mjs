import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { mustRun } from "./require-env.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const entry = "/subscription-payments-test.mjs";
let chromium;
try { ({ chromium } = await import("playwright")); } catch { /* optional outside CI */ }
const plan = (id, priceEur, nameFr) => ({
  id, kind: priceEur ? "included" : "free", nameFr, nameEn: nameFr, descriptionFr: "", descriptionEn: "",
  priceEur, aiBudgetEur: 10, maxBots: 2, maxAwakeComputers: 1, storageGb: 1, maxRoutines: 2,
  public: true, position: 0, archived: false, sharedAgents: false, meetings: false,
});
const plans = [plan("free", 0, "Gratuit"), plan("starter", 19.9, "Essentiel"), plan("pro", 49.95, "Studio")];
const subscription = (changes = {}) => ({
  enabled: true, environment: "sandbox", managed: false, cancelAt: null,
  pendingPlanId: null, canCancelCheckout: false, reconciliationRequired: false, ...changes,
});
const account = (current = plans[1], changes = {}) => ({
  operator: false, plan: current, status: "active", trialEndsAt: null, periodEnd: null, graceEndsAt: null,
  month: "2026-12", resetAt: Date.UTC(2027, 0, 1), spentEur: 0, budgetEur: 10, creditEur: 0, operatorKeys: true,
  usage: { bots: 0, maxBots: 2, routines: 0, maxRoutines: 2, awake: 0, maxAwake: 1, storageBytes: 0, storageLimitBytes: 1e9 },
  contactUrl: "", plans, ...changes,
});
const key = (method, path, owner = "account-a") => `${owner} ${method} ${path}`;

// Render the shipped components and API helper. All API/provider replies are synthetic; checkout URLs stay on this page.
test("subscription payments preserve consent, account isolation and hosted recovery in Chromium", {
  skip: mustRun("SKLUBOT_REQUIRE_BROWSER", !chromium && "Playwright is not installed"), timeout: 180_000,
}, async (context) => {
  const { createServer } = await import("vite");
  const cacheDir = await mkdtemp(join(tmpdir(), "sklubot-subscriptions-vite-"));
  let vite, browser;
  context.after(async () => {
    await browser?.close();
    await vite?.close();
    await rm(cacheDir, { recursive: true, force: true, maxRetries: 3 });
  });
  vite = await createServer({ root, cacheDir, logLevel: "error", server: { port: 0 }, plugins: [{
    name: "subscription-payments-test", enforce: "pre",
    resolveId(id) { if (id === entry) return `\0${entry}`; },
    load(id) {
      if (id !== `\0${entry}`) return;
      return `
        import React from "react";
        import { createRoot } from "react-dom/client";
        import { SubscriptionPayments } from "/src/components/SubscriptionPayments.tsx";
        import { SubscriptionSection } from "/src/components/Hosted.tsx";
        import { useStore } from "/src/store.ts";
        import { setLocale } from "/src/i18n/index.ts";
        import "/src/styles/tokens.css";
        import "/src/styles/base.css";
        import "/src/styles/panels.css";
        const fixture = window.__subscriptionFixture;
        await setLocale("fr");
        const user = id => ({ id, name: id, email: id + "@example.invalid" });
        useStore.setState({ user: user("account-a"), locale: "fr", hosted: null, usageTick: 0 });
        window.__switchSubscriptionAccount = id => useStore.setState({ user: user(id) });
        function Ready({ children }) {
          React.useEffect(() => { window.__subscriptionReady = true; }, []);
          return children;
        }
        createRoot(document.getElementById("root")).render(React.createElement(Ready, null,
          fixture.hosted ? React.createElement(SubscriptionSection, { title: "Mon abonnement" })
            : React.createElement(SubscriptionPayments, { plans: fixture.plans })));
      `;
    },
    configureServer(server) {
      server.middlewares.use("/__test_subscription", async (_req, res) => {
        res.setHeader("content-type", "text/html");
        res.end(await server.transformIndexHtml("/__test_subscription", `<!doctype html><html lang="fr"><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><main id="root" class="settings-pane"></main><script type="module" src="${entry}"></script></body></html>`));
      });
    },
  }] });
  await vite.listen();
  browser = await chromium.launch({ executablePath: process.env.SKLUBOT_CHROMIUM_EXECUTABLE });
  const origin = vite.resolvedUrls.local[0];

  const open = async (testContext, options = {}) => {
    const page = await browser.newPage({ viewport: { width: options.width ?? 1280, height: 900 }, locale: "fr-FR" });
    page.setDefaultTimeout(15_000);
    const calls = [], errors = [], unexpected = [], waiters = [], pending = new Map();
    const payments = { "account-a": subscription(), "account-b": subscription(), ...options.payments };
    const accounts = { "account-a": account(), "account-b": account(), ...options.accounts };
    const holds = new Set(options.hold ?? []);
    page.on("pageerror", error => errors.push(error.message));
    await page.addInitScript(fixture => {
      window.__subscriptionFixture = fixture;
      window.__subscriptionFetches = [];
      const realFetch = window.fetch.bind(window);
      window.fetch = (input, init = {}) => {
        if (!String(input).startsWith("/api/")) return realFetch(input, init);
        const record = { path: String(input).slice(4), method: init.method, account: new Headers(init.headers).get("X-Sklubot-Account"), aborted: false, settled: false };
        window.__subscriptionFetches.push(record);
        init.signal?.addEventListener("abort", () => { record.aborted = true; }, { once: true });
        return realFetch(input, init).then(response => { record.settled = true; return response; }, error => { record.settled = true; throw error; });
      };
    }, { hosted: !!options.hosted, plans });
    await page.route("**/api/**", async route => {
      const request = route.request(), path = new URL(request.url()).pathname.slice(4), method = request.method();
      const owner = request.headers()["x-sklubot-account"] ?? null;
      const call = { path, method, account: owner, body: request.postData() ? request.postDataJSON() : undefined };
      const callKey = key(method, path, owner);
      calls.push(call);
      const hold = holds.has(callKey) ? new Promise(resolve => pending.set(callKey, resolve)) : null;
      for (const waiter of waiters.splice(0)) waiter();
      if (hold) await hold;
      let json, status = 200;
      if (path === "/billing/credits" && method === "GET") json = { operator: true };
      else if (!owner || !accounts[owner]) { status = 412; json = { error: "Expected account binding is missing." }; }
      else if (method === "GET" && path === "/billing") json = accounts[owner];
      else if (method === "GET" && path === "/billing/subscription") json = payments[owner];
      else if (method === "POST" && path === "/billing/subscription/checkout") json = { url: `#checkout-${owner}-${call.body.planId}` };
      else if (method === "POST" && path === "/billing/subscription/portal") json = { url: `#portal-${owner}` };
      else if (method === "POST" && path === "/billing/subscription/checkout/cancel") {
        payments[owner] = subscription(); json = { ok: true };
      } else { unexpected.push(call); status = 501; json = { error: "Unstubbed API request." }; }
      const override = options.responses?.[callKey];
      if (override) ({ status = 200, json } = override);
      try { await route.fulfill({ status, json }); }
      catch (error) {
        // A held read is deliberately aborted on account changes; it must never be shown in the new account.
        if (!page.isClosed() && !hold) throw error;
      }
    });
    testContext.after(async () => {
      for (const resolve of pending.values()) resolve();
      await page.close();
      assert.deepEqual(errors, [], "no runtime errors in the rendered payment component");
      assert.deepEqual(unexpected, [], "all API activity stays inside the simulated provider");
    });
    await page.goto(`${origin}__test_subscription`);
    await page.waitForFunction(() => window.__subscriptionReady);
    return {
      page, calls, payments,
      waitCall: async (method, path, owner = "account-a") => {
        while (!calls.some(call => call.method === method && call.path === path && call.account === owner)) await new Promise((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error(`Missing request: ${key(method, path, owner)}`)), 15_000);
          waiters.push(() => { clearTimeout(timer); resolve(); });
        });
      },
      release: callKey => { assert.ok(pending.has(callKey), `held request exists: ${callKey}`); pending.get(callKey)(); pending.delete(callKey); holds.delete(callKey); },
    };
  };
  const pay = page => page.getByRole("button", { name: "Continuer vers le paiement", exact: true });
  const chooser = page => page.getByRole("combobox", { name: "Offre mensuelle" });
  const tick = page => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));

  await context.test("recurring consent is explicit, resets on plan changes, and submits the exact displayed price", async t => {
    const { page, calls } = await open(t);
    await pay(page).waitFor();
    assert.equal(await page.getByRole("checkbox").isChecked(), false);
    assert.equal(await pay(page).isDisabled(), true);
    assert.deepEqual(await chooser(page).locator("option").evaluateAll(nodes => nodes.map(node => node.value)), ["starter", "pro"]);
    assert.match(await page.getByRole("checkbox").locator("..").innerText(), /19,90\s*€.*par mois.*renouvellement automatique/);
    await page.getByRole("checkbox").check();
    assert.equal(await pay(page).isEnabled(), true);
    await chooser(page).selectOption("pro");
    assert.equal(await page.getByRole("checkbox").isChecked(), false);
    assert.equal(await pay(page).isDisabled(), true);
    assert.match(await page.getByRole("checkbox").locator("..").innerText(), /49,95\s*€/);
    assert.equal(calls.filter(call => call.method === "POST").length, 0);
    await page.getByRole("checkbox").check();
    await pay(page).click();
    await page.waitForURL(/#checkout-account-a-pro$/);
    assert.deepEqual(calls.filter(call => call.method === "POST"), [{
      method: "POST", path: "/billing/subscription/checkout", account: "account-a",
      body: { planId: "pro", acceptedPriceEur: 49.95, acceptRecurring: true },
    }]);
  });

  await context.test("a pending checkout request locks controls and cannot be submitted twice", async t => {
    const checkout = key("POST", "/billing/subscription/checkout");
    const fixture = await open(t, { hold: [checkout] }), { page, calls } = fixture;
    await page.getByRole("checkbox").check();
    await pay(page).click();
    await fixture.waitCall("POST", "/billing/subscription/checkout");
    const opening = page.getByRole("button", { name: "Ouverture…", exact: true });
    assert.equal(await opening.isDisabled(), true);
    assert.equal(await chooser(page).isDisabled(), true);
    assert.equal(await page.getByRole("checkbox").isDisabled(), true);
    await opening.evaluate(button => { button.click(); button.click(); });
    await tick(page);
    assert.equal(calls.filter(call => call.method === "POST").length, 1);
    fixture.release(checkout);
    await page.waitForURL(/#checkout-account-a-starter$/);
  });

  await context.test("creating or uncertain provider state requires reconciliation before another checkout", async t => {
    const { page, calls } = await open(t, { payments: { "account-a": subscription({ pendingPlanId: "pro", reconciliationRequired: true }) } });
    await page.getByRole("status").filter({ hasText: "Une demande de paiement attend une vérification" }).waitFor();
    assert.equal(await pay(page).count(), 0);
    assert.equal(await chooser(page).count(), 0);
    assert.equal(await page.getByRole("checkbox").count(), 0);
    assert.equal(calls.filter(call => call.method === "POST").length, 0);
  });

  await context.test("Hosted keeps billing management visible for a suspended account on mobile", async t => {
    const { page, calls } = await open(t, { hosted: true, width: 390,
      accounts: { "account-a": account(plans[2], { status: "suspended" }) },
      payments: { "account-a": subscription({ enabled: false, managed: true, cancelAt: Date.UTC(2027, 0, 1) }) },
    });
    await page.getByRole("status").filter({ hasText: "Ton compte est suspendu" }).waitFor();
    await page.getByText(/Résiliation prévue le/).waitFor();
    const manage = page.getByRole("button", { name: "Gérer ou résilier mon abonnement", exact: true });
    await manage.waitFor();
    assert.equal(await manage.isEnabled(), true);
    assert.equal(await pay(page).count(), 0);
    await manage.click();
    await page.waitForURL(/#portal-account-a$/);
    assert.deepEqual(calls.filter(call => call.method === "POST"), [{ method: "POST", path: "/billing/subscription/portal", account: "account-a", body: {} }]);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
  });

  await context.test("changing accounts aborts an old payment-status read and clears its result", async t => {
    const read = key("GET", "/billing/subscription");
    const fixture = await open(t, { hold: [read], payments: { "account-a": subscription({ managed: true }) } }), { page } = fixture;
    await fixture.waitCall("GET", "/billing/subscription");
    await page.evaluate(() => window.__switchSubscriptionAccount("account-b"));
    await fixture.waitCall("GET", "/billing/subscription", "account-b");
    await pay(page).waitFor();
    assert.equal(await page.getByRole("checkbox").isChecked(), false);
    assert.equal(await page.evaluate(() => window.__subscriptionFetches.find(call => call.path === "/billing/subscription" && call.account === "account-a").aborted), true);
    fixture.release(read);
    await tick(page);
    assert.equal(await page.getByRole("button", { name: "Gérer ou résilier mon abonnement", exact: true }).count(), 0);
    assert.equal(await pay(page).isDisabled(), true);
  });

  for (const failed of [false, true]) await context.test(`changing accounts ignores the old checkout ${failed ? "error" : "URL"}`, async t => {
    const checkout = key("POST", "/billing/subscription/checkout");
    const fixture = await open(t, { hold: [checkout], responses: failed ? { [checkout]: { status: 503, json: { error: "Ancien compte : erreur simulée." } } } : {} });
    const { page, calls } = fixture;
    await page.getByRole("checkbox").check();
    await pay(page).click();
    await fixture.waitCall("POST", "/billing/subscription/checkout");
    await page.evaluate(() => window.__switchSubscriptionAccount("account-b"));
    await pay(page).waitFor();
    assert.equal(await pay(page).isDisabled(), true);
    assert.equal(await page.getByRole("checkbox").isChecked(), false);
    fixture.release(checkout);
    await page.waitForFunction(() => window.__subscriptionFetches.some(call => call.method === "POST" && call.account === "account-a" && call.settled));
    await tick(page);
    assert.equal(new URL(page.url()).hash, "", "old checkout must not navigate the new account");
    assert.equal(await page.getByRole("alert").count(), 0, "old checkout errors must not leak into the new account");
    await page.getByRole("checkbox").check();
    await pay(page).click();
    await page.waitForURL(/#checkout-account-b-starter$/);
    assert.deepEqual(calls.filter(call => call.method === "POST").map(call => call.account), ["account-a", "account-b"]);
  });

  await context.test("Hosted reloads plans for the new account and discards a late old billing response", async t => {
    const read = key("GET", "/billing"), ownPlan = plan("private-b", 149.95, "Offre du compte B");
    const fixture = await open(t, { hosted: true, hold: [read], accounts: {
      "account-a": account(plan("private-a", 7.5, "Offre du compte A")),
      "account-b": account(ownPlan, { plans: [ownPlan] }),
    } }), { page } = fixture;
    await fixture.waitCall("GET", "/billing");
    await page.evaluate(() => window.__switchSubscriptionAccount("account-b"));
    await fixture.waitCall("GET", "/billing", "account-b");
    await page.locator(".hosted-plan-name").filter({ hasText: "Offre du compte B" }).waitFor();
    await page.getByRole("checkbox").waitFor();
    assert.match(await page.getByRole("checkbox").locator("..").innerText(), /149,95\s*€/);
    assert.equal(await page.evaluate(() => window.__subscriptionFetches.find(call => call.path === "/billing" && call.account === "account-a").aborted), true);
    fixture.release(read);
    await tick(page);
    assert.equal(await page.locator(".hosted-plan-name").innerText(), "Offre du compte B");
    assert.equal(await page.getByText("Offre du compte A", { exact: true }).count(), 0);
  });

  await context.test("canceling an unpaid checkout requires an explicit action and refreshes the provider state", async t => {
    const cancellation = key("POST", "/billing/subscription/checkout/cancel");
    const fixture = await open(t, { hold: [cancellation], payments: {
      "account-a": subscription({ pendingPlanId: "pro", canCancelCheckout: true }),
    } }), { page, calls } = fixture;
    const cancel = page.getByRole("button", { name: "Annuler cette demande de paiement non réglée", exact: true });
    await cancel.waitFor();
    assert.equal(await chooser(page).inputValue(), "pro");
    assert.equal(await page.getByRole("checkbox").isChecked(), false);
    assert.equal(calls.filter(call => call.method === "POST").length, 0);
    await cancel.click();
    await fixture.waitCall("POST", "/billing/subscription/checkout/cancel");
    assert.equal(await cancel.isDisabled(), true);
    assert.equal(await chooser(page).isDisabled(), true);
    assert.deepEqual(calls.filter(call => call.method === "POST"), [{ method: "POST", path: "/billing/subscription/checkout/cancel", account: "account-a", body: { confirm: true } }]);
    fixture.release(cancellation);
    await cancel.waitFor({ state: "detached" });
    assert.equal(calls.filter(call => call.method === "GET" && call.path === "/billing/subscription").length, 2);
    assert.equal(await chooser(page).inputValue(), "starter");
    assert.equal(await pay(page).isDisabled(), true);
    assert.equal(await page.getByRole("checkbox").isChecked(), false);
  });
});
