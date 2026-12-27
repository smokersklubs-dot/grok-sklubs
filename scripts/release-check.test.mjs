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

test("--companions checks every official mood in batches, then decodes four public samples", async () => {
  const { COMPANION_IDS } = await import("../server/src/companions.ts");
  assert.deepEqual(parseArgs(["--companions", "https://bots.example.fr/", "--ref", "HEAD"]), {
    url: "https://bots.example.fr", ref: "HEAD", companions: true,
  });
  const calls = [];
  const result = await companionCheck(({ url, init }) => { calls.push({ url, init }); });
  assert.equal(result.state, "PASS", result.detail);
  assert.match(result.detail, /4 samples out of 5,700 expected files/);
  assert.equal(calls.length, 14);
  for (const { url, init } of calls) {
    assert.equal(url.origin, "http://localhost:1");
    assert.equal(init.redirect, "manual");
    assert.ok(init.signal instanceof AbortSignal);
  }
  const batches = calls.slice(0, 10).map(({ url }) => url.searchParams.get("ids").split(","));
  assert.ok(batches.every(ids => ids.length <= 18));
  assert.deepEqual(batches.flat(), [...COMPANION_IDS]);
  assert.deepEqual(calls.slice(-4).map(({ url }) => url.pathname), [
    "/companions/anim/96/coeur-menthe-talk_happy.webp", "/companions/anim/256/coeur-menthe-talk_happy.webp",
    "/companions/anim/96/boule-menthe-talk.webp", "/companions/anim/256/boule-menthe-talk.webp",
  ]);
});

test("full verification does not start a large transfer on an unexpected version", async () => {
  const fallback = site();
  let touched = false;
  const rows = await runChecks("http://localhost:1", {
    expected: "a".repeat(40), companions: "full",
    fetchImpl: (url) => {
      if (new URL(url).pathname.startsWith("/companions/")) touched = true;
      return fallback(url);
    },
  });
  assert.equal(touched, false);
  assert.equal(states(rows).companions, "FAIL");
});

test("full verification also reads versioned files outside the four samples and refuses missing artwork", async () => {
  const { COMPANION_LOOP_VERSION } = await import("../server/src/clientshared/companionAnimation.ts");
  assert.equal(parseArgs(["https://example.org", "--companions=full"]).companions, "full");
  const result = await companionCheck(({ url, bytes }) => {
    if (bytes && url.pathname.includes("/256/anneau-bleu-ciel-dizzy.webp") &&
        url.searchParams.get("v") === COMPANION_LOOP_VERSION) return new Response(null, {status:404});
  }, "full");
  assert.equal(result.state, "FAIL");
  assert.match(result.detail, /anneau-bleu-ciel-dizzy.*404/);
});

async function companionCheck(override, companions = true) {
  const { ANIMATED_COMPANIONS } = await import("../server/src/clientshared/companionAnimation.ts");
  const { readFileSync } = await import("node:fs");
  const fallback = site();
  const fetchImpl = async (address, init) => {
    const url = new URL(address);
    if (!url.pathname.startsWith("/companions/")) return fallback(address);
    if (url.pathname === "/companions/animations.json") {
      const index = Object.fromEntries(url.searchParams.get("ids").split(",").map(id => [id, [...ANIMATED_COMPANIONS[id]]]));
      return override({ url, init, index }) ?? Response.json(index);
    }
    const px = url.pathname.split("/")[3];
    // Real bundled bytes exercise the decoder even on a runner without the optional volume.
    const bytes = readFileSync(new URL(`../web/public/companions/anim/${px}/coeur-menthe-talk_happy.webp`, import.meta.url));
    return override({ url, init, bytes }) ?? new Response(bytes, { headers: { "content-type": "image/webp" } });
  };
  const rows = await runChecks("http://localhost:1", { expected: SHA, companions, fetchImpl });
  return rows.find(row => row.name === "companions");
}

test("missing, duplicate, extra or substituted companion moods fail, including the bonus set", async () => {
  for (const [id, change] of [
    ["boule-menthe", (i, id) => { delete i[id]; }],
    ["boule-menthe", (i, id) => { i[id] = []; }],
    ["boule-menthe", (i, id) => { i[id][1] = i[id][0]; }],
    ["boule-menthe", (i, id) => { i[id][1] = "unknown"; }],
    ["boule-menthe", (i, id) => { i[id].push("extra"); }],
    ["coeur-menthe", (i, id) => { i[id] = i[id].filter(m => m !== "talk_happy"); }],
  ]) {
    const result = await companionCheck(({ index }) => {
      if (index && id in index) change(index, id);
    });
    assert.equal(result.state, "FAIL", result.detail);
  }
});

test("index failure or an unavailable, invalid or incorrectly sized WebP fails even without --strict", async () => {
  let wrongSize;
  for (const failure of [
    ({ index }) => index && Response.redirect("https://other.invalid/"),
    ({ index }) => index && new Response(" ".repeat(65537), { headers: { "content-type": "application/json" } }),
    ({ index }) => index && new Response("<html>", { headers: { "content-type": "application/json" } }),
    ({ bytes }) => bytes && new Response("missing", { status: 404 }),
    ({ bytes }) => bytes && new Response(bytes, { headers: { "content-type": "text/html" } }),
    ({ bytes }) => bytes && new Response(bytes.subarray(0, 24), { headers: { "content-type": "image/webp" } }),
    ({ bytes, url }) => bytes && url.pathname.includes("/256/") && new Response(wrongSize, { headers: { "content-type": "image/webp" } }),
  ]) {
    const result = await companionCheck(arg => {
      if (arg.url.pathname.includes("/96/")) wrongSize = arg.bytes;
      return failure(arg) || undefined;
    });
    assert.equal(result.state, "FAIL", result.detail);
  }
});
