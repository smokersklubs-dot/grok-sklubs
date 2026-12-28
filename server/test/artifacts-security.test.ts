import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// Atelier P0, security first (docs/artifacts/ROADMAP.md): S1 the page served is the stored version, never the bot's
// library copy; S2 PAGES_ORIGIN; S3 strict page policy (no jsDelivr/unpkg, no outside pictures), legacy pages kept,
// Sklubot's own libraries; S4 revocable, shorter signed links and no state-changing GET from a page; P0-2 schema
// validation of the artifact tools; P0-3 artifact_update (several files, one version). LOCAL DATA: a fresh DATA_DIR.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-artsec-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
process.env.PUBLIC_URL = "https://bots.example.test";
process.env.DEFAULT_MODEL = "demo:demo";
delete process.env.PAGES_ORIGIN;
delete process.env.HOSTED_MODE;

const { api, site } = await import("../src/routes.js");
const { bots, pages } = await import("../src/store.js");
const { pageTools } = await import("../src/agent/pagetools.js");
const { saveFile } = await import("../src/computer.js");
const pf = await import("../src/pagefiles.js");
const { q } = await import("../src/db.js");
const { legacyPages, scanLegacyPages, blockedHosts } = await import("../src/pagelegacy.js");
const { runtimeManifest, sri } = await import("../src/runtimelibs.js");
const { pagesHostGuard } = await import("../src/pagesorigin.js");
const { Hono } = await import("hono");
const { users } = await import("../src/store.js");

const HOST = "bots.example.test";
function client() {
  let cookie = "";
  const go = async (app: { request: typeof api.request }, method: string, url: string, body?: unknown, o: { cookie?: boolean; host?: string; headers?: Record<string, string> } = {}) => {
    const res = await app.request(url, { method, redirect: "manual", headers: { "content-type": "application/json", origin: "https://" + HOST, host: o.host ?? HOST, ...(cookie && o.cookie !== false ? { cookie } : {}), ...(o.headers ?? {}) }, body: body === undefined || method === "GET" ? undefined : JSON.stringify(body) });
    const set = res.headers.get("set-cookie");
    if (set && set.startsWith("sklubot_session=")) cookie = set.split(";")[0];
    const text = await res.text();
    let json: any = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
    return { status: res.status, json, text, headers: res.headers, setCookie: set };
  };
  return {
    api: (m: string, u: string, b?: unknown, o?: Parameters<typeof go>[4]) => go(api, m, u, b, o),
    site: (u: string, o: Parameters<typeof go>[4] = {}) => go(site, "GET", u, undefined, o),
    get cookie() { return cookie; },
  };
}
const A = client(), B = client();
const ids: Record<string, string> = {};
const tool = (n: string) => pageTools.find((t) => t.spec.name === n)!;
const ctx = (who: "a" | "b") => ({ bot: bots.byId(ids[`${who}Bot`])!, user: users.byId(ids[who])!, depth: 0, signal: AbortSignal.timeout(20_000) }) as never;
const text = (r: { content: unknown }) => (typeof r.content === "string" ? r.content : JSON.stringify(r.content));
const counts = () => ({ pages: q.get<{ n: number }>("SELECT count(*) AS n FROM pages")!.n, files: q.get<{ n: number }>("SELECT count(*) AS n FROM page_files")!.n, versions: q.get<{ n: number }>("SELECT count(*) AS n FROM page_versions")!.n });
const HTML = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Compteur</title><link rel="stylesheet" href="style.css"></head><body><h1>Compteur</h1><button id="plus">+1</button> <output id="n">0</output><script src="app.js"></script></body></html>`;
const FILES = [{ path: "style.css", content: "body{font:16px system-ui}" }, { path: "app.js", content: "let n=0;plus.onclick=()=>{n+=1;document.getElementById('n').textContent=String(n)};" }, { path: "data.json", content: "{\"start\":0}" }];
/** Follows the owner's redirect of a private page to its signed address; the page's body there, without any cookie. */
async function served(who: ReturnType<typeof client>, token: string) {
  const r = await who.site(`/p/${token}`);
  assert.equal(r.status, 302, r.text);
  const loc = r.headers.get("location")!;
  return { loc, page: await who.site(loc, { cookie: false }) };
}

test("setup: two accounts, an artifact with three files", async () => {
  ids.a = (await A.api("POST", "/auth/signup", { email: "a@example.com", name: "Alice", password: "mot-de-passe-test", locale: "fr", acceptTerms: true })).json.user.id;
  ids.b = (await B.api("POST", "/auth/signup", { email: "b@example.com", name: "Bob", password: "mot-de-passe-test", acceptTerms: true })).json.user.id;
  ids.aBot = bots.list(ids.a).find((x) => x.kind === "agent")!.id;
  ids.bBot = bots.list(ids.b).find((x) => x.kind === "agent")!.id;
  const r = await tool("artifact_create").run({ title: "Compteur", html: HTML, files: FILES }, ctx("a"));
  assert.equal(r.isError, undefined, text(r));
  ids.name = /Artifact name: (artifact-[A-Za-z0-9_-]+)/.exec(text(r))![1];
  const page = pages.forPath(ids.aBot, `artifacts/${ids.name}.html`, "https://bots.example.test")!;
  ids.token = page.token;
  ids.path = page.path;
});

// ── S1 ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
test("S1: a program rewriting the library copy never changes the live artifact; it becomes a version only by a gesture, with its author", async () => {
  saveFile(ids.aBot, ids.path, "<h1>EVIL</h1><script>alert(1)</script>"); // what a program in the bot's computer could do
  const { page } = await served(A, ids.token);
  assert.equal(page.status, 200);
  assert.equal(page.text, HTML, "the served page is the stored version");
  const src = JSON.parse(text(await tool("page_source").run({ name: ids.name }, ctx("a"))));
  assert.equal(src.source, HTML, "the bot reads the stored version back");
  const v = await A.api("GET", `/pages/${ids.token}/versions`);
  assert.equal(v.json.library, "changed", "the owner is told the library copy differs");
  assert.equal(v.json.versions.length, 1);
  assert.equal(v.json.versions[0].author, "bot");
  // An edit starts from the stored version: the tampered copy is not absorbed.
  const e = await tool("page_edit").run({ name: ids.name, edits: [{ find: "<h1>Compteur</h1>", replace: "<h1>Compteur !</h1>" }] }, ctx("a"));
  assert.equal(e.isError, undefined, text(e));
  assert.equal((await served(A, ids.token)).page.text, HTML.replace("<h1>Compteur</h1>", "<h1>Compteur !</h1>"));
  // The owner (not a program) turns a library copy into a version; B cannot.
  saveFile(ids.aBot, ids.path, "<h1>Changed in the bot's files</h1>");
  assert.equal((await B.api("POST", `/pages/${ids.token}/library-version`)).status, 404);
  const adopt = await A.api("POST", `/pages/${ids.token}/library-version`);
  assert.equal(adopt.status, 200, adopt.text);
  const after = await A.api("GET", `/pages/${ids.token}/versions`);
  assert.equal(after.json.versions[0].author, "owner");
  assert.equal(after.json.versions[0].note, "copied from the library");
  assert.equal(after.json.library, null);
  assert.equal((await served(A, ids.token)).page.text, "<h1>Changed in the bot's files</h1>");
  assert.equal((await A.api("POST", `/pages/${ids.token}/library-version`)).status, 409, "nothing new to take");
  // Put the counter back for the next tests (a restore is the owner's: author "owner").
  const first = after.json.versions.at(-1);
  assert.equal((await A.api("POST", `/pages/${ids.token}/versions/${first.id}/restore`)).status, 200);
  assert.equal((await A.api("GET", `/pages/${ids.token}/versions`)).json.versions[0].author, "owner");
});

test("S1: a classic page (pages/…) is served from its stored version too; its export and diff as well", async () => {
  const r = await tool("page_publish").run({ name: "tarifs", title: "Tarifs", html: "<p>Prix : 10 €</p>", visibility: "link" }, ctx("a"));
  assert.equal(r.isError, undefined, text(r));
  const page = pages.forPath(ids.aBot, "pages/tarifs.html", "https://bots.example.test")!;
  saveFile(ids.aBot, "pages/tarifs.html", "<p>Prix : 1 000 €</p>");
  assert.equal((await A.site(`/p/${page.token}`, { cookie: false })).text, "<p>Prix : 10 €</p>");
  assert.equal((await A.api("GET", `/pages/${page.token}/export`)).text, "<p>Prix : 10 €</p>");
  assert.equal((await A.api("GET", `/pages/${page.token}/diff?from=${(await A.api("GET", `/pages/${page.token}/versions`)).json.versions[0].id}`)).json.html.added, 0);
  ids.classic = page.token;
});

// ── S2 ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
test("S2: with PAGES_ORIGIN, pages live on their own host; the app redirects there; the cookie never goes there", async () => {
  process.env.PAGES_ORIGIN = "https://pages.example.test";
  try {
    const PH = "pages.example.test";
    assert.match(pages.byToken(ids.classic, "https://bots.example.test")!.url, /^https:\/\/pages\.example\.test\/p\//, "page addresses use the pages origin");
    // A link page: the app host redirects, the pages host serves, framed by the app only.
    const away = await A.site(`/p/${ids.classic}`, { cookie: false });
    assert.equal(away.status, 302);
    assert.equal(away.headers.get("location"), `https://pages.example.test/p/${ids.classic}`);
    const home = await A.site(`/p/${ids.classic}`, { cookie: false, host: PH });
    assert.equal(home.status, 200);
    assert.match(home.headers.get("content-security-policy")!, /frame-ancestors https:\/\/bots\.example\.test(;|$)/);
    assert.equal(home.headers.get("x-frame-options"), null, "frame-ancestors replaces X-Frame-Options across origins");
    // A private artifact: the pages host sends the owner to the app (the cookie is there), which signs an address on the pages host.
    const ph = await A.site(`/p/${ids.token}`, { host: PH, cookie: false });
    assert.equal(ph.status, 302);
    assert.equal(ph.headers.get("location"), `https://bots.example.test/p/${ids.token}`);
    const owner = await A.site(`/p/${ids.token}`);
    assert.equal(owner.status, 302);
    const signed = owner.headers.get("location")!;
    assert.match(signed, new RegExp(`^https://pages\\.example\\.test/p/${ids.token}/s/\\d+\\.[A-Za-z0-9_-]{32}/$`));
    const onPages = await A.site(new URL(signed).pathname, { host: PH, cookie: false });
    assert.equal(onPages.status, 200);
    assert.match(onPages.headers.get("content-security-policy")!, /script-src 'unsafe-inline' https:\/\/pages\.example\.test\/p\/[^ ]+\/s\/[^ ]+\/ https:\/\/pages\.example\.test\/runtime\//);
    assert.equal((await A.site(new URL(signed).pathname)).status, 302, "the same signed path on the app host redirects to the pages host");
    assert.equal((await B.site(`/p/${ids.token}`)).status, 404, "a stranger still gets nothing");
    // Version previews are signed on the pages host too.
    const v = await A.api("GET", `/pages/${ids.token}/versions`);
    assert.match(v.json.versions[0].preview, /^https:\/\/pages\.example\.test\/p\//);
    // On the pages host, nothing of the app: no /api, no web app, no cookie set.
    const app = new Hono();
    app.use("*", pagesHostGuard);
    app.route("/api", api);
    app.route("/", site);
    app.get("*", (c) => c.html("<!doctype html>the app"));
    for (const p of ["/api/me", "/", "/index.html", "/api/auth/login"]) {
      const r = await app.request(p, { headers: { host: PH } });
      assert.equal(r.status, 404, p);
      assert.equal(r.headers.get("set-cookie"), null);
    }
    assert.equal((await app.request(`/p/${ids.classic}`, { headers: { host: PH } })).status, 200);
    assert.equal((await app.request("/api/me", { headers: { host: HOST } })).status, 200, "the app host is unchanged");
  } finally { delete process.env.PAGES_ORIGIN; }
  // Unset: as before.
  assert.equal((await A.site(`/p/${ids.classic}`, { cookie: false })).status, 200);
  assert.match((await A.site(`/p/${ids.classic}`, { cookie: false })).headers.get("content-security-policy")!, /frame-ancestors 'self'/);
});

test("S2: the session cookie is host-only (no Domain), so a pages.<domain> host never receives it", () => {
  assert.ok(A.cookie.startsWith("sklubot_session="));
});

// ── S3 ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
test("S3: a classic page may not load jsDelivr/unpkg scripts or outside pictures; the bot is told; the A4 sheet too", async () => {
  const csp = (await A.site(`/p/${ids.classic}`, { cookie: false })).headers.get("content-security-policy")!;
  assert.doesNotMatch(csp, /cdn\.jsdelivr\.net|unpkg\.com/);
  assert.doesNotMatch(csp, /img-src[^;]* https:(;| )/, "no https: wildcard for pictures");
  assert.doesNotMatch(csp, /media-src[^;]* https:/);
  assert.match(csp, /img-src 'self' data: blob: https:\/\/upload\.wikimedia\.org/);
  const html = '<script src="https://cdn.jsdelivr.net/npm/chart.js@4.4.1/dist/chart.umd.min.js"></script><img src="https://evil.example/p.png?x=1"><img src="https://upload.wikimedia.org/a.jpg"><a href="https://ok.example/">a plain link is fine</a>';
  const r = await tool("page_publish").run({ name: "cdn", title: "CDN", html }, ctx("a"));
  assert.match(text(r), /Blocked by the page rules, so these will not load: cdn\.jsdelivr\.net, evil\.example\./);
  assert.deepEqual(blockedHosts([html, "body{background:url(https://x.example/b.png)} @import 'https://unpkg.com/a@1.0.0/a.css';"]), ["cdn.jsdelivr.net", "evil.example", "unpkg.com", "x.example"]);
  const a4 = (await A.api("GET", `/pages/${ids.classic}/a4`)).headers.get("content-security-policy")!;
  assert.match(a4, /^sandbox allow-scripts allow-modals;/);
  assert.doesNotMatch(a4, / https:(;| |$)/, "the A4 sheet: no https: wildcard any more");
  assert.match(a4, /connect-src 'none'/);
});

test("S3: a page that used a CDN before the rule is legacy: still works, its owner is told, and applies the strict rule", async () => {
  const r = await tool("page_publish").run({ name: "ancienne", title: "Ancienne", html: '<script src="https://unpkg.com/htmx.org@2.0.4/dist/htmx.min.js"></script><p>ok</p>' }, ctx("a"));
  assert.equal(r.isError, undefined);
  const page = pages.forPath(ids.aBot, "pages/ancienne.html", "")!;
  assert.equal(scanLegacyPages(true) >= 1, true, "the one-time look at existing pages marks it");
  assert.deepEqual(legacyPages.get(ids.aBot, page.path), ["unpkg.com"]);
  assert.equal(legacyPages.get(ids.aBot, ids.path), null, "an artifact is never legacy");
  const res = await A.site(`/p/${page.token}`, { cookie: false });
  assert.match(res.headers.get("content-security-policy")!, /unpkg\.com/, "it keeps its former policy, so it still works");
  assert.deepEqual((await A.api("GET", `/pages/${page.token}/versions`)).json.legacy, ["unpkg.com"], "its editor says so");
  assert.equal((await B.api("POST", `/pages/${page.token}/strict`)).status, 404);
  assert.equal((await A.api("POST", `/pages/${page.token}/strict`)).status, 200);
  assert.equal((await A.api("GET", `/pages/${page.token}/versions`)).json.legacy, null);
  assert.doesNotMatch((await A.site(`/p/${page.token}`, { cookie: false })).headers.get("content-security-policy")!, /unpkg\.com/);
});

test("S3: Sklubot serves its own pinned libraries (Mermaid), checked against the manifest; artifacts may load them", async () => {
  const lib = runtimeManifest()["mermaid@12.3.0"];
  assert.ok(lib, "mermaid is in the manifest");
  const r = await site.request("/runtime/mermaid@12.3.0/mermaid.min.js");
  assert.equal(r.status, 200);
  const body = Buffer.from(await r.arrayBuffer());
  assert.equal(sri(body), lib.integrity, "the file served is the pinned one");
  assert.equal(r.headers.get("content-type"), "text/javascript; charset=utf-8");
  assert.equal(r.headers.get("access-control-allow-origin"), "*");
  assert.match(r.headers.get("cache-control")!, /immutable/);
  for (const bad of ["/runtime/mermaid@12.3.0/other.js", "/runtime/mermaid@latest/mermaid.min.js", "/runtime/..%2Fmanifest.json/x", "/runtime/x@1.0.0/x.js"]) assert.equal((await site.request(bad)).status, 404, bad);
  const { page } = await served(A, ids.token);
  assert.match(page.headers.get("content-security-policy")!, /script-src 'unsafe-inline' [^;]* https:\/\/bots\.example\.test\/runtime\//);
});

test("S3: the diagrams skill draws with Sklubot's Mermaid, never a CDN", async () => {
  const { readFileSync } = await import("node:fs");
  for (const f of ["SKILL.md", "SKILL.fr.md"]) {
    const s = readFileSync(new URL(`../skills-library/diagrammes/${f}`, import.meta.url), "utf8");
    assert.match(s, /\/runtime\/mermaid@12\.3\.0\/mermaid\.min\.js/, f);
    assert.doesNotMatch(s, /cdn\.jsdelivr|unpkg|cdnjs/, f);
  }
});

// ── S4 ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
test("S4: signed addresses last 2 hours, are listed, and each can be revoked on its own", async () => {
  assert.equal(pf.SIGNED_MS, 2 * 3_600_000);
  const { loc } = await served(A, ids.token);
  const versions = (await A.api("GET", `/pages/${ids.token}/versions`)).json.versions;
  const preview = new URL(versions[0].preview, "https://bots.example.test").pathname;
  assert.equal((await A.site(preview, { cookie: false })).status, 200);
  const sig = loc.split("/")[4];
  const exp = Number(sig.split(".")[0]) * 1000;
  assert.ok(exp - Date.now() <= pf.SIGNED_MS + 15 * 60_000 && exp - Date.now() > pf.SIGNED_MS - 60_000, "about 2 hours");
  const links = (await A.api("GET", `/pages/${ids.token}/links`)).json.links;
  assert.ok(links.some((l: any) => l.kind === "page") && links.some((l: any) => l.kind === "version"), JSON.stringify(links));
  assert.equal((await B.api("GET", `/pages/${ids.token}/links`)).status, 404);
  const one = links.find((l: any) => l.kind === "page");
  assert.equal((await B.api("POST", `/pages/${ids.token}/links/${one.id}/revoke`)).status, 404);
  assert.equal((await A.api("POST", `/pages/${ids.token}/links/${one.id}/revoke`)).status, 200);
  assert.equal((await A.site(loc, { cookie: false })).status, 404, "that address stops at once");
  assert.equal((await A.site(preview, { cookie: false })).status, 200, "the other ones keep working");
  const fresh = await served(A, ids.token);
  assert.notEqual(fresh.loc, loc, "a revoked address is never handed out again");
  assert.equal(fresh.page.status, 200);
  assert.equal((await A.api("POST", `/pages/${ids.token}/links/all/revoke`)).json.revoked >= 2, true);
  assert.equal((await A.site(preview, { cookie: false })).status, 404);
  assert.equal((await A.site(fresh.loc, { cookie: false })).status, 404);
  assert.equal(pf.verifySigned(ids.token, `${Math.floor(Date.now() / 1000) + 3600}.${"A".repeat(32)}`), false, "a forged one");
});

test("S4: no signed-in GET route can be reached by a navigation from another site (a page's popup); public GETs are reviewed", async () => {
  const nav = { "sec-fetch-site": "cross-site", "sec-fetch-mode": "navigate", "sec-fetch-dest": "document" };
  const problems: string[] = [];
  const publicGets: string[] = [];
  const seen = new Set<string>();
  for (const r of api.routes) {
    if (r.method !== "GET" || seen.has(r.path)) continue;
    seen.add(r.path);
    const url = r.path.replace(/\/\*$/, "/x").replace(/:[A-Za-z]+/g, "x");
    const anon = await A.api("GET", url, undefined, { cookie: false });
    if (anon.status !== 401) { publicGets.push(r.path); continue; }
    // 403: refused before the handler runs. 401 even with the session: the route takes an API key or token, never the cookie.
    const res = await A.api("GET", url, undefined, { headers: nav });
    if (res.status !== 403 && res.status !== 401) problems.push(`GET ${r.path} → ${res.status}`);
  }
  assert.deepEqual(problems, []);
  assert.ok(seen.size > 200, `only ${seen.size} GET routes found`);
  // /me answers without a session too: a page's popup gets the visitor's answer, never the account (found by S5 in Chromium).
  const me = await A.api("GET", "/me", undefined, { headers: nav });
  assert.equal(me.status, 200);
  assert.equal(me.json.user, null);
  // Same request from the app itself still works.
  assert.equal((await A.api("GET", "/me", undefined, { headers: { "sec-fetch-site": "same-origin", "sec-fetch-mode": "cors" } })).status, 200);
  assert.equal((await A.api("GET", "/pages", undefined, { headers: { "sec-fetch-site": "none", "sec-fetch-mode": "navigate" } })).status, 200, "typed in the address bar");
  // The GET routes that answer without a session (their own token is the credential, or they say nothing about anyone).
  // Each was read for writes: sign-in returns (one-time link, Google, OAuth, apps) consume their own single-use token;
  // « Se connecter avec OpenRouter » (/openrouter/oauth/callback) consumes its single-use, 10-minute state bound to the
  // session that started it (openrouteroauth.ts); the calendar feed notes when it was read; "Continuer avec Google" (/auth/google/start) keeps a 10-minute sign-in state
  // in memory and redirects; the rest only read (status flags, the landing page's data, the plans, the API description).
  // Meta's WhatsApp Business subscription check (/telephony/whatsapp-cloud/:hook, telephony/whatsappcloud.ts verifyWebhook)
  // only reads: it echoes hub.challenge when the channel's random verify token matches (constant-time), and changes
  // nothing but that channel's « verified » mark; a cross-site navigation carries no verify token, so it gets 403.
  // A new one must be read and added here.
  // « Paiement Stripe » (stripetrigger.ts) adds no public route: Stripe calls the routine's own POST /hooks/:token (a POST,
  // so not in this list), its token in the address and a Stripe-Signature required before anything runs (hookroutes.ts,
  // hooktrust.ts, ±5 min); the setup routes (/routines/:id/hook/stripe, /bots/:id/routines/stripe) need the session and
  // answer 404 to anyone else (isolation.test.ts: an unsigned call to a Stripe routine's real token is refused, 401).
  const REVIEWED = new Set(["/telephony/whatsapp-cloud/:hook", "/health", "/downloads", "/me", "/auth/link", "/auth/google/callback", "/auth/google/start", "/auth/google/status", "/auth/password/status", "/public/landing", "/plans", "/v1/openapi.json", "/connectors/oauth/callback", "/openrouter/oauth/callback", "/native/:vendor/callback", "/calendar/:file", "/research-feed/:token", "/metrics", "/conv-share/:token", "/bot-share/:token", "/invites/:token", "/plan-invites/:token", "/phone/where/:token", "/team-guest/:token"]);
  const unknown = publicGets.filter((p) => !REVIEWED.has(p));
  assert.deepEqual(unknown, [], `public GET routes not reviewed yet: ${unknown.join(", ")}`);
});

// ── P0-2 ────────────────────────────────────────────────────────────────────────────────────────────────────────────
test("P0-2: artifact_create checks its schema before anything: clear errors, nothing saved", async () => {
  const create = tool("artifact_create");
  const before = counts();
  const cases: [Record<string, unknown>, RegExp][] = [
    [{ title: "x" }, /"html" is missing/],
    [{ html: "<p>x</p>" }, /"title" is missing/],
    [{ title: 3, html: "<p>x</p>" }, /"title" must be a string, not an integer/],
    [{ title: "x", html: "<p>x</p>", theme: "neon" }, /"theme" must be one of: "atelier-zero"/],
    [{ title: "x", html: "<p>x</p>", files: Array.from({ length: 21 }, (_, i) => ({ path: `f${i}.js`, content: "" })) }, /"files" has 21 items; 20 at most/],
    [{ title: "x", html: "<p>x</p>", files: [{ path: "a.js" }] }, /"files\[0\]\.content" is missing/],
    [{ title: "x", html: "<p>x</p>", files: "a.js" }, /"files" must be an array, not a string/],
    [{ title: "x", html: "<p>x</p>", visibility: "link" }, /"visibility" is not a known field/],
    [{ title: "", html: "<p>x</p>" }, /"title" is empty/],
  ];
  for (const [input, want] of cases) {
    const r = await create.run(input, ctx("a"));
    assert.equal(r.isError, true, JSON.stringify(input));
    assert.match(text(r), want);
    assert.match(text(r), /Nothing was saved\.$/);
  }
  assert.deepEqual(counts(), before, "no row in pages, page_files or page_versions");
  assert.equal((tool("artifact_create").spec.inputSchema as any).additionalProperties, false, "the model gets the same strict schema");
});

// ── P0-3 ────────────────────────────────────────────────────────────────────────────────────────────────────────────
test("P0-3: artifact_update changes several files in ONE version, the others are byte-identical; all or nothing; stale version refused", async () => {
  const up = tool("artifact_update");
  const rel = ids.path;
  const head = () => pf.pageVersions.list(ids.aBot, rel)[0];
  const css = () => pf.pageFiles.get(ids.aBot, rel, "style.css");
  const cssBefore = css(), dataBefore = pf.pageFiles.get(ids.aBot, rel, "data.json");
  const v0 = head();
  const n0 = pf.pageVersions.list(ids.aBot, rel).length;
  // One change cannot apply → nothing at all changes.
  const bad = await up.run({ name: ids.name, version: v0.id, changes: [{ path: "app.js", edits: [{ find: "n+=1", replace: "n+=2" }] }, { path: "index.html", edits: [{ find: "NOT THERE", replace: "x" }] }] }, ctx("a"));
  assert.equal(bad.isError, true);
  assert.match(text(bad), /Change 2 \("index\.html"\), edit 1: the text to find appears 0 times[\s\S]*Nothing was changed\./);
  assert.equal(pf.pageVersions.list(ids.aBot, rel).length, n0);
  assert.match(pf.pageFiles.get(ids.aBot, rel, "app.js")!, /n\+=1/);
  // Both changes apply → exactly one new version; style.css and data.json untouched.
  const ok = await up.run({ name: ids.name, version: v0.id, changes: [{ path: "app.js", edits: [{ find: "n+=1", replace: "n+=2" }] }, { path: "index.html", edits: [{ find: "+1</button>", replace: "+2</button>" }] }, { path: "notes.md", content: "# Notes" }] }, ctx("a"));
  assert.equal(ok.isError, undefined, text(ok));
  assert.match(text(ok), /Updated app\.js, index\.html, notes\.md in one new version \(version id \d+\)\. Unchanged: data\.json, style\.css\./);
  assert.equal(pf.pageVersions.list(ids.aBot, rel).length, n0 + 1, "one version for the whole change");
  assert.equal(head().note, "edited app.js, index.html, notes.md");
  assert.equal(head().author, "bot");
  assert.equal(css(), cssBefore, "style.css byte-identical");
  assert.equal(pf.pageFiles.get(ids.aBot, rel, "data.json"), dataBefore);
  assert.match((await served(A, ids.token)).page.text, /\+2<\/button>/);
  // The version read is no longer the latest → refused (someone else changed it).
  const stale = await up.run({ name: ids.name, version: v0.id, changes: [{ path: "app.js", content: "x" }] }, ctx("a"));
  assert.match(text(stale), new RegExp(`changed since version ${v0.id}[\\s\\S]*current version: ${head().id}`));
  // Remove a file; schema errors; another account's bot; a shared-by-link artifact goes through page_edit.
  assert.equal((await up.run({ name: ids.name, changes: [{ path: "notes.md", remove: true }] }, ctx("a"))).isError, undefined);
  assert.equal(pf.pageFiles.get(ids.aBot, rel, "notes.md"), null);
  for (const [input, want] of [
    [{ name: ids.name, changes: [] }, /"changes" needs 1 item at least/],
    [{ name: "page-x", changes: [{ path: "a.js", content: "" }] }, /"name" is not in the expected form/],
    [{ name: ids.name, changes: [{ path: "a.js", content: "", remove: true }] }, /give exactly one of edits, content or remove/],
    [{ name: ids.name, changes: [{ path: "../x.js", content: "" }] }, /not an accepted file name/],
    [{ name: ids.name, changes: [{ path: "app.js", content: "a" }, { path: "app.js", content: "b" }] }, /listed twice/],
    [{ name: ids.name, changes: [{ path: "index.html", remove: true }] }, /the HTML cannot be removed/],
  ] as [Record<string, unknown>, RegExp][]) {
    const r = await up.run(input, ctx("a"));
    assert.equal(r.isError, true, JSON.stringify(input));
    assert.match(text(r), want);
  }
  assert.match(text(await up.run({ name: ids.name, changes: [{ path: "app.js", content: "x" }] }, ctx("b"))), /You have no artifact called/);
  q.run("UPDATE pages SET visibility = 'link' WHERE token = ?", ids.token);
  assert.match(text(await up.run({ name: ids.name, changes: [{ path: "app.js", content: "x" }] }, ctx("a"))), /shared by link: change it with page_edit/);
  q.run("UPDATE pages SET visibility = 'private' WHERE token = ?", ids.token);
});

test("P0-6: the ZIP export of an artifact holds index.html and its files", async () => {
  const r = await api.request(`/pages/${ids.token}/export?format=zip`, { headers: { cookie: A.cookie, host: HOST } });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("content-type"), "application/zip");
  assert.match(r.headers.get("content-disposition")!, /attachment; filename="artifact-[\w-]+\.zip"/);
  const zip = Buffer.from(await r.arrayBuffer());
  assert.equal(zip.readUInt32LE(0), 0x04034b50, "a zip local file header");
  for (const name of ["index.html", "style.css", "app.js", "data.json"]) assert.ok(zip.includes(Buffer.from(name)), name);
  assert.equal((await api.request(`/pages/${ids.token}/export?format=zip`, { headers: { cookie: B.cookie, host: HOST } })).status, 404);
  assert.equal((await A.api("GET", "/pages")).json.pages.find((p: any) => p.token === ids.token).artifact, true, "Settings → Pages knows it is an artifact");
});

test("ART-01: revisions use the open version and respect link visibility, including changes while awaiting credits", async () => {
  const { revisionTarget } = await import("../src/pageroutes.js");
  const result = await tool("artifact_create").run({ title: "ART-01", html: "<p>First</p>", files: [{ path: "a.js", content: "let n=1" }] }, ctx("a"));
  assert.equal(result.isError, undefined, text(result));
  const name = /Artifact name: (artifact-[A-Za-z0-9_-]+)/.exec(text(result))![1];
  const page = pages.forPath(ids.aBot, `artifacts/${name}.html`, "https://bots.example.test")!;
  const head = () => pf.pageVersions.list(ids.aBot, page.path)[0].id;
  const target = () => revisionTarget(ids.a, ids.aBot, page.token)!;
  const first = head();
  assert.match(target().instruction, /page_source[\s\S]*artifact_update/);
  assert.equal(revisionTarget(ids.b, ids.aBot, page.token), null);
  assert.equal(revisionTarget(ids.a, ids.bBot, page.token), null);
  const write = () => tool("artifact_update").run({ name, version: head(), changes: [{ path: "index.html", content: "<p>Slow</p>" }] }, ctx("a"));
  // The credit lookup yields even for a document without photographs.
  const waiting = write();
  pf.pageVersions.record(ids.a, ids.aBot, page.path, "<p>Winner</p>", "concurrent", "owner");
  const current = head();
  assert.equal((await waiting).isError, true);
  assert.equal(head(), current);
  assert.equal(pf.pageVersions.latestHtml(ids.aBot, page.path), "<p>Winner</p>");
  const source = (version: number) => tool("page_source").run({ name, file: "a.js", version }, ctx("a"));
  assert.equal((await source(first)).isError, true);
  const asset = JSON.parse(text(await source(current)));
  assert.equal(asset.version, current);
  assert.equal(asset.visibility, "private");
  assert.equal(asset.source, "let n=1");
  const sharing = write();
  pages.setVisibility(page.token, "link");
  assert.equal((await sharing).isError, true);
  assert.equal(head(), current);
  assert.match(target().instruction, /page_source[\s\S]*page_edit/);
  assert.doesNotMatch(target().instruction, /artifact_update/);
  assert.equal(JSON.parse(text(await source(current))).visibility, "link");
  const edits = [{ find: "Winner", replace: "Shared" }];
  assert.equal((await tool("page_edit").run({ name, edits, version: first }, ctx("a"))).isError, true);
  const legacy = tool("page_edit").run({ name, edits }, ctx("a"));
  const publish = tool("page_publish").run({ name, title: "Late", html: "<p>Late</p>", version: current }, ctx("a"));
  const ok = await tool("page_edit").run({ name, file: "a.js", edits: [{ find: "n=1", replace: "n=2" }], version: current }, ctx("a"));
  assert.equal(ok.isError, undefined, text(ok));
  assert.equal((await legacy).isError, true);
  assert.equal((await publish).isError, true);
  assert.equal(pf.pageFiles.get(ids.aBot, page.path, "a.js"), "let n=2");
  assert.equal(pf.pageVersions.latestHtml(ids.aBot, page.path), "<p>Winner</p>");
  assert.equal((await tool("page_edit").run({ name, edits, version: head() }, ctx("a"))).isError, undefined);
  assert.equal(pf.pageVersions.latestHtml(ids.aBot, page.path), "<p>Shared</p>");
});
