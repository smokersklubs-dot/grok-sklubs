import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// The public pages of a hosted service (pagemoderation.ts, pagepublic.ts): a visitor sees whose page it is and can report
// it, the operator reads the reports and can take a page down, and it stays down.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-pagemod-"));
Object.assign(process.env, {
  SESSION_SECRET: "test-secret-test-secret-test-secret", NO_SCHEDULER: "1", COMPUTER: "browser",
  HOSTED_MODE: "1", OPEN_SIGNUP: "1", EMAIL_VERIFICATION: "0", PUBLIC_URL: "https://bots.example.test", TRUST_PROXY: "1", DEFAULT_MODEL: "demo:demo",
});
for (const k of ["PAGES_ORIGIN", "ALLOWED_EMAILS", "SETUP_CODE", "SKLUBOT_SETUP_CODE"]) delete process.env[k];

const { api, site } = await import("../src/routes.js");
const { q } = await import("../src/db.js");
const { config } = await import("../src/config.js");
const { users, bots, pages } = await import("../src/store.js");
const { createSession } = await import("../src/auth.js");
const { pageFiles, pageVersions, signPage } = await import("../src/pagefiles.js");
const { publishPage } = await import("../src/agent/pagetools.js");
const { currentHtml } = await import("../src/pagestore.js");
const hosted = await import("../src/hosted.js");
const { DETECTORS } = await import("../src/sentinel/detectors.js");

const operator = users.create("operator@example.test", "Operator", "x", "fr");
const author = users.create("author@example.test", "Autrice", "x", "fr");
const stranger = users.create("stranger@example.test", "Autre", "x", "fr");
for (const u of [author, stranger]) hosted.subscriptions.start(u.id, "free");
const bot = bots.create(author.id, { name: "Vitrine", primary: true });
const cookie = Object.fromEntries([operator, author, stranger].map((u) => [u.id, `sklubot_session=${createSession(u.id).token}`]));
const call = async (who: { id: string }, method: string, url: string, body?: unknown) => {
  const r = await api.request(url, { method, headers: { "content-type": "application/json", cookie: cookie[who.id] }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text(); let json: any = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: r.status, json, text };
};
const get = async (url: string, headers: Record<string, string> = {}) => { const r = await site.request(url, { headers }); return { status: r.status, text: await r.text(), csp: r.headers.get("content-security-policy") ?? "", type: r.headers.get("content-type") ?? "" }; };
const visit = (url: string, more: Record<string, string> = {}) => get(url, { "sec-fetch-dest": "document", "accept-language": "fr", ...more });
const HTML = "<!doctype html><html><head><title>Offre</title></head><body><p>Bonjour la rue</p><a href=\"#prix\">Prix</a><script>function go(){ window.location.href = 'https://example.com/'; }</script></body></html>";
const publish = () => publishPage({ name: "offre", title: "Offre <b>", html: HTML, files: [{ path: "css/site.css", content: "p{color:red}" }] }, { bot: bots.byId(bot.id)!, user: author, thread: 0 });
publish();
const page = () => pages.list(author.id, config.publicUrl)[0];
const urls = () => {
  const p = page(), v = pageVersions.list(p.botId, p.path)[0].id;
  return [`/p/${p.token}/`, `/p/${p.token}/css/site.css`, `/p/${p.token}/s/${signPage(p.token, undefined, p.userId)}/`, `/p/${p.token}/v/${v}/${signPage(`version:${p.token}:${v}`, undefined, p.userId)}/`];
};
const statuses = async () => Promise.all(urls().map(async (u) => (await get(u)).status));

test("removing a page that is not yours, or that is gone, says so", async () => {
  for (const who of [operator, stranger]) assert.equal((await call(who, "DELETE", `/pages/${page().token}`)).status, 404);
  assert.equal((await get(urls()[0])).status, 200);
});

test("a visitor sees that a user made the page, around it and not inside it", async () => {
  const url = urls()[0], seen = await visit(url);
  assert.equal(seen.status, 200);
  assert.match(seen.text, /Page créée par un utilisateur/);
  assert.match(seen.text, new RegExp(`href="/p/${page().token}/~report\\?l=fr"`));
  assert.ok(!seen.text.includes("Bonjour la rue"), "the creation is in its own frame");
  assert.ok(seen.text.includes("<title>Offre &lt;b&gt;</title>"));
  assert.match(seen.csp, /frame-src 'self'/);
  assert.match(seen.csp, /frame-ancestors 'none'/);
  const src = /<iframe[^>]* src="([^"]+)"/.exec(seen.text)![1].replaceAll("&amp;", "&");
  const inside = await get(src, { "sec-fetch-dest": "iframe" });
  assert.match(inside.text, /Bonjour la rue/);
  assert.match(inside.csp, /sandbox allow-scripts allow-popups allow-top-navigation-by-user-activation/);
  assert.match(inside.text, /function go\(\)\{ skNav\.href= 'https/, "a button that opens another site opens it in the whole window");
  assert.match((await visit(src)).text, /Page créée par un utilisateur/, "the frame's own address, opened as a page, is framed too");
  assert.match((await visit(urls()[3])).text, /Page créée par un utilisateur/);
  assert.match((await visit(url, { "accept-language": "ar" })).text, /dir="rtl"/);
  // Unchanged: the app's own previews, an older browser, the files, the author, an operator's page.
  for (const h of [{ "sec-fetch-dest": "iframe" }, {}] as Record<string, string>[]) { const r = await get(url, h); assert.match(r.text, /Bonjour la rue/); assert.ok(!r.text.includes("skNav")); }
  assert.match((await visit(urls()[1])).text, /^p\{color:red\}$/);
  assert.match((await visit(url, { cookie: cookie[author.id] })).text, /Bonjour la rue/);
  const mine = pages.create(bots.create(operator.id, { name: "Maison", primary: true }), "Maison", "pages/m.html", config.publicUrl);
  assert.ok(!(await visit(`/p/${mine.token}`)).text.includes("créée par un utilisateur"));
});

test("a page is shown in its frame as fast whatever its HTML holds, and its scripts are still changed", async () => {
  const show = async (html: string, more = "?sk-frame=1") => {
    publishPage({ name: "longue", title: "Longue", html }, { bot: bots.byId(bot.id)!, user: author, thread: 0 });
    const p = pages.list(author.id, config.publicUrl).find((x) => x.title === "Longue")!, from = Date.now();
    const text = (await get(`/p/${p.token}/${more}`)).text;
    return { text, ms: Date.now() - from };
  };
  for (const piece of ["<script ", "<script>", "<head ", "<script></script "]) {
    const html = `<!doctype html><html><body><p>three.min.js</p>${piece.repeat(300_000 / piece.length)}</body></html>`;
    for (const more of ["?sk-frame=1", ""]) { const r = await show(html, more); assert.ok(r.ms < 1500, `${piece}${more}: ${r.ms} ms`); }
  }
  const { text } = await show(`<!doctype html><html lang="fr"><head data-x="1"><script src="js/a.js" defer></script><script src='https://cdn.jsdelivr.net/x.js'></script></head><body onload="location.href='#a'"><a onclick='location.assign("/x")'>x</a><p>location.href = 1</p><script>location.replace("/b")</script></body></html>`);
  assert.match(text, /^<!doctype html><html lang="fr"><head data-x="1"><script>\(function/);
  assert.match(text, /<script src="js\/a\.js\?sk-frame=1" defer>/);
  assert.match(text, /src='https:\/\/cdn\.jsdelivr\.net\/x\.js'/);
  assert.match(text, /onload="skNav\.href='#a'"/);
  assert.match(text, /onclick='skNav\.assign\("\/x"\)'/);
  assert.match(text, /<p>location\.href = 1<\/p><script>skNav\.replace\("\/b"\)<\/script>/, "text is left alone, a script is not");
  await call(author, "DELETE", `/pages/${pages.list(author.id, config.publicUrl).find((x) => x.title === "Longue")!.token}`);
});

test("anyone can report a page, a few times; only the operator reads the reports", async () => {
  const at = `/p/${page().token}/~report`;
  const form = await visit(`${at}?l=fr`);
  assert.equal(form.status, 200);
  assert.match(form.text, /<form method="post"/);
  assert.equal((await site.request(`${at}?l=fr`)).headers.get("referrer-policy"), "same-origin", "with no-referrer a browser sends « Origin: null » and its report is refused");
  assert.equal((await get("/p/AAAAAAAAAAAAAAAAAAAAAAAA/~report")).status, 404);
  const send = (fields: Record<string, string>, ip = "203.0.113.5", origin = "https://bots.example.test") => site.request(`https://bots.example.test${at}?l=fr`, {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", origin, host: "bots.example.test", "x-forwarded-for": ip }, body: new URLSearchParams(fields).toString() });
  assert.equal((await send({ reason: "scam" }, "203.0.113.9", "https://elsewhere.test")).status, 403);
  const bad = await send({ reason: "nope" }, "203.0.113.8");
  assert.equal(bad.status, 400);
  const ok = await send({ reason: "scam", note: "Demande un mot de passe <img src=x>", contact: "voisin@example.test" });
  assert.equal(ok.status, 200);
  assert.match(await ok.text(), /Merci/);
  for (let i = 0; i < 4; i++) assert.equal((await send({ reason: "other" })).status, 200);
  assert.equal((await send({ reason: "other" })).status, 429, "five per connection in a quarter of an hour");
  for (const who of [author, stranger]) assert.equal((await call(who, "GET", "/admin/pages")).status, 404);
  const seen = (await call(operator, "GET", "/admin/pages")).json;
  assert.equal(seen.reports.length, 5);
  const r = seen.reports.find((x: any) => x.reason === "scam");
  assert.equal(r.title, "Offre <b>"); assert.equal(r.contact, "voisin@example.test"); assert.match(r.account, /author@example\.test/); assert.equal(r.blocked, false); assert.ok(r.url.endsWith(page().token));
  const waiting = async () => (await DETECTORS.find((d) => d.name === "page_report")!.run({ now: Date.now() }))[0]?.count ?? 0;
  assert.equal(await waiting(), 5, "Surveillance says that reports wait");
  assert.equal((await call(author, "POST", `/admin/pages/reports/${r.id}/done`, { done: true })).status, 404);
  assert.equal((await call(operator, "POST", `/admin/pages/reports/${r.id}/done`, { done: true })).json.reports.find((x: any) => x.id === r.id).status, "done");
  assert.equal(await waiting(), 4);
});

test("a report goes after 12 months, without waiting for another one", async () => {
  const { pageReports } = await import("../src/pagemoderation.js");
  const count = () => q.get<{ n: number }>("SELECT COUNT(*) AS n FROM page_reports")!.n;
  const before = count();
  assert.ok(before > 0);
  assert.equal(pageReports.sweep(Date.now() + 300 * 86_400_000), 0);
  assert.equal(pageReports.sweep(Date.now() + 366 * 86_400_000), before);
  assert.equal(count(), 0);
});

test("the operator takes a page down: it stays down with a new link and a new version, and can come back", async () => {
  assert.deepEqual(await statuses(), [200, 200, 200, 200]);
  for (const who of [author, stranger]) assert.equal((await call(who, "POST", "/admin/pages/block", { page: page().token })).status, 404);
  assert.equal((await call(operator, "POST", "/admin/pages/block", { page: "https://bots.example.test/p/unknown-page-token-000" })).status, 404);
  const down = await call(operator, "POST", "/admin/pages/block", { page: `https://bots.example.test/p/${page().token}/?x=1` });
  assert.equal(down.status, 200, down.text);
  assert.equal(down.json.blocked.length, 1);
  assert.deepEqual(await statuses(), [410, 410, 410, 410]);
  assert.equal((await visit(urls()[0], { cookie: cookie[author.id] })).status, 410);
  assert.ok(hosted.adminLogList(5).some((l) => l.action === "page-block" && l.targetId === author.id && l.detail.includes(page().token)));
  assert.ok(q.get("SELECT 1 FROM rows WHERE bot_id = ? AND kind = 'notice' AND body LIKE '%exploitant%Offre%'", bot.id) ?? q.get("SELECT 1 FROM rows WHERE bot_id = ? AND kind = 'notice' AND body LIKE '%Offre%'", bot.id), "its author is told");
  const before = page().token;
  assert.equal((await call(author, "POST", `/pages/${before}/rotate`)).status, 200);
  assert.notEqual(page().token, before);
  assert.deepEqual(await statuses(), [410, 410, 410, 410]);
  assert.equal(publish().isError, true, "the bot is told instead of announcing a page nobody can open");
  assert.equal((await call(author, "DELETE", `/pages/${page().token}`)).status, 200);
  pages.create(bots.byId(bot.id)!, "Offre", "pages/offre.html", config.publicUrl);
  assert.deepEqual(await statuses(), [410, 410, 410, 410]);
  assert.match(currentHtml(page())!, /Bonjour la rue/, "nothing is deleted");
  assert.ok(pageFiles.names(bot.id, page().path).length);
  const list = (await call(operator, "GET", "/admin/pages")).json.blocked;
  assert.equal((await call(author, "DELETE", `/admin/pages/block/${list[0].id}`)).status, 404);
  assert.deepEqual((await call(operator, "DELETE", `/admin/pages/block/${list[0].id}`)).json.blocked, []);
  assert.deepEqual(await statuses(), [200, 200, 200, 200]);
});
