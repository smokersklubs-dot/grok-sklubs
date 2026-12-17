// From a fresh checkout after npm run build: node --import tsx web/scripts/e2e-public-signup.mjs
// Built app, real routes and a new SQLite database. No payment, mail, Google or remote provider.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { Hono } from "hono";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";

process.chdir(fileURLToPath(new URL("../../", import.meta.url)));
assert(!existsSync(".env"), "Use a clean checkout without a .env file");
assert(existsSync("web/dist/index.html"), "Run npm run build first");
const data = mkdtempSync(join(tmpdir(), "sklubot-plans-"));
const app = new Hono();
const listener = serve({ fetch: app.fetch, port: 0, hostname: "127.0.0.1" });
let browser;
try {
  await once(listener, "listening");
  const origin = "http://127.0.0.1:" + listener.address().port;
  // Do not inherit provider credentials or the operator's data directory.
  for (const key of Object.keys(process.env)) {
    if (!/^(PATH|HOME|TMPDIR|LANG|TZ|PLAYWRIGHT_BROWSERS_PATH|PW_CHROMIUM|SYSTEMROOT|TEMP|TMP|LOCALAPPDATA|USERPROFILE)$/i.test(key))
      delete process.env[key];
  }
  Object.assign(process.env, {
    PUBLIC_URL: origin, DATA_DIR: data, SESSION_SECRET: randomBytes(32).toString("hex"),
    NO_SCHEDULER: "1", COMPUTER: "browser", OPEN_SIGNUP: "1", HOSTED_MODE: "1",
    FREE_COMPUTERS_MAX: "0", EMAIL_VERIFICATION: "0", VOICE_LOCAL: "0", VOICE_KOKORO: "0",
  });
  const { users } = await import("../../server/src/store.ts");
  const { hashPassword } = await import("../../server/src/auth.ts");
  users.create("operator@example.test", "Operator", hashPassword(randomBytes(20).toString("hex")), "fr");
  const { api, site } = await import("../../server/src/routes.ts");
  const { subscriptions } = await import("../../server/src/hosted.ts");
  app.route("/api", api);
  app.route("/", site);
  app.use("*", serveStatic({ root: "./web/dist" }));
  app.get("*", serveStatic({ path: "./web/dist/index.html" }));
  const { hosted } = await (await app.request(origin + "/api/public/landing?locale=fr")).json();
  assert.equal(hosted.freeComputers, "none");
  browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
  for (const [width, id] of [[390, "free"], [1280, "byok"]]) {
    const phone = width === 390;
    const context = await browser.newContext({
      viewport: { width, height: 840 }, locale: "fr-FR", isMobile: phone, hasTouch: phone, serviceWorkers: "block",
    });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    const gate = Promise.withResolvers();
    await page.route("**/*", async r => {
      const url = new URL(r.request().url());
      if (url.origin !== origin) return r.abort();
      if (url.pathname === "/api/plans") await gate.promise;
      return r.continue();
    });
    try {
      await page.goto(origin + "/?lang=fr", { waitUntil: "domcontentloaded" });
      await page.locator(".ln-plan.is-free").waitFor();
      assert.equal(await page.locator(".ln-plan").count(), hosted.plans.length);
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      assert.match(await page.locator(".ln-plan.is-free").innerText(), /sans ordinateur/i);
      const name = hosted.plans.find(p => p.id === id).nameFr;
      const card = page.locator(".ln-plan").filter({ has: page.getByRole("heading", { name, exact: true }) });
      await card.locator("button").click();
      await page.locator("input[type=email]").fill("pilot-" + width + "@example.test");
      await page.locator(".auth-form button[type=submit]").click();
      await page.locator(".signin-switch button").click();
      const box = page.locator("input[required][type=checkbox]").first();
      await box.check();
      assert.equal(new URL(page.url()).searchParams.get("plan"), id);
      gate.resolve();
      await page.locator(".signin-notice.is-invite").filter({ hasText: name }).waitFor();
      assert(await box.isChecked(), "A late plan label must not reset consent");
      await page.locator("input[autocomplete=given-name]").fill("Pilot");
      await page.locator("input[autocomplete=new-password]").fill(randomBytes(16).toString("hex"));
      const pending = page.waitForResponse(r => r.url() === origin + "/api/auth/signup");
      await page.locator(".auth-form button[type=submit]").click();
      const response = await pending;
      assert(response.ok(), "Signup returned HTTP " + response.status());
      const { user } = await response.json();
      const sub = subscriptions.get(user.id);
      assert.equal(sub.planId, id);
      assert.equal(sub.status, phone ? "active" : "trial");
      assert.deepEqual(errors, []);
      console.log("PASS", width, id, sub.status);
    } finally {
      gate.resolve();
      await context.close();
    }
  }
} finally {
  await browser?.close();
  listener.close();
  listener.closeAllConnections();
  rmSync(data, { force: true, recursive: true });
}
