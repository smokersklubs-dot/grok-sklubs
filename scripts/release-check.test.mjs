// npm run release:check (scripts/release-check.mjs) against a fake site: the right build passes, every way a live
// install can be wrong fails with a readable line. The real thing is tried against a running server by hand (docs/RECETTE.md).
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkDownloadFiles, parseArgs, runChecks } from "./release-check.mjs";

const SHA = "40b4f2a239e7f65e24d207a7832d46fb75bdd7ce";
const HTML = `<!doctype html><html><head><script type="module" src="/assets/index-A.js"></script><link rel="stylesheet" href="/assets/index-B.css"></head><body><div id="root"></div></body></html>`;
const CSP = "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'";
const SECURE = { "content-security-policy": CSP, "x-content-type-options": "nosniff", "referrer-policy": "same-origin", "x-frame-options": "DENY" };

const DOWNLOADS = {
  android: { name: "sklubot-android-1.2.0.apk", url: "http://localhost:1/rel/sklubot-android-1.2.0.apk", size: 9, version: "1.2.0" },
  desktop: [
    { name: "Sklubot-1.2.0-win.exe", url: "/download/Sklubot-1.2.0-win.exe", os: "windows", kind: "exe", size: 9, version: "1.2.0" },
    { name: "Sklubot-1.2.0-mac.dmg", url: "http://localhost:1/rel/Sklubot-1.2.0-mac.dmg", os: "mac", kind: "dmg", size: 9, version: "1.2.0", sha256Url: "http://localhost:1/rel/SHA256SUMS.txt" },
  ],
};

function site(over = {}) {
  const routes = {
    "/api/health": [200, { ok: true, status: "ok", code: "ok", version: "0.1.0", commit: SHA, builtAt: "2026-11-30T07:24:00.000Z" }],
    "/": [200, HTML, { "content-type": "text/html; charset=UTF-8", ...SECURE }],
    "/assets/index-A.js": [200, "console.log(1)"], "/assets/index-B.css": [200, "body{}"],
    "/manifest.webmanifest": [200, "{}"], "/icon.svg": [200, "<svg/>"],
    "/api/downloads": [200, DOWNLOADS],
    "/download/Sklubot-1.2.0-win.exe": [206, "M"], "/rel/Sklubot-1.2.0-mac.dmg": [206, "x"], "/rel/sklubot-android-1.2.0.apk": [200, "P"], "/rel/SHA256SUMS.txt": [200, "abc  Sklubot-1.2.0-mac.dmg"], "/telecharger": [200, HTML], "/confidentialite": [200, "<html>"],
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
  assert.deepEqual(Object.keys(states(rs)), ["health", "version", "web app", "static files", "public routes", "download files", "visitor /api/me", "private routes", "security headers"]);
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

test("download files: each link answers and is named for its system; a wrong or dead file fails, none at all warns", async () => {
  const ok = await checkDownloadFiles("http://localhost:1", DOWNLOADS, site());
  assert.equal(ok.state, "PASS", ok.detail);
  assert.match(ok.detail, /3 files answer/);
  const swap = { ...DOWNLOADS, desktop: [{ ...DOWNLOADS.desktop[0], os: "mac" }] };
  assert.match((await checkDownloadFiles("http://localhost:1", swap, site())).detail, /not a mac file name/);
  const kind = { ...DOWNLOADS, desktop: [{ ...DOWNLOADS.desktop[0], kind: "zip" }] };
  assert.match((await checkDownloadFiles("http://localhost:1", kind, site())).detail, /kind zip does not match/);
  const other = { android: null, desktop: [{ ...DOWNLOADS.desktop[0], url: "/download/Sklubot-1.1.0-win.exe" }] };
  assert.match((await checkDownloadFiles("http://localhost:1", other, site())).detail, /names another file/);
  const dead = await checkDownloadFiles("http://localhost:1", DOWNLOADS, site({ "/rel/Sklubot-1.2.0-mac.dmg": [404, "gone"] }));
  assert.equal(dead.state, "FAIL");
  assert.match(dead.detail, /Sklubot-1\.2\.0-mac\.dmg → HTTP 404/);
  assert.match((await checkDownloadFiles("http://localhost:1", DOWNLOADS, site({ "/rel/SHA256SUMS.txt": [404, "no"] }))).detail, /SHA256SUMS\.txt → HTTP 404/);
  assert.equal((await checkDownloadFiles("http://localhost:1", { android: null, desktop: [] }, site())).state, "WARN");
  const rs = await runChecks("http://localhost:1", { expected: SHA, fetchImpl: site({ "/download/Sklubot-1.2.0-win.exe": [404, "no"] }) });
  assert.equal(states(rs)["download files"], "FAIL");
});

test("commercial gate requires bare origin and explicit strict mode", () => {
  assert.deepEqual(parseArgs(["https://bots.example.fr/", "--strict"]), { url: "https://bots.example.fr", ref: "origin/main", strict: true });
  for (const address of ["https://user:pass@bots.example.fr", "https://bots.example.fr/path", "https://bots.example.fr/?token=secret", "https://bots.example.fr/#part"]) {
    assert.throws(() => parseArgs([address]), /bare server origin/);
  }
});

test("incomplete or malformed build identity never passes", async () => {
  for (const commit of ["", SHA.slice(0, 7), null, 123, "g".repeat(40)]) {
    const rs = await runChecks("http://x", { expected: SHA, fetchImpl: site({ "/api/health": [200, { ok: true, status: "ok", commit }] }) });
    assert.equal(states(rs).version, "FAIL");
  }
  const shortExpected = await runChecks("http://x", { expected: SHA.slice(0, 7), fetchImpl: site() });
  assert.equal(states(shortExpected).version, "FAIL");
});

test("commercial gate fails closed on degraded health, HTTP, no downloads or disabled HSTS", async () => {
  const secure = { "content-type": "text/html", ...SECURE, "strict-transport-security": "max-age=31536000; includeSubDomains" };
  const page = [200, HTML, secure];
  const check = (over = {}, base = "https://bots.example.test") => runChecks(base, { expected: SHA, strict: true, fetchImpl: site({ "/": page, ...over }) }).then(states);
  assert.ok(Object.values(await check()).every(s => s === "PASS"));
  assert.equal((await check({}, "http://x")).HTTPS, "FAIL");
  assert.equal((await check({ "/api/health": [200, { ok: true, status: "degraded", commit: SHA }] })).health, "FAIL");
  assert.equal((await check({ "/api/downloads": [200, { desktop: [], android: null }] }))["download files"], "FAIL");
  for (const header of ["max-age=0", "x-max-age=31536000", "max-age=1; max-age=0", "max-age=12oops", ""]) {
    const rs = await check({ "/": [200, HTML, { ...secure, "strict-transport-security": header }] });
    assert.equal(rs.HSTS, "FAIL", header);
  }
});
