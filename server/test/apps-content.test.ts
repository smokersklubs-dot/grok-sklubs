import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

/**
 * Applications (appsroutes.ts) — what GET /api/apps and GET /api/apps/:id actually say, not only who may read them
 * (isolation.test.ts covers that). Fictitious account; no vendor is called: the Gmail account below never signed in,
 * so disconnecting it has no token to revoke.
 */
const dir = mkdtempSync(path.join(tmpdir(), "sklubot-apps-content-"));
process.env.DATA_DIR = dir;
process.env.SESSION_SECRET = "test-secret-test-secret-apps-content";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
process.env.PUBLIC_URL = "https://bots.example.test";
for (const k of ["ALLOWED_EMAILS", "SETUP_CODE", "SKLUBOT_SETUP_CODE", "HOSTED_MODE", "MAX_BOTS"]) delete process.env[k];

const { api } = await import("../src/routes.js");
const { db } = await import("../src/db.js");
const { bots } = await import("../src/store.js");
const {catalogIdForConnector}=await import("../src/appsroutes.js");
const { accounts: nativeAccounts } = await import("../src/native/accounts.js");
const jars = new Map<string, string>();

// Pin the entire merged storefront. Dropping one connector and duplicating or replacing another must fail.
const nativeIds = ["native-gmail", "native-gcalendar", "native-gdrive", "native-gsheets", "native-searchconsole", "native-outlook", "native-slack"];
const connectorIds = [
  "figma", "atlassian", "expo", "microsoft-learn", "vercel", "agentphone", "agentmail", "composio-connect", "voicestudio",
  "github-repositories", "github-code", "github", "stripe", "scribiz", "huggingface", "hubspot", "klaviyo", "intercom",
  "amplitude", "mixpanel", "semrush", "ahrefs", "supermetrics", "windsor", "notion", "linear", "netlify", "penpot",
  "higgsfield", "treg", "slack-mcp", "airtable", "supabase", "postiz", "gitlab", "cloudflare-api", "runpod", "canva",
  "fal-docs", "runpod-docs", "context7", "deepwiki", "cloudflare-docs",
];
function assertFullStorefront(cards: {id: string; kind: string}[]) {
  assert.equal(cards.length, nativeIds.length + connectorIds.length);
  assert.equal(new Set(cards.map(c => c.id)).size, cards.length);
  const ids = (kind: string) => cards.filter(c => c.kind === kind).map(c => c.id).sort();
  assert.deepEqual(ids("native"), [...nativeIds].sort());
  assert.deepEqual(ids("catalog"), [...connectorIds].sort());
}

async function call(who: string, method: string, url: string, body?: unknown) {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", origin: process.env.PUBLIC_URL!, host: "bots.example.test", cookie: jars.get(who) ?? "" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const cookie = res.headers.get("set-cookie");
  if (cookie?.startsWith("sklubot")) jars.set(who, cookie.split(";")[0]!);
  return { status: res.status, cache: res.headers.get("cache-control"), json: await res.json().catch(() => null) as any };
}
after(() => { db.close(); rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });

test("GET /apps and /apps/:id return the account's real apps, the catalogue of the rest, and forget a disconnected one", async () => {
  const a = await call("a", "POST", "/auth/signup", { email: "apps-a@example.com", name: "Owner A", password: "password-123" });
  assert.ok(a.status >= 200 && a.status < 300);
  const userId = a.json.user.id as string;
  const bot = bots.list(userId).find((x) => x.kind === "agent") ?? bots.create(userId, { name: "Juno" });

  // Nothing connected yet: no app, the whole catalogue (built-in Gmail, the channels, telephony not delivered).
  const empty = await call("a", "GET", "/apps");
  assert.equal(empty.status, 200);
  assert.equal(empty.cache, "no-store");
  assert.deepEqual(empty.json.apps, []);
  const marketplace=empty.json.marketplace;
  assertFullStorefront(marketplace);
  assert.equal(catalogIdForConnector({url:"https://api.githubcopilot.com/mcp/",auth:"oauth"}),"github-code");
  assert.equal(catalogIdForConnector({url:"https://api.githubcopilot.com/mcp/",auth:"token"}),"github");
  assert.equal(catalogIdForConnector({url:"https://api.githubcopilot.com/mcp/readonly",auth:"oauth"}),"github-repositories");
  assert.equal(catalogIdForConnector({url:"https://private.example.test/mcp",auth:"token"}),null);
  assert.equal(marketplace.find((m:any) => m.id === "cloudflare-api").method, "token");
  assert.equal(marketplace.find((m:any) => m.id === "supabase").method, "oauth");
  assert.ok(marketplace.every((m:any)=>m.capability.state==="needs_setup"&&m.connectionIds.length===0));
  assert.ok(!marketplace.some((m:any)=>/sklubs|webacollab/i.test(m.id+" "+m.name)));
  const gmailOffer = empty.json.catalog.find((c: any) => c.id === "native-gmail");
  assert.equal(gmailOffer?.kind, "native");
  assert.equal(gmailOffer?.capability.state, "needs_setup");
  assert.deepEqual(gmailOffer?.capability.action, { kind: "connectors", catalogId: "native-gmail" });
  assert.ok(empty.json.catalog.some((c: any) => c.id === "channel-telegram" && c.kind === "channel"));
  assert.equal(empty.json.catalog.find((c: any) => c.id === "telephony")?.capability.state, "not_delivered", "telephony is said not delivered, never offered");

  // A Gmail account added but not signed in yet.
  const acc = nativeAccounts.create(userId, "gmail", "pro");
  const list = await call("a", "GET", "/apps");
  assert.equal(list.status, 200);
  const entry = list.json.apps.find((x: any) => x.id === acc.id);
  assert.ok(entry, "the account is listed");
  assert.equal(entry.kind, "account");
  assert.equal(entry.app, "gmail");
  assert.equal(entry.capability.state, "needs_setup");
  assert.equal(entry.capability.reason, "appSignIn");
  assert.equal(entry.accounts.length, 1);
  assert.equal(entry.accounts[0].label, "pro");
  assert.equal(entry.accounts[0].connectedBy, "Owner A");
  assert.equal(entry.accounts[0].status, "needs_auth");
  assert.equal(typeof entry.accounts[0].connectedAt, "number");
  assert.deepEqual(entry.scopes, [], "OAuth scopes are not invented before the provider grants them");
  assert.ok(entry.agents.some((g: any) => g.botId === bot.id && typeof g.allowed === "boolean"), "the account's agents are listed");
  assert.deepEqual(entry.log, [], "the list carries no access lines");
  assert.ok(!list.json.catalog.some((c: any) => c.id === "native-gmail"), "legacy configure-only list unchanged");
  assertFullStorefront(list.json.marketplace);
  const gmailCard=list.json.marketplace.find((m:any)=>m.id==="native-gmail");
  assert.deepEqual(gmailCard.connectionIds,[acc.id]);
  assert.equal(gmailCard.capability.state,"needs_setup","unsuccessful sign-in must not be shown available");
  assert.equal(gmailCard.method,"native");
  const b=await call("b","POST","/auth/signup",{email:"apps-b@example.com",name:"Owner B",password:"password-234"});
  assert.ok(b.status>=200&&b.status<300);
  const other=await call("b","GET","/apps");
  assertFullStorefront(other.json.marketplace);
  assert.deepEqual(other.json.marketplace.find((m:any)=>m.id==="native-gmail").connectionIds,[]);
  assert.equal((await call("b","GET",`/apps/${encodeURIComponent(acc.id)}`)).status,404);

  // Its page: the same entry, with its access journal (none yet).
  const page = await call("a", "GET", `/apps/${encodeURIComponent(acc.id)}`);
  assert.equal(page.status, 200);
  assert.equal(page.cache, "no-store");
  assert.equal(page.json.app.id, acc.id);
  assert.equal(page.json.app.accounts[0].label, "pro");
  assert.deepEqual(page.json.app.log, []);
  assert.equal((await call("a", "GET", "/apps/not-an-app")).status, 404);

  // « Déconnecter » on the app page calls DELETE /native/accounts/:id: afterwards the page is gone and Gmail is offered again.
  assert.equal((await call("a", "DELETE", `/native/accounts/${encodeURIComponent(acc.id)}`)).status, 200);
  assert.equal((await call("a", "GET", `/apps/${encodeURIComponent(acc.id)}`)).status, 404);
  const afterDisconnect = await call("a", "GET", "/apps");
  assert.deepEqual(afterDisconnect.json.apps, []);
  assert.ok(afterDisconnect.json.catalog.some((c: any) => c.id === "native-gmail"));
  assertFullStorefront(afterDisconnect.json.marketplace);
  assert.deepEqual(afterDisconnect.json.marketplace.find((m:any)=>m.id==="native-gmail").connectionIds,[]);
});

test("invalid registry searches return a stable code and the screen's language", async () => {
  const signup = await call("search", "POST", "/auth/signup", { email: "registry@example.com", name: "Registry", password: "password-345" });
  assert.ok(signup.status >= 200 && signup.status < 300);
  for (const [locale, error] of [["fr", "Requête invalide."], ["en", "Invalid query"]] as const) {
    const res = await api.request("/connectors/registry/search", {
      method: "POST",
      headers: { "content-type": "application/json", "x-sklubot-locale": locale, origin: process.env.PUBLIC_URL!, host: "bots.example.test", cookie: jars.get("search")! },
      body: JSON.stringify({ query: "" }),
    });
    assert.equal(res.status, 400);
    assert.deepEqual(await res.json(), { code: "invalid_search", error });
  }
});
