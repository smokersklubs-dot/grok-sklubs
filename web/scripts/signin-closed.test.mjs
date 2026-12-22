// A server closed to new accounts: the sign-in screen must not invite a visitor to create one, at any step. With open
// sign-ups or a valid invitation, nothing changes. The real component in Chromium.
//
//   cd web && node --experimental-strip-types --no-warnings --test scripts/signin-closed.test.mjs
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

const HTML = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><div id="root"></div><script type="module">
import React from "react";
import { createRoot } from "react-dom/client";
import { SignIn } from "/src/components/SignIn.tsx";
import "/src/styles/tokens.css"; import "/src/styles/base.css";
import { useStore } from "/src/store.ts"; import { localeReady } from "/src/i18n/index.ts";
await localeReady; useStore.setState({ locale: "fr", signupOpen: new URLSearchParams(location.search).get("open") === "1", hosted: { links: { pricing: "/tarifs", terms: "/cgu", legal: "/mentions-legales", privacy: "/confidentialite" } } });
createRoot(document.getElementById("root")).render(React.createElement(SignIn));
</script></body></html>`;

/** The words of each step, for a visitor who has no account. */
async function steps(query) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: "fr-FR" });
  page.setDefaultTimeout(8000);
  const body = await server.transformIndexHtml("/signin-closed.html", HTML);
  await page.route((url) => url.pathname === "/signin-closed.html" && !url.searchParams.has("html-proxy"), (r) => r.fulfill({ contentType: "text/html", body }));
  await page.route("**/api/**", (r) => {
    const { pathname } = new URL(r.request().url());
    const json = (value, status = 200) => r.fulfill({ status, contentType: "application/json", body: JSON.stringify(value) });
    if (pathname === "/api/auth/password/status") return json({ mail: true });
    if (pathname === "/api/auth/email-link") return json({ ok: true });
    if (pathname === "/api/plan-invites/bonne") return json({ invite: { plan: { id: "free", nameFr: "Gratuit", nameEn: "Free" } } });
    if (pathname === "/api/plan-invites/perdue") return json({ error: "gone" }, 404);
    if (pathname === "/api/plans") return json({ plans: [{ id: "pro", nameFr: "Pro", nameEn: "Pro", kind: "included", priceEur: 29 }], payable: false });
    return json({ error: "x" }, 404);
  });
  await page.goto(`${base}signin-closed.html${query}`);
  const card = page.locator(".auth-card"), said = [];
  await card.locator("input[type=email]").waitFor({ timeout: 45_000 });
  await page.waitForLoadState("networkidle");
  said.push(await card.innerText());
  await card.locator("input[type=email]").fill("visiteur@example.test");
  await card.locator("button[type=submit]").click();
  await card.locator("input[type=password]").waitFor();
  said.push(await card.innerText());
  await card.getByRole("button", { name: "Recevoir un lien de connexion par e-mail" }).click();
  await card.getByText("Regarde ta boîte mail").waitFor();
  said.push(await card.innerText());
  await page.close();
  return said;
}
/** The phone menu of the download page (/telecharger): does it offer to create an account? */
async function downloadMenu(signupOpen) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: "fr-FR" });
  page.setDefaultTimeout(8000);
  const body = await server.transformIndexHtml("/download-closed.html", HTML.replace('import { SignIn } from "/src/components/SignIn.tsx";', 'import SignIn from "/src/components/DownloadPage.tsx";'));
  await page.route((url) => url.pathname === "/download-closed.html" && !url.searchParams.has("html-proxy"), (r) => r.fulfill({ contentType: "text/html", body }));
  await page.route("**/api/**", (r) => (new URL(r.request().url()).pathname === "/api/me" ? r.fulfill({ json: { user: null, signupOpen } }) : r.fulfill({ status: 404, json: { error: "x" } })));
  await page.goto(`${base}download-closed.html`);
  await page.locator(".pub-nav button[aria-expanded]").first().waitFor({ timeout: 45_000 });
  await page.waitForLoadState("networkidle");
  await page.locator(".pub-nav button[aria-expanded]").first().click();
  await page.getByRole("link", { name: "Se connecter" }).last().waitFor();
  const offers = await page.getByRole("link", { name: "Créer un compte gratuit" }).count();
  await page.close();
  return offers;
}
const INVITES = /inscription(?!s sont fermées)|ton compte commence|Gratuit pour commencer|crée ton compte|Pas encore de compte|Créer un compte/i;

for (const [where, query] of [["no invitation", ""], ["an invitation that is no longer valid", "?plan_invite=perdue"], ["a link to a plan not open yet", "?plan=pro"]]) {
  test(`sign-ups closed, ${where}: no step speaks of creating an account`, { skip, timeout: 120_000 }, async () => {
    const [start, password, sent] = await steps(query);
    assert.match(start, /^Connexion$/m, start);
    assert.match(start, /Les inscriptions sont fermées sur ce serveur/, "it still says why");
    for (const text of [start, password, sent]) assert.doesNotMatch(text, INVITES);
    assert.match(password, /reçois un lien par e-mail/i, "an account without a password still knows what to do");
    assert.match(sent, /Si cette adresse peut recevoir un lien/, "nothing says whether an account uses the address");
  });
}

for (const [where, query] of [["sign-ups open", "?open=1"], ["sign-ups closed, but a valid invitation", "?plan_invite=bonne"]]) {
  test(`${where}: the words stay as they were`, { skip, timeout: 120_000 }, async () => {
    const [start, password] = await steps(query);
    assert.match(start, /Connexion ou inscription/);
    assert.match(start, /Gratuit pour commencer/);
    assert.match(password, /ou crée ton compte si tu es nouveau/);
    assert.match(password, /Créer un compte avec un mot de passe/);
  });
}

test("the download page's menu offers to create an account only when sign-ups are open", { skip, timeout: 120_000 }, async () => {
  assert.equal(await downloadMenu(true), 1);
  assert.equal(await downloadMenu(false), 0);
});

test("sign-ups open, a link to a plan not open yet: the page says that the account starts on the free plan", { skip, timeout: 120_000 }, async () => {
  const [start] = await steps("?open=1&plan=pro");
  assert.match(start, /« Pro » n'est pas encore ouverte/);
});
