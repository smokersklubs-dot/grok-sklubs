import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { Hono } from "hono";
import { serveStatic } from "@hono/node-server/serve-static";

/** Hosted mode: the public pages are not rewritten on the way, the hashed files are kept, search engines get a sitemap. */
const dir = mkdtempSync(path.join(tmpdir(), "sklubot-public-cache-"));
process.env.DATA_DIR = dir;
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.HOSTED_MODE = "1";
process.env.PUBLIC_URL = "https://bots.example.test";

const { site } = await import("../src/routes.js");
const { hostedSettings } = await import("../src/hosted.js");
const hardening = await import("../src/hardening.js");

test("every public page asks proxies not to rewrite it", async () => {
  for (const p of ["/tarifs", "/pricing", "/cgu", "/terms", "/mentions-legales", "/legal-notice", "/confidentialite", "/privacy", "/suppression-compte", "/account-deletion"]) {
    const res = await site.request(p);
    assert.equal(res.status, 200, p);
    assert.match(res.headers.get("cache-control") ?? "", /\bno-transform\b/, p);
  }
  assert.match((await site.request("/cgu")).headers.get("cache-control")!, /^public, max-age=300\b/, "the cache itself is unchanged");
});

test("the files named after their content are kept a year, the page shown for a missing one is not", async () => {
  const web = path.join(dir, "web");
  mkdirSync(path.join(web, "assets"), { recursive: true });
  writeFileSync(path.join(web, "assets", "app-a1b2c3.js"), "1");
  const app = new Hono();
  app.use("/assets/*", hardening.hashedAssets());
  app.use("*", hardening.htmlNoTransform());
  app.use("*", serveStatic({ root: path.relative(process.cwd(), web) }));
  app.get("*", (c) => c.html("<!doctype html><title>x</title>", 404));
  const kept = await app.request("/assets/app-a1b2c3.js");
  assert.equal(kept.status, 200);
  assert.equal(kept.headers.get("cache-control"), "public, max-age=31536000, immutable");
  const missing = await app.request("/assets/app-old.js");
  assert.equal(missing.status, 404);
  assert.equal(missing.headers.get("cache-control"), "no-cache, no-transform");
});

test("the sitemap is announced once the legal details are filled in, not before", async () => {
  const s = hostedSettings.get();
  assert.equal((await site.request("/sitemap.xml")).status, 404);
  assert.doesNotMatch(await (await site.request("/robots.txt")).text(), /Sitemap:/);
  const filled = Object.fromEntries(Object.keys(s.legal).map((k) => [k, "Donnée fictive"]));
  hostedSettings.save({ legal: filled }, "test");
  const map = await site.request("/sitemap.xml");
  assert.equal(map.status, 200);
  assert.match(map.headers.get("content-type")!, /^application\/xml/);
  const urls = [...(await map.text()).matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  assert.deepEqual(urls, ["/", "/telecharger", "/tarifs", "/pricing", "/cgu", "/terms", "/mentions-legales", "/legal-notice", "/confidentialite", "/privacy"].map((p) => `https://bots.example.test${p}`));
  const robots = await (await site.request("/robots.txt")).text();
  assert.match(robots, /^User-agent: \*$/m);
  assert.match(robots, /^Disallow: \/api\/$/m);
  assert.match(robots, /^Sitemap: https:\/\/bots\.example\.test\/sitemap\.xml$/m);
});
