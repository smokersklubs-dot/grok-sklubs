import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// Refonte, lot D (docs/experience/MISE-EN-OEUVRE.md « Lot D »): the capability projection computed by the server, per
// account and per agent (GET /api/capabilities, GET /api/bots/:id/capabilities) — states per scenario, the 142 options of
// the catalogue (not built: « non livrée »; a provider's limit: « non prise en charge »; server administration: the
// server's owner only), what a workspace member may see, the cache and its invalidation (a change through a route, an
// event of the account) with the `capabilities` event; the Applications pages (GET /api/apps, /api/apps/:id) and the
// Connaissances sources (GET /api/knowledge…, provenance of a note to its exact message).
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-capabilities-"));
process.env.SESSION_SECRET = "test-secret-test-secret-capabilities";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
process.env.PUBLIC_URL = "https://bots.example.test";
process.env.DEFAULT_MODEL = "cscript:cscript-1";
for (const k of ["ALLOWED_EMAILS", "SETUP_CODE", "SKLUBOT_SETUP_CODE", "HOSTED_MODE", "MAX_BOTS", "OPENAI_API_KEY", "XAI_API_KEY", "IMAGE_API_KEY"]) delete process.env[k];

const { registerProvider } = await import("../src/llm/index.js");
const { api } = await import("../src/routes.js");
const { q } = await import("../src/db.js");
const { emit, subscribe } = await import("../src/bus.js");
const { memories } = await import("../src/store.js");
const { accounts: nativeAccounts } = await import("../src/native/accounts.js");
const { projectionsComputed, isInvalidating } = await import("../src/capabilityprojection.js");
const { OPTION_ROWS } = await import("../src/clientshared/optionscatalog.js");
import type { Capability, CapabilityProjection } from "../src/clientshared/capabilities.js";

const usage = { inputTokens: 1, outputTokens: 1, cachedTokens: 0 };
registerProvider({ id: "cscript", label: "Capabilities script", models: ["cscript-1"], available: () => true, async runTurn() { return { content: [{ type: "text", text: "noted" }], stopReason: "end", model: "cscript-1", usage }; } });

const ORIGIN = process.env.PUBLIC_URL!;
const jars: Record<string, string> = {};
async function call(who: string, method: string, url: string, body?: unknown) {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", origin: ORIGIN, host: "bots.example.test", cookie: jars[who] ?? "" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = res.headers.get("set-cookie");
  if (set && set.startsWith("sklubot")) jars[who] = set.split(";")[0];
  return { status: res.status, json: (await res.json().catch(() => null)) as any };
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until<T>(probe: () => Promise<T | undefined | false | null> | T | undefined | false | null, label: string, tries = 400): Promise<T> {
  for (let i = 0; i < tries; i++) { const v = await probe(); if (v) return v; await sleep(25); }
  throw new Error(`timed out waiting for ${label}`);
}
const ids: Record<string, string> = {};
const capsEvents: Record<string, number> = { a: 0 };
const byId = (p: CapabilityProjection, id: string): Capability | undefined => p.capabilities.find((c) => c.id === id) ?? p.options.find((c) => c.id === id);
const account = async (who: string) => (await call(who, "GET", "/capabilities")).json as CapabilityProjection;
const agent = async (who: string, botId: string) => call(who, "GET", `/bots/${botId}/capabilities`);

test("setup: A (the server's owner) with a bot and a chat, B a stranger, V a viewer of A's workspace with the bot shared", async () => {
  ids.userA = (await call("a", "POST", "/auth/signup", { email: "owner@example.com", name: "Owner", password: "password-1", locale: "fr" })).json.user.id;
  ids.userB = (await call("b", "POST", "/auth/signup", { email: "other@example.com", name: "Other", password: "password-2" })).json.user.id;
  ids.userV = (await call("v", "POST", "/auth/signup", { email: "viewer@example.com", name: "Viewer", password: "password-3" })).json.user.id;
  ids.bot = (await call("a", "GET", "/bots")).json.bots[0].id;
  const ws = (await call("a", "POST", "/workspaces", { name: "Studio" })).json.workspace.id;
  const inv = (await call("a", "POST", `/workspaces/${ws}/invites`, { email: "viewer@example.com", role: "viewer" })).json.invite;
  assert.equal((await call("v", "POST", "/invites/accept", { token: new URL(inv.link).searchParams.get("invite") })).status, 200);
  assert.equal((await call("a", "PUT", `/bots/${ids.bot}/share`, { workspaceId: ws, access: "all" })).status, 200);
  await call("a", "POST", `/bots/${ids.bot}/messages`, { text: "Je préfère le thé vert le matin, merci" });
  await until(async () => (await call("a", "GET", `/bots/${ids.bot}/rows`)).json.rows.some((r: any) => r.body.kind === "message" && r.body.role === "assistant" && !r.body.streaming), "reply");
  await until(async () => !(await call("a", "GET", "/bots")).json.live[ids.bot]?.running, "idle");
  subscribe(ids.userA, (e) => { if (e.type === "capabilities") capsEvents.a++; });
});

test("account: every capability with a state, a reason and an action; models from the server's own list", async () => {
  const p = await account("a");
  assert.equal(p.scope, "account");
  assert.equal(p.viewer, "owner");
  for (const c of [...p.capabilities, ...p.options]) {
    assert.ok(["available", "needs_setup", "not_allowed", "temporarily_unavailable", "not_delivered", "not_supported"].includes(c.state), c.id);
    assert.equal(typeof c.reason, "string", c.id);
    assert.ok("action" in c, c.id);
  }
  assert.equal(byId(p, "models")?.state, "available");
  assert.equal(byId(p, "telephony")?.reason, "telephonyNotConnected");
  assert.equal(byId(p, "devices")?.state, "needs_setup");
  assert.equal(byId(p, "images")?.state, "needs_setup", "no image service configured");
  assert.deepEqual(p.agents.map((a) => a.botId), [ids.bot], "the account's own agents, in short");
});

test("options: the 142 rows of the CSV — not built is « non livrée », a provider's limit « non prise en charge », administration for the owner", async () => {
  const a = await account("a");
  assert.equal(a.options.length, 142);
  assert.equal(OPTION_ROWS.length, 142);
  for (const id of ["MEM12", "FIC08", "ART09", "ART10", "VOI05", "VOI07", "VOI08", "VOI09", "OPS07", "ENT01", "ENT02", "ENT06", "INT12", "INT04", "MED02", "MED10", "COUT07"]) {
    const c = byId(a, `opt:${id}`)!;
    assert.deepEqual([c.state, c.reason, c.action], ["not_delivered", "optNotDelivered", null], id);
  }
  assert.equal(a.options.filter((c) => c.state === "not_delivered").length, 17);
  for (const id of ["MEM11", "ENT04", "ENT05", "ENT07", "DRO01"]) assert.equal(byId(a, `opt:${id}`)!.state, "not_supported", id);
  // Built since the dossier (lot D re-check): never « non livrée ».
  for (const id of ["MED03", "MED08", "MED09", "EQU07", "MEM07", "MEM13", "ART05"]) assert.notEqual(byId(a, `opt:${id}`)!.state, "not_delivered", id);
  assert.equal(byId(a, "opt:INT01")!.state, "available", "a built option whose model is there");
  assert.deepEqual([byId(a, "opt:CON02")!.state, byId(a, "opt:CON02")!.reason], ["needs_setup", "optDepends"], "Gmail / Outlook not connected yet");
  assert.equal(byId(a, "opt:OPS01")!.state, "available", "backups: the server's owner");
  const b = await account("b");
  assert.deepEqual([byId(b, "opt:OPS01")!.state, byId(b, "opt:OPS01")!.reason], ["not_allowed", "serverOwnerOnly"], "anyone else: not allowed");
  assert.equal(byId(a, "opt:CLI05")!.reason, "optPartial");
});

test("agent: the owner sees its model, computer, families, number, channels; a member sees no account of the owner; a stranger gets 404", async () => {
  const own = await agent("a", ids.bot);
  assert.equal(own.status, 200);
  const p = own.json as CapabilityProjection;
  assert.deepEqual([p.scope, p.viewer, p.botId], ["agent", "owner", ids.bot]);
  assert.equal(byId(p, "models")?.reason, "agentModelReady");
  assert.deepEqual([byId(p, "telephony")?.state, byId(p, "telephony")?.reason], ["needs_setup", "agentTelConnect"]);
  assert.deepEqual([byId(p, "channel:telegram")?.state, byId(p, "channel:telegram")?.action], ["needs_setup", { kind: "agentSettings", tab: "telegram" }]);
  assert.equal(byId(p, "tools")?.state, "available");
  const member = await agent("v", ids.bot);
  assert.equal(member.status, 200);
  const m = member.json as CapabilityProjection;
  assert.equal(m.viewer, "member");
  assert.deepEqual([byId(m, "telephony")?.state, byId(m, "telephony")?.reason], ["not_allowed", "sharedHidden"]);
  assert.equal(m.capabilities.some((c) => c.id.startsWith("tool:") || c.id.startsWith("app:") || c.id === "channel:slack"), false, "never the owner's tools, accounts or channels");
  assert.equal(m.capabilities.every((c) => c.action === null || c.action.kind === "retry"), true, "no action on someone else's agent");
  assert.equal((await agent("b", ids.bot)).status, 404);
  assert.equal((await agent("a", "bot_nope")).status, 404);
});

test("cache: a second read is served from the cache; a change through a route drops it, says so, and the new state shows", async () => {
  await account("a");
  const before = projectionsComputed();
  await account("a");
  assert.equal(projectionsComputed(), before, "15 s cache");
  const events = capsEvents.a;
  const view = (await call("a", "POST", "/telephony/numbers", { number: "+33612345678", voice: true, sms: true })).json;
  assert.equal(view.numbers.length, 1);
  assert.equal((await call("a", "PUT", `/telephony/numbers/${view.numbers[0].id}`, { botId: ids.bot })).status, 200);
  const p = (await agent("a", ids.bot)).json as CapabilityProjection;
  assert.deepEqual([byId(p, "telephony")?.state, byId(p, "telephony")?.params?.number], ["available", "+33612345678"], "telephony number assigned: shown at once");
  await until(() => capsEvents.a > events, "capabilities event");
  // A bot's settings: a family switched off for this agent.
  assert.equal((await call("a", "PATCH", `/bots/${ids.bot}`, { disabledTools: ["images"] })).status, 200);
  const off = (await agent("a", ids.bot)).json as CapabilityProjection;
  assert.deepEqual([byId(off, "images")?.state, byId(off, "images")?.reason], ["not_allowed", "agentFamilyOff"]);
  await call("a", "PATCH", `/bots/${ids.bot}`, { disabledTools: [] });
  // An event of the account (an app account signed in elsewhere): dropped too.
  await account("a");
  const acc = nativeAccounts.create(ids.userA, "gmail", "pro");
  emit(ids.userA, { type: "native" });
  const after = await account("a");
  assert.deepEqual(byId(after, `app:${acc.id}`)?.params, { name: acc.name, app: "gmail" });
  assert.equal(byId(after, `app:${acc.id}`)?.state, "needs_setup", "never signed in");
  // What drops the cache, and what does not.
  assert.equal(isInvalidating("PUT", "/api/telephony/twilio"), true);
  assert.equal(isInvalidating("POST", "/api-providers"), true);
  assert.equal(isInvalidating("PATCH", "/bots/abc"), true);
  assert.equal(isInvalidating("PUT", "/bots/abc/channels/slack"), true);
  assert.equal(isInvalidating("POST", "/bots/abc/messages"), false, "a message changes no capability");
  assert.equal(isInvalidating("GET", "/telephony"), false);
});

test("apps: each connected app with its accounts, scopes, agents and log; the catalogue of the others; 404 for someone else's", async () => {
  const list = (await call("a", "GET", "/apps")).json;
  const gmail = list.apps.find((x: any) => x.app === "gmail");
  assert.ok(gmail, "the Gmail account");
  assert.equal(gmail.accounts[0].connectedBy, "Owner");
  assert.ok(gmail.scopes.some((s: any) => /gmail/.test(s.name)), "its OAuth scopes");
  assert.deepEqual(gmail.agents.map((a: any) => [a.botId, a.allowed]), [[ids.bot, true]]);
  const tel = list.apps.find((x: any) => x.id === "telephony");
  assert.deepEqual(tel.agents.find((a: any) => a.botId === ids.bot).detail, "+33612345678");
  assert.ok(list.catalog.some((c: any) => c.id === "native-outlook" && c.capability.state === "needs_setup"), "not connected: à configurer");
  assert.equal(list.catalog.some((c: any) => c.id === "native-gmail"), false, "connected apps leave the catalogue");
  assert.ok(list.catalog.some((c: any) => c.id === "channel-telegram"));
  // The access log is the usage journal's lines of this account's tools (real lines only).
  q.run("INSERT INTO action_journal (user_id, bot_id, at, tool, label, decision, quote, reason, status, cost_usd, origin) VALUES (?, ?, ?, ?, ?, 'free', '', '', 'done', 0, 'user')", ids.userA, ids.bot, Date.now(), "gmail_pro__search", "Recherche dans Gmail");
  q.run("INSERT INTO action_journal (user_id, bot_id, at, tool, label, decision, quote, reason, status, cost_usd, origin) VALUES (?, ?, ?, ?, ?, 'free', '', '', 'done', 0, 'user')", ids.userA, ids.bot, Date.now(), "web_fetch", "Page lue");
  const page = (await call("a", "GET", `/apps/${gmail.id}`)).json.app;
  assert.deepEqual(page.log.map((l: any) => l.what), ["Recherche dans Gmail"]);
  assert.equal((await call("a", "GET", "/apps/telephony")).json.app.log.length, 0, "no call yet");
  assert.equal((await call("b", "GET", `/apps/${gmail.id}`)).status, 404);
});

test("knowledge: sources with their readers, a note's exact message, search, isolation", async () => {
  const note = memories.add(ids.bot, "Préfère le thé vert le matin", "chat", { quote: "Je préfère le thé vert le matin" });
  memories.add(ids.bot, "Note sans origine retrouvée", "chat", { quote: "jamais dit dans une conversation" });
  const sources = (await call("a", "GET", "/knowledge")).json.sources;
  const mem = sources.find((s: any) => s.id === `memory-${ids.bot}`);
  assert.equal(mem.count, 2);
  assert.deepEqual(mem.readers.map((r: any) => r.reads), ["always"]);
  assert.ok(sources.some((s: any) => s.kind === "team" && s.readers.every((r: any) => r.reads === "no")), "the workspace's notes: not read until switched on");
  assert.equal(sources.find((s: any) => s.id === "team-folder").capability.state, "not_supported", "no Linux computers on this server");
  const page = (await call("a", "GET", `/knowledge/sources/memory-${ids.bot}`)).json;
  const found = page.items.find((i: any) => i.id === note.id);
  assert.equal(found.provenance.kind, "message");
  const [, botId, gen, seq] = found.provenance.ref.split(":");
  assert.equal(botId, ids.bot);
  const resolved = (await call("a", "GET", `/resolve?ref=${encodeURIComponent(found.provenance.ref)}`)).json;
  assert.deepEqual([resolved.kind, resolved.conversation.generation, resolved.conversation.seq], ["message", Number(gen), Number(seq)], "the resolver opens the exact message");
  assert.equal(page.items.find((i: any) => i.text === "Note sans origine retrouvée").provenance.kind, "unknown", "never a guessed origin");
  const hits = (await call("a", "GET", "/knowledge/search?q=thé vert")).json.hits;
  assert.ok(hits.some((h: any) => h.kind === "memory" && h.provenance?.ref === found.provenance.ref));
  assert.equal((await call("b", "GET", `/knowledge/sources/memory-${ids.bot}`)).status, 404);
  assert.equal((await call("v", "GET", "/knowledge")).json.sources.some((s: any) => s.botId === ids.bot), false, "a member sees their own sources only");
});
