import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { createServer, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { WebSocketServer, type WebSocket as WsSocket } from "ws";

// signal.ts: Signal through the owner's signal-cli REST service, against a fake service on 127.0.0.1 (no real network,
// no real Signal account). The address is private, and ALLOW_PRIVATE_FETCH is NOT set: the server's owner may connect
// it (that origin only), another account may not. /v1/about and /v1/accounts check the service and the number; polling
// /v1/receive brings messages; the owner links with the code and talks as the owner ("typing…", the reply to their
// number); someone else gets an access code and, once approved, talks as a member; approvals are answered « oui » /
// « non » by the owner only; a long reply is split; a group invitation waits for the owner, then the bot joins and
// answers a mention quoting it; the owner's file reaches the library; json-rpc mode receives over a WebSocket.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-channels-signal-"));
process.env.SESSION_SECRET = "channels-signal-secret-channels-signal";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.DEFAULT_MODEL = "script:script-1";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
process.env.CHANNEL_RETRY_MS = "50";
process.env.SIGNAL_RECEIVE_TIMEOUT_S = "1";
for (const k of ["ALLOWED_EMAILS", "SETUP_CODE", "SKLUBOT_SETUP_CODE", "HOSTED_MODE", "DATA_KEYS", "DATA_KEY", "ALLOW_PRIVATE_FETCH"]) delete process.env[k];

// Fake numbers only (+336000000xx): never a real person's.
const BOT = "+33600000001";
const BOT_ACI = "11111111-1111-4111-8111-111111111111";
const OWNER = "+33600000002";
const OWNER_ACI = "22222222-2222-4222-8222-222222222222";
const LEA = "+33600000003";
const SAM_ACI = "44444444-4444-4444-8444-444444444444";
const GROUP_ID = "group.Z3JvdXAtYXRlbGllcg==";
const GROUP_INTERNAL = "Z3JvdXAtYXRlbGllcg==";

const calls: { method: string; path: string; body: any }[] = [];
let mode = "normal";
const groupsList = [{ id: GROUP_ID, internal_id: GROUP_INTERNAL, name: "Atelier", member: false, members: [], admins: [], blocked: false, description: "", invite_link: "", pending_invites: [], pending_requests: [], permissions: {} }];
// What the next receive answers carry, and the receive calls waiting for something.
let queue: unknown[] = [];
let waiting: ServerResponse[] = [];
const sockets = new Set<WsSocket>();
let ts = 1_700_000_000_000;
const flush = (res: ServerResponse) => { const list = queue; queue = []; res.end(JSON.stringify(list)); };
const push = (envelope: Record<string, unknown>) => {
  const msg = { account: BOT, envelope: { timestamp: ++ts, sourceDevice: 1, ...envelope } };
  if (mode === "json-rpc") { for (const s of sockets) s.send(JSON.stringify(msg)); return; }
  queue.push(msg);
  for (const res of waiting.splice(0)) flush(res);
};
const say = (from: { number?: string | null; uuid?: string | null; name?: string }, message: string, extra: Record<string, unknown> = {}) =>
  push({ source: from.number ?? from.uuid, sourceNumber: from.number ?? null, sourceUuid: from.uuid ?? null, sourceName: from.name ?? "", dataMessage: { timestamp: ts + 1, message, ...extra } });
const owner = { number: OWNER, uuid: OWNER_ACI, name: "Owner" };
const lea = { number: LEA, uuid: "33333333-3333-4333-8333-333333333333", name: "Léa" };

const local = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://x");
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const raw = Buffer.concat(chunks).toString("utf8");
  const p = decodeURIComponent(url.pathname);
  let body: any = {};
  try { body = raw ? JSON.parse(raw) : {}; } catch { body = {}; }
  calls.push({ method: req.method ?? "", path: p + url.search, body });
  res.setHeader("content-type", "application/json");
  const json = (status: number, v: unknown) => { res.statusCode = status; res.end(JSON.stringify(v)); };
  if (p === "/v1/about") return json(200, { versions: ["v1", "v2"], build: 2, mode, version: "0.99", capabilities: { "v2/send": ["quotes", "mentions"] } });
  if (p === "/v1/accounts") return json(200, [{ number: BOT, aci: BOT_ACI }]);
  if (p === `/v1/receive/${BOT}` && req.method === "GET") {
    assert.equal(url.searchParams.get("timeout"), "1");
    if (queue.length) return flush(res);
    waiting.push(res);
    setTimeout(() => { const i = waiting.indexOf(res); if (i >= 0) { waiting.splice(i, 1); flush(res); } }, 150);
    return;
  }
  if (p === "/v2/send" && req.method === "POST") {
    if (body.number !== BOT || !Array.isArray(body.recipients)) return json(400, { error: "bad send" });
    return json(201, [{ timestamp: String(++ts) }]);
  }
  if (p === `/v1/typing-indicator/${BOT}`) { res.statusCode = 204; return res.end(); }
  if (p === "/v1/attachments/att-plan" && req.method === "GET") { res.setHeader("content-type", "text/plain"); return res.end("le plan"); }
  if (p.startsWith("/v1/attachments/") && req.method === "DELETE") { res.statusCode = 204; return res.end(); }
  if (p === `/v1/groups/${BOT}` && req.method === "GET") return json(200, groupsList);
  if (p === `/v1/groups/${BOT}/${GROUP_ID}/join` && req.method === "POST") { groupsList[0].member = true; res.statusCode = 204; return res.end(); }
  json(404, { error: "no" });
});
const wss = new WebSocketServer({ noServer: true });
local.on("upgrade", (req, socket, head) => {
  if (mode !== "json-rpc" || !req.url?.startsWith(`/v1/receive/${encodeURIComponent(BOT)}`)) { socket.destroy(); return; }
  wss.handleUpgrade(req, socket, head, (ws) => { sockets.add(ws); ws.on("close", () => sockets.delete(ws)); });
});
await new Promise<void>((r) => local.listen(0, "127.0.0.1", () => r()));
const SERVICE = `http://127.0.0.1:${(local.address() as { port: number }).port}`;

const { registerProvider } = await import("../src/llm/index.js");
const { checkOutsideChannel, outsideAnswer, ASK } = await import("./outside-checks.js");
const { checkFloorOnChannel } = await import("./floor-channel-checks.js");
const { api } = await import("../src/routes.js");
const { q } = await import("../src/db.js");
const { channels } = await import("../src/channelroutes.js");
const { tell } = await import("../src/agent/loop.js");
const { bots, approvals, rows } = await import("../src/store.js");
const { choicesFor } = await import("../src/routinedelivery.js");
import type { TurnRequest, TurnResult } from "../src/llm/types.js";

const LONG = "Paragraphe. ".repeat(500).trim(); // ~6,000 characters: at least three Signal messages
const seen: TurnRequest[] = [];
registerProvider({
  id: "script", label: "Scripted", models: ["script-1"], available: () => true,
  async runTurn(req: TurnRequest): Promise<TurnResult> {
    seen.push(req);
    const text = JSON.stringify(req.messages.at(-1)).includes("très long") ? LONG : outsideAnswer(req) ?? "Entendu.";
    return { content: [{ type: "text", text }], stopReason: "end", model: "script-1", usage: { inputTokens: 1, outputTokens: 1, cachedTokens: 0 } };
  },
});
const jars: Record<string, string> = {};
async function call(method: string, url: string, body?: unknown, jar = "a") {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", cookie: jars[jar] ?? "" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = res.headers.get("set-cookie");
  if (set) jars[jar] = set.split(";")[0];
  const text = await res.text();
  let json: any = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, json, text };
}
async function until<T>(fn: () => T | Promise<T>, what: string, ms = 8000): Promise<NonNullable<T>> {
  const end = Date.now() + ms;
  for (;;) { const v = await fn(); if (v) return v as NonNullable<T>; if (Date.now() > end) throw new Error(`timed out waiting for ${what}`); await new Promise((r) => setTimeout(r, 25)); }
}
after(() => { channels.stopAll(); for (const r of waiting) r.end("[]"); for (const s of sockets) s.terminate(); wss.close(); local.closeAllConnections(); local.close(); });

const sends = (to: string) => calls.filter((c) => c.method === "POST" && c.path === "/v2/send" && c.body.recipients?.[0] === to);
const sent = (to: string, re: RegExp) => until(() => sends(to).find((c) => re.test(c.body.message ?? "")), `message to ${to} matching ${re}`);

channels.start();
await call("POST", "/auth/signup", { email: "owner@example.com", name: "Owner", password: "password-123", locale: "fr" });
const botId = (await call("GET", "/bots")).json.bots[0].id;

test("connect: the number and the service are checked; a private service only for the server's owner", async () => {
  assert.match((await call("PUT", `/bots/${botId}/channels/signal`, { service: SERVICE, number: "0600000001" })).json.error, /format international/);
  assert.match((await call("PUT", `/bots/${botId}/channels/signal`, { service: "", number: BOT })).json.error, /adresse du service Signal/);
  assert.match((await call("PUT", `/bots/${botId}/channels/signal`, { service: "ftp://x", number: BOT })).json.error, /adresse du service Signal/);
  const unknown = await call("PUT", `/bots/${botId}/channels/signal`, { service: SERVICE, number: "+33600000099" });
  assert.equal(unknown.status, 400);
  assert.match(unknown.json.error, /n'est pas enregistré dans ce service Signal/);
  // Another account of the same server may not point Sklubot at a private address.
  await call("POST", "/auth/signup", { email: "other@example.com", name: "Other", password: "password-234", locale: "fr" }, "b");
  const otherBot = (await call("GET", "/bots", undefined, "b")).json.bots[0].id;
  const before = calls.length;
  const refused = await call("PUT", `/bots/${otherBot}/channels/signal`, { service: SERVICE, number: BOT }, "b");
  assert.equal(refused.status, 400);
  assert.match(refused.json.error, /réseau privé : seul le propriétaire de ce serveur/);
  assert.equal(calls.length, before, "nothing was sent to the private service");
  const ok = await call("PUT", `/bots/${botId}/channels/signal`, { service: `${SERVICE}/`, number: "+33 6 00 00 00 01" });
  assert.equal(ok.status, 200, ok.text);
  assert.equal(ok.json.signal.connected, true);
  assert.equal(ok.json.signal.number, BOT);
  assert.equal(ok.json.signal.service, SERVICE);
  assert.match(ok.json.signal.linkCode, /^[A-Z2-9]{8}$/);
  assert.ok(calls.some((c) => c.path === "/v1/about") && calls.some((c) => c.path === "/v1/accounts"));
  assert.ok(q.get("SELECT 1 FROM bot_channels WHERE kind = 'signal'"));
  await until(async () => (await call("GET", `/bots/${botId}/channels`)).json.signal.online, "online");
});

test("the owner links with the code, then talks as the owner with typing and a reply", async () => {
  say(owner, "bonjour");
  await sent(OWNER, /Pour relier ce bot/);
  const code = (await call("GET", `/bots/${botId}/channels`)).json.signal.linkCode;
  say(owner, code);
  await sent(OWNER, /est relié à toi ici/);
  assert.equal((await call("GET", `/bots/${botId}/channels`)).json.signal.linked, true);
  assert.equal(choicesFor(bots.byId(botId)!).signal, true, "routine results can go to Signal");
  const n = seen.length;
  say(owner, "Réserve une salle pour jeudi");
  await until(() => seen.length > n, "turn ran");
  const typing = await until(() => calls.find((c) => c.method === "PUT" && c.path === `/v1/typing-indicator/${BOT}`), "typing");
  assert.equal(typing.body.recipient, OWNER);
  await sent(OWNER, /Entendu/);
  const row = rows.list(botId, bots.byId(botId)!.generation, 50).find((r) => r.body.kind === "message" && r.body.text === "Réserve une salle pour jeudi")!;
  assert.equal(row.body.kind === "message" && row.body.origin, undefined, "the owner's own words");
  // A receipt or a reaction is not a message.
  const k = seen.length;
  push({ source: OWNER, sourceNumber: OWNER, sourceUuid: OWNER_ACI, receiptMessage: { isRead: true, timestamps: [1] } });
  say(owner, "", { reaction: { emoji: "👍", targetSentTimestamp: 1 } });
  await new Promise((r) => setTimeout(r, 400));
  assert.equal(seen.length, k);
});

test("a long reply is split in messages of 2,000 characters at most", async () => {
  const before = sends(OWNER).length;
  say(owner, "Écris-moi un texte très long");
  await until(() => sends(OWNER).slice(before).filter((c) => /Paragraphe/.test(c.body.message ?? "")).length >= 3, "three parts");
  await new Promise((r) => setTimeout(r, 300));
  const parts = sends(OWNER).slice(before).filter((c) => /Paragraphe/.test(c.body.message ?? ""));
  for (const p of parts) assert.ok(p.body.message.length <= 2000, `part of ${p.body.message.length} characters`);
  assert.equal(parts.map((p) => p.body.message).join(" ").replace(/\s+/g, " ").length, LONG.length);
});

test("someone else: access code, approval by the owner, then a member's message answered to their number", async () => {
  say(lea, "Salut !");
  const m = await sent(LEA, /code de demande : [A-Z2-9]{8}/);
  const code = /([A-Z2-9]{8})/.exec(m.body.message)![1];
  const contact = (await call("GET", `/bots/${botId}/channels`)).json.contacts.find((c: any) => c.channel === "signal");
  assert.equal(contact.name, "Léa");
  assert.equal(contact.externalId, LEA);
  await call("POST", `/bots/${botId}/contacts/approve`, { code });
  await sent(LEA, /t'a accepté/);
  const n = seen.length;
  say(lea, "Tu peux me dire l'heure du rendez-vous ?");
  await until(() => seen.length > n, "member turn");
  assert.match(JSON.stringify(seen.at(-1)!.messages), /Message from Léa \(Signal\)/);
  await sent(LEA, /Entendu/);
  say(lea, "", { attachments: [{ id: "att-plan", contentType: "text/plain", filename: "plan.txt", size: 7 }] });
  await sent(LEA, /Seul le propriétaire peut envoyer des fichiers/);
  // Someone who hides their number writes with their ACI only: answered at that address.
  say({ uuid: SAM_ACI, name: "Sam" }, "Bonjour ?");
  await sent(SAM_ACI, /code de demande/);
  // A manual allow-list entry checks the Signal id format.
  assert.equal((await call("POST", `/bots/${botId}/contacts`, { channel: "signal", externalId: "0600000004" })).status, 400);
  assert.equal((await call("POST", `/bots/${botId}/contacts`, { channel: "signal", externalId: "+33600000004", name: "Nadia" })).status, 200);
});

test("an outside person's thread: none of the owner's tools or notes, a reply that quotes one waits for the owner (agent/outsiders.ts)", async () => {
  await checkOutsideChannel({ botId, seen, wire: () => calls, ask: () => say(lea, ASK) });
});

test("approvals: answered « oui » / « non » by the owner only, never by someone else, never a payment", async () => {
  const bot = bots.byId(botId)!;
  const a = approvals.create(bot.id, bot.userId, bot.generation, 1, "app_calendar__create", undefined, "d1");
  tell({ type: "waiting", bot, text: "Créer l'événement ?", approvalId: a.id, tool: "app_calendar__create" });
  await sent(OWNER, /Créer l'événement \?\nRéponds « oui » ou « non »/);
  say(lea, "oui");
  await new Promise((r) => setTimeout(r, 400));
  assert.equal(approvals.byId(a.id)!.status, "pending", "someone else's « oui » answers nothing");
  say(owner, "Non");
  await sent(OWNER, /❌ Refusé/);
  assert.notEqual(approvals.byId(a.id)!.status, "pending");
  assert.ok(q.get("SELECT 1 FROM audit WHERE text LIKE '%approval answered from Signal%'"));
  const pay = approvals.create(bot.id, bot.userId, bot.generation, 1, "card:pay", undefined, "d2");
  tell({ type: "waiting", bot, text: "Payer 20 € ?", approvalId: pay.id, tool: "card:pay" });
  await sent(OWNER, /Payer 20 € \?\n🔒 Réponds dans l'appli/);
  say(owner, "oui");
  await new Promise((r) => setTimeout(r, 400));
  assert.equal(approvals.byId(pay.id)!.status, "pending");
});

test("a group: an invitation waits for the owner; once turned on the bot joins, and only a mention reaches it", async () => {
  const g = await until(async () => (await call("GET", `/bots/${botId}/channels`)).json.groups.find((x: any) => x.channel === "signal"), "pending group (seen at start)");
  assert.equal(g.status, "pending");
  assert.equal(g.name, "Atelier");
  assert.ok(!calls.some((c) => c.path.endsWith("/join")), "not joined before the owner turns it on");
  await call("PATCH", `/bots/${botId}/channel-groups/${g.id}`, { status: "allowed" });
  await until(() => calls.find((c) => c.method === "POST" && c.path === `/v1/groups/${BOT}/${GROUP_ID}/join`), "joined once turned on");
  const n = seen.length;
  say(lea, "on parle entre nous", { groupInfo: { groupId: GROUP_INTERNAL, groupName: "Atelier", type: "DELIVER" } });
  await new Promise((r) => setTimeout(r, 400));
  assert.equal(seen.length, n, "not addressed: ignored");
  say(owner, "￼ quel temps demain ?", { groupInfo: { groupId: GROUP_INTERNAL, type: "DELIVER" }, mentions: [{ number: BOT, uuid: BOT_ACI, start: 0, length: 1 }] });
  await until(() => seen.length > n, "group turn");
  const r = await sent(GROUP_ID, /Entendu/);
  assert.ok(r.body.quote_timestamp > 0 && r.body.quote_author === OWNER, "quotes the message that called it");
  assert.ok(!sends(OWNER).some((c) => c.body.quote_timestamp), "the group's answer stays in the group");
});

test("« code before sensitive approvals »: a card it protects is not settled from Signal", async () => {
  await checkFloorOnChannel({ botId, wire: () => sends(OWNER), yes: () => say(owner, "oui") });
});

test("the owner's file reaches the library and leaves the service", async () => {
  say(owner, "", { attachments: [{ id: "att-plan", contentType: "text/plain", filename: "plan.txt", size: 7 }] });
  const row = await until(() => rows.list(botId, bots.byId(botId)!.generation, 150).find((r) => r.body.kind === "message" && r.body.role === "user" && r.body.attachments?.[0]?.name === "plan.txt"), "file row");
  assert.ok(row);
  await until(() => calls.find((c) => c.method === "DELETE" && c.path === "/v1/attachments/att-plan"), "attachment removed from the service");
});

test("json-rpc mode: messages arrive over the WebSocket; disconnect forgets the number", async () => {
  mode = "json-rpc";
  const r = await call("PUT", `/bots/${botId}/channels/signal`, { service: SERVICE, number: BOT });
  assert.equal(r.status, 200);
  await until(() => sockets.size > 0, "WebSocket open");
  const code = (await call("GET", `/bots/${botId}/channels`)).json.signal.linkCode;
  const before = sends(OWNER).length;
  say(owner, code);
  await until(() => sends(OWNER).slice(before).find((c) => /est relié à toi ici/.test(c.body.message)), "linked over the WebSocket");
  const d = await call("DELETE", `/bots/${botId}/channels/signal`);
  assert.equal(d.json.signal.connected, false);
  assert.equal(q.get("SELECT 1 FROM bot_channels WHERE kind = 'signal'"), undefined);
});
