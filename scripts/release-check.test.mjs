// npm run release:check (scripts/release-check.mjs) against a fake site: the right build passes, every way a live
// install can be wrong fails with a readable line. The real thing is tried against a running server by hand (docs/RECETTE.md).
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseArgs, runChecks } from "./release-check.mjs";

const SHA = "40b4f2a239e7f65e24d207a7832d46fb75bdd7ce";
const HTML = `<!doctype html><html><head><script type="module" src="/assets/index-A.js"></script><link rel="stylesheet" href="/assets/index-B.css"></head><body><div id="root"></div></body></html>`;
const CSP = "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'";
const SECURE = { "content-security-policy": CSP, "x-content-type-options": "nosniff", "referrer-policy": "same-origin", "x-frame-options": "DENY" };

function site(over = {}) {
  const routes = {
    "/api/health": [200, { ok: true, status: "ok", code: "ok", version: "0.1.0", commit: SHA, builtAt: "2026-11-30T07:24:00.000Z" }],
    "/": [200, HTML, { "content-type": "text/html; charset=UTF-8", ...SECURE }],
    "/assets/index-A.js": [200, "console.log(1)"], "/assets/index-B.css": [200, "body{}"],
    "/manifest.webmanifest": [200, "{}"], "/icon.svg": [200, "<svg/>"],
    "/api/downloads": [200, { android: null, desktop: [] }], "/telecharger": [200, HTML], "/confidentialite": [200, "<html>"],
    "/api/me": [200, { user: null }], "/api/bots": [401, { error: "unauthorized" }], "/api/health/deep": [401, { error: "unauthorized" }],
    ...over,
  };
  return async (url) => {
    const r = routes[new URL(url).pathname];
    if (!r) return new Response("not found", { status: 404 });
    const [status, body, headers = {}] = r;
    return new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers });
  };
}
const states = (rs) => Object.fromEntries(rs.map((r) => [r.name, r.state]));

test("arguments: the address, --ref (origin/main by default); anything else is refused", () => {
  assert.deepEqual(parseArgs(["https://bots.example.fr/"]), { url: "https://bots.example.fr", ref: "origin/main" });
  assert.deepEqual(parseArgs(["http://localhost:3000", "--ref", "v1.2.0"]), { url: "http://localhost:3000", ref: "v1.2.0" });
  assert.deepEqual(parseArgs(["--ref=HEAD", "http://localhost:3000"]), { url: "http://localhost:3000", ref: "HEAD" });
  assert.throws(() => parseArgs([]), /give the address/);
  assert.throws(() => parseArgs(["bots.example.fr"]), /give the address/);
  assert.throws(() => parseArgs(["https://x.fr", "--force"]), /unknown argument/);
});

test("the expected build on a healthy site: every item passes", async () => {
  const rs = await runChecks("http://localhost:1", { expected: SHA, ref: "origin/main", fetchImpl: site() });
  assert.deepEqual(rs.filter((r) => r.state !== "PASS"), []);
  assert.deepEqual(Object.keys(states(rs)), ["health", "version", "web app", "static files", "public routes", "visitor /api/me", "private routes", "security headers"]);
});

test("another commit, an unknown commit, a server that does not say: the version fails", async () => {
  const other = await runChecks("http://x", { expected: "1111111111111111111111111111111111111111", ref: "origin/main", fetchImpl: site() });
  assert.equal(states(other).version, "FAIL");
  assert.match(other.find((r) => r.name === "version").detail, /live 40b4f2a239e7 ≠ origin\/main 111111111111/);
  const unknown = await runChecks("http://x", { expected: SHA, fetchImpl: site({ "/api/health": [200, { ok: true, status: "ok", code: "ok", version: "0.1.0", commit: "unknown", builtAt: "unknown" }] }) });
  assert.match(unknown.find((r) => r.name === "version").detail, /SOURCE_COMMIT/);
  const old = await runChecks("http://x", { expected: SHA, fetchImpl: site({ "/api/health": [200, { ok: true, status: "ok", code: "ok" }] }) });
  assert.equal(states(old).version, "FAIL");
  const noRef = await runChecks("http://x", { expected: null, ref: "v9", fetchImpl: site() });
  assert.equal(states(noRef).version, "FAIL");
});

test("what a broken install looks like: each one fails its own item, « degraded » only warns", async () => {
  const s = (over) => runChecks("http://x", { expected: SHA, fetchImpl: site(over) }).then(states);
  assert.equal((await s({ "/api/health": [200, { ok: true, status: "degraded", code: "backup_old", version: "0.1.0", commit: SHA }] })).health, "WARN");
  assert.equal((await s({ "/api/health": [503, { ok: false, status: "down", code: "db_write_failed" }] })).health, "FAIL");
  assert.equal((await s({ "/assets/index-A.js": [404, "no"] }))["static files"], "FAIL");
  assert.equal((await s({ "/": [200, "<html>Bad Gateway</html>", { "content-type": "text/html", ...SECURE }] }))["web app"], "FAIL");
  assert.equal((await s({ "/api/me": [200, { user: { id: "u1" } }] }))["visitor /api/me"], "FAIL");
  assert.equal((await s({ "/api/bots": [200, []] }))["private routes"], "FAIL");
  assert.equal((await s({ "/telecharger": [502, "bad gateway"] }))["public routes"], "FAIL");
  assert.equal((await s({ "/": [200, HTML, { "content-type": "text/html" }] }))["security headers"], "FAIL");
});

test("over HTTPS, a missing HSTS header warns (the proxy's job) and never fails", async () => {
  const rs = await runChecks("https://bots.example.test", { expected: SHA, fetchImpl: site() });
  assert.equal(states(rs).HSTS, "WARN");
  assert.equal(rs.filter((r) => r.state === "FAIL").length, 0);
});

test("a site that does not answer fails, it does not crash the check", async () => {
  const rs = await runChecks("http://x", { expected: SHA, fetchImpl: async () => { throw new Error("ECONNREFUSED"); } });
  assert.ok(rs.length >= 5 && rs.every((r) => r.state === "FAIL"), JSON.stringify(rs));
});
