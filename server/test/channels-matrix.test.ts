import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { createServer, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

// matrix.ts: Matrix over the Client-Server API against a fake homeserver (no real network): whoami checks the token,
// a long-poll sync brings invitations and messages; the bot joins a direct-chat invitation, the owner links with the
// code and talks as the owner ("typing…", the reply in their room); someone else gets an access code and, once approved,
// talks as a member; approvals are answered « oui » / « non » by the owner only; an encrypted message gets one plain
// answer per room; a long reply is split; a group room waits for the owner; the token never comes back from the API.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-channels-matrix-"));
process.env.SESSION_SECRET = "channels-matrix-secret-channels-matrix";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.DEFAULT_MODEL = "script:script-1";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
process.env.ALLOW_PRIVATE_FETCH = "1";
process.env.CHANNEL_RETRY_MS = "50";
process.env.MATRIX_SYNC_TIMEOUT_MS = "200";
for (const k of ["ALLOWED_EMAILS", "SETUP_CODE", "SKLUBOT_SETUP_CODE", "HOSTED_MODE", "DATA_KEYS", "DATA_KEY"]) delete process.env[k];

const TOKEN = "syt_fake_for_tests_" + "x".repeat(30);
const BOT = "@sklubot:hs.test";
const OWNER = "@owner:hs.test";
const LEA = "@lea:hs.test";
const calls: { method: string; path: string; auth: string; body: any }[] = [];
const members: Record<string, Record<string, { display_name?: string }>> = {
  "!dm:hs.test": { [BOT]: {}, [OWNER]: { display_name: "Owner" } },
  "!lea:hs.test": { [BOT]: {}, [LEA]: { display_name: "Léa" } },
  "!enc:hs.test": { [BOT]: {}, [OWNER]: {} },
  "!grp:hs.test": { [BOT]: {}, [OWNER]: {}, [LEA]: {}, "@sam:hs.test": {} },
};
// What the next sync answers carry, and the long polls waiting for something.
let queue: { join: Record<string, { timeline: { events: unknown[] } }>; invite: Record<string, unknown> } = { join: {}, invite: {} };
let waiting: ServerResponse[] = [];
let batch = 0;
const flush = (res: ServerResponse) => {
  const rooms = queue;
  queue = { join: {}, invite: {} };
  res.end(JSON.stringify({ next_batch: `s${++batch}`, rooms }));
};
let eventN = 0;
const push = (room: string, ev: Record<string, unknown>) => {
  (queue.join[room] ??= { timeline: { events: [] } }).timeline.events.push({ event_id: `$in${++eventN}`, origin_server_ts: Date.now(), ...ev });
  for (const res of waiting.splice(0)) flush(res);
};
const invite = (room: string, inviter: string, direct: boolean) => {
  queue.invite[room] = { invite_state: { events: [
    { type: "m.room.name", state_key: "", sender: inviter, content: { name: "Salon test" } },
    { type: "m.room.member", state_key: BOT, sender: inviter, content: { membership: "invite", ...(direct ? { is_direct: true } : {}) } },
  ] } };
  for (const res of waiting.splice(0)) flush(res);
};

const local = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://x");
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const raw = Buffer.concat(chunks);
  res.setHeader("content-type", "application/json");
  const auth = String(req.headers.authorization ?? "");
  const p = decodeURIComponent(url.pathname);
  let body: any = {};
  try { body = String(req.headers["content-type"]).includes("json") ? JSON.parse(raw.toString("utf8") || "{}") : { bytes: raw.length, type: req.headers["content-type"] }; } catch { body = {}; }
  calls.push({ method: req.method ?? "", path: p + url.search, auth, body });
  if (auth !== `Bearer ${TOKEN}`) { res.statusCode = 401; res.end(JSON.stringify({ errcode: "M_UNKNOWN_TOKEN", error: "Unrecognised access token." })); return; }
  if (p === "/_matrix/client/v3/account/whoami") return res.end(JSON.stringify({ user_id: BOT, device_id: "DEV1" }));
  if (p === "/_matrix/client/v3/sync") {
    assert.ok(url.searchParams.get("filter")?.startsWith("{"), "inline filter");
    if (!url.searchParams.get("since") || Object.keys(queue.join).length || Object.keys(queue.invite).length) return flush(res);
    waiting.push(res);
    setTimeout(() => { const i = waiting.indexOf(res); if (i >= 0) { waiting.splice(i, 1); flush(res); } }, 150);
    return;
  }
  if (p.startsWith("/_matrix/client/v3/join/")) return res.end(JSON.stringify({ room_id: p.split("/").pop() }));
  if (/\/send\/m\.room\.message\//.test(p)) return res.end(JSON.stringify({ event_id: `$out${calls.length}` }));
  if (/\/typing\//.test(p)) return res.end("{}");
  const jm = /^\/_matrix\/client\/v3\/rooms\/([^/]+)\/joined_members$/.exec(p);
  if (jm) return res.end(JSON.stringify({ joined: members[jm[1]] ?? {} }));
  if (/\/state\/m\.room\.name\/?$/.test(p)) return res.end(JSON.stringify({ name: "Atelier" }));
  if (p === "/_matrix/media/v3/upload") return res.end(JSON.stringify({ content_uri: "mxc://hs.test/up1" }));
  if (p === "/_matrix/client/v1/media/download/hs.test/plan") { res.setHeader("content-type", "text/plain"); res.end("le plan"); return; }
  res.statusCode = 404;
  res.end(JSON.stringify({ errcode: "M_NOT_FOUND", error: "no" }));
});
await new Promise<void>((r) => local.listen(0, "127.0.0.1", () => r()));
const port = (local.address() as { port: number }).port;
process.env.MATRIX_API_URL = `http://127.0.0.1:${port}`;

const { registerProvider } = await import("../src/llm/index.js");
const { checkOutsideChannel, outsideAnswer, ASK } = await import("./outside-checks.js");
const { checkFloorOnChannel } = await import("./floor-channel-checks.js");
const { api } = await import("../src/routes.js");
const { q } = await import("../src/db.js");
const { channels } = await import("../src/channelroutes.js");
const { tell } = await import("../src/agent/loop.js");
const { bots, approvals, rows } = await import("../src/store.js");
import type { TurnRequest, TurnResult } from "../src/llm/types.js";

const LONG = "Paragraphe. ".repeat(2200).trim(); // ~26,000 characters: three Matrix messages
const seen: TurnRequest[] = [];
registerProvider({
  id: "script", label: "Scripted", models: ["script-1"], available: () => true,
  async runTurn(req: TurnRequest): Promise<TurnResult> {
    seen.push(req);
    const text = JSON.stringify(req.messages.at(-1)).includes("très long") ? LONG : outsideAnswer(req) ?? "Entendu.";
    return { content: [{ type: "text", text }], stopReason: "end", model: "script-1", usage: { inputTokens: 1, outputTokens: 1, cachedTokens: 0 } };
  },
});
const cookies: Record<string, string> = {};
async function call(method: string, url: string, body?: unknown) {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", cookie: cookies.a ?? "" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = res.headers.get("set-cookie");
  if (set) cookies.a = set.split(";")[0];
  const text = await res.text();
  let json: any = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, json, text };
}
async function until<T>(fn: () => T | Promise<T>, what: string, ms = 8000): Promise<NonNullable<T>> {
  const end = Date.now() + ms;
  for (;;) { const v = await fn(); if (v) return v as NonNullable<T>; if (Date.now() > end) throw new Error(`timed out waiting for ${what}`); await new Promise((r) => setTimeout(r, 25)); }
}
after(() => { channels.stopAll(); for (const r of waiting) r.end("{}"); local.closeAllConnections(); local.close(); });

const sends = (room: string) => calls.filter((c) => c.method === "PUT" && c.path.startsWith(`/_matrix/client/v3/rooms/${room}/send/m.room.message/`));
const sent = (room: string, re: RegExp) => until(() => sends(room).find((c) => re.test(c.body.body ?? "")), `message to ${room} matching ${re}`);
const say = (room: string, sender: string, body: string, extra: Record<string, unknown> = {}) => push(room, { type: "m.room.message", sender, content: { msgtype: "m.text", body, ...extra } });

channels.start();
await call("POST", "/auth/signup", { email: "owner@example.com", name: "Owner", password: "password-123", locale: "fr" });
const botId = (await call("GET", "/bots")).json.bots[0].id;

test("connect: the token is checked with whoami and sealed, never returned; the sync starts", async () => {
  assert.equal((await call("PUT", `/bots/${botId}/channels/matrix`, { homeserver: "https://hs.test", token: "court" })).status, 400);
  assert.match((await call("PUT", `/bots/${botId}/channels/matrix`, { homeserver: "", token: TOKEN })).json.error, /adresse du serveur d'accueil/);
  const bad = await call("PUT", `/bots/${botId}/channels/matrix`, { homeserver: "https://hs.test", token: "syt_wrong_" + "y".repeat(30) });
  assert.equal(bad.status, 400);
  assert.match(bad.json.error, /^Le serveur d'accueil refuse ce jeton d'accès \(M_UNKNOWN_TOKEN/);
  const ok = await call("PUT", `/bots/${botId}/channels/matrix`, { homeserver: "https://hs.test", token: TOKEN });
  assert.equal(ok.status, 200);
  assert.equal(ok.json.matrix.connected, true);
  assert.equal(ok.json.matrix.botUser, BOT);
  assert.equal(ok.json.matrix.homeserver, "https://hs.test");
  assert.match(ok.json.matrix.linkCode, /^[A-Z2-9]{8}$/);
  assert.ok(!ok.text.includes(TOKEN), "the token is never in an answer");
  assert.ok(!q.get<{ secret_enc: string }>("SELECT secret_enc FROM bot_channels WHERE kind = 'matrix'")!.secret_enc.includes("syt_fake"), "sealed");
  assert.ok(calls.some((c) => c.path === "/_matrix/client/v3/account/whoami" && c.auth === `Bearer ${TOKEN}`));
  await until(async () => (await call("GET", `/bots/${botId}/channels`)).json.matrix.online, "online");
  const all = await call("GET", `/bots/${botId}/channels`);
  assert.ok(!all.text.includes(TOKEN));
});

test("a direct-chat invitation is joined; the owner links with the code, then talks as the owner with typing and a reply", async () => {
  invite("!dm:hs.test", OWNER, true);
  await until(() => calls.find((c) => c.method === "POST" && c.path === "/_matrix/client/v3/join/!dm:hs.test"), "join");
  const code = (await call("GET", `/bots/${botId}/channels`)).json.matrix.linkCode;
  say("!dm:hs.test", OWNER, "bonjour");
  await sent("!dm:hs.test", /Pour relier ce bot/);
  say("!dm:hs.test", OWNER, code);
  await sent("!dm:hs.test", /est relié à toi ici/);
  assert.equal((await call("GET", `/bots/${botId}/channels`)).json.matrix.linked, true);
  const n = seen.length;
  say("!dm:hs.test", OWNER, "Réserve une salle pour jeudi");
  await until(() => seen.length > n, "turn ran");
  const typing = await until(() => calls.find((c) => c.method === "PUT" && c.path === `/_matrix/client/v3/rooms/!dm:hs.test/typing/${BOT}`), "typing");
  assert.equal(typing.body.typing, true);
  const reply = await sent("!dm:hs.test", /Entendu/);
  assert.equal(reply.body.msgtype, "m.text");
  assert.deepEqual(reply.body["m.mentions"], {}, "pings nobody");
  const row = rows.list(botId, bots.byId(botId)!.generation, 50).find((r) => r.body.kind === "message" && r.body.text === "Réserve une salle pour jeudi")!;
  assert.equal(row.body.kind === "message" && row.body.origin, undefined, "the owner's own words");
  // m.notice is never answered automatically (no loops between bots).
  const k = seen.length;
  push("!dm:hs.test", { type: "m.room.message", sender: OWNER, content: { msgtype: "m.notice", body: "bip" } });
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(seen.length, k);
});

test("a long reply is split under the Matrix event size", async () => {
  const before = sends("!dm:hs.test").length;
  say("!dm:hs.test", OWNER, "Écris-moi un texte très long");
  await until(() => sends("!dm:hs.test").slice(before).filter((c) => /Paragraphe/.test(c.body.body ?? "")).length >= 3, "three parts");
  const parts = sends("!dm:hs.test").slice(before).filter((c) => /Paragraphe/.test(c.body.body ?? ""));
  for (const p of parts) assert.ok(p.body.body.length <= 12_000, `part of ${p.body.body.length} characters`);
  assert.equal(parts.map((p) => p.body.body).join(" ").replace(/\s+/g, " ").length, LONG.length);
});

test("someone else: access code, approval by the owner, then a member's message answered in their own room", async () => {
  invite("!lea:hs.test", LEA, true);
  await until(() => calls.find((c) => c.method === "POST" && c.path === "/_matrix/client/v3/join/!lea:hs.test"), "join Léa's room");
  say("!lea:hs.test", LEA, "Salut !");
  const m = await sent("!lea:hs.test", /code de demande : [A-Z2-9]{8}/);
  assert.equal(m.body.msgtype, "m.notice");
  const code = /([A-Z2-9]{8})/.exec(m.body.body)![1];
  assert.equal((await call("GET", `/bots/${botId}/channels`)).json.contacts.find((c: any) => c.channel === "matrix").name, "Léa");
  await call("POST", `/bots/${botId}/contacts/approve`, { code });
  await sent("!lea:hs.test", /t'a accepté/);
  const n = seen.length;
  say("!lea:hs.test", LEA, "Tu peux me dire l'heure du rendez-vous ?");
  await until(() => seen.length > n, "member turn");
  assert.match(JSON.stringify(seen.at(-1)!.messages), /Message from Léa \(Matrix\)/);
  await sent("!lea:hs.test", /Entendu/);
  push("!lea:hs.test", { type: "m.room.message", sender: LEA, content: { msgtype: "m.file", body: "plan.txt", url: "mxc://hs.test/plan", info: { size: 7 } } });
  await sent("!lea:hs.test", /Seul le propriétaire peut envoyer des fichiers/);
  // A manual allow-list entry checks the Matrix id format.
  assert.equal((await call("POST", `/bots/${botId}/contacts`, { channel: "matrix", externalId: "pas-un-id" })).status, 400);
  assert.equal((await call("POST", `/bots/${botId}/contacts`, { channel: "matrix", externalId: "@sam:hs.test", name: "Sam" })).status, 200);
});

test("an outside person's thread: none of the owner's tools or notes, a reply that quotes one waits for the owner (agent/outsiders.ts)", async () => {
  await checkOutsideChannel({ botId, seen, wire: () => calls, ask: () => say("!lea:hs.test", LEA, ASK) });
});

test("approvals: answered « oui » / « non » by the owner only, never by someone else", async () => {
  const bot = bots.byId(botId)!;
  const a = approvals.create(bot.id, bot.userId, bot.generation, 1, "app_calendar__create", undefined, "d1");
  tell({ type: "waiting", bot, text: "Créer l'événement ?", approvalId: a.id, tool: "app_calendar__create" });
  await sent("!dm:hs.test", /Créer l'événement \?\nRéponds « oui » ou « non »/);
  say("!lea:hs.test", LEA, "oui");
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(approvals.byId(a.id)!.status, "pending", "someone else's « oui » answers nothing");
  say("!dm:hs.test", OWNER, "Non");
  await sent("!dm:hs.test", /❌ Refusé/);
  assert.notEqual(approvals.byId(a.id)!.status, "pending");
  assert.ok(q.get("SELECT 1 FROM audit WHERE text LIKE '%approval answered from Matrix%'"));
  // A payment is never answered from Matrix.
  const pay = approvals.create(bot.id, bot.userId, bot.generation, 1, "card:pay", undefined, "d2");
  tell({ type: "waiting", bot, text: "Payer 20 € ?", approvalId: pay.id, tool: "card:pay" });
  await sent("!dm:hs.test", /Payer 20 € \?\n🔒 Réponds dans l'appli/);
  say("!dm:hs.test", OWNER, "oui");
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(approvals.byId(pay.id)!.status, "pending");
});

test("an encrypted message gets one plain answer per room", async () => {
  push("!enc:hs.test", { type: "m.room.encrypted", sender: OWNER, content: { algorithm: "m.megolm.v1.aes-sha2", ciphertext: "xx" } });
  const m = await sent("!enc:hs.test", /chiffré de bout en bout.*sans chiffrement/s);
  assert.equal(m.body.msgtype, "m.notice");
  push("!enc:hs.test", { type: "m.room.encrypted", sender: OWNER, content: { algorithm: "m.megolm.v1.aes-sha2", ciphertext: "yy" } });
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(sends("!enc:hs.test").length, 1);
});

test("a group room: an invitation from someone else waits for the owner; once turned on, only a mention reaches the bot", async () => {
  invite("!grp:hs.test", LEA, false);
  const g = await until(async () => (await call("GET", `/bots/${botId}/channels`)).json.groups.find((x: any) => x.channel === "matrix"), "pending group");
  assert.equal(g.status, "pending");
  assert.ok(!calls.some((c) => c.path === "/_matrix/client/v3/join/!grp:hs.test"), "not joined before the owner turns it on");
  await call("PATCH", `/bots/${botId}/channel-groups/${g.id}`, { status: "allowed" });
  await until(() => calls.find((c) => c.path === "/_matrix/client/v3/join/!grp:hs.test"), "joined once turned on");
  const n = seen.length;
  say("!grp:hs.test", LEA, "on parle entre nous");
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(seen.length, n, "not addressed: ignored");
  say("!grp:hs.test", OWNER, `${BOT} quel temps demain ?`, { "m.mentions": { user_ids: [BOT] } });
  await until(() => seen.length > n, "group turn");
  const r = await sent("!grp:hs.test", /Entendu/);
  assert.ok(r.body["m.relates_to"]?.["m.in_reply_to"]?.event_id, "answers the message that called it");
});

test("« code before sensitive approvals »: a card it protects is not settled from Matrix", async () => {
  await checkFloorOnChannel({ botId, wire: () => calls, yes: () => say("!dm:hs.test", OWNER, "oui") });
});

test("the owner's file reaches the library; disconnect forgets the token", async () => {
  push("!dm:hs.test", { type: "m.room.message", sender: OWNER, content: { msgtype: "m.file", body: "plan.txt", filename: "plan.txt", url: "mxc://hs.test/plan", info: { size: 7, mimetype: "text/plain" } } });
  const row = await until(() => rows.list(botId, bots.byId(botId)!.generation, 120).find((r) => r.body.kind === "message" && r.body.role === "user" && r.body.attachments?.[0]?.name === "plan.txt"), "file row");
  assert.ok(row);
  assert.ok(calls.some((c) => c.path === "/_matrix/client/v1/media/download/hs.test/plan" && c.auth === `Bearer ${TOKEN}`), "authenticated media download");
  const r = await call("DELETE", `/bots/${botId}/channels/matrix`);
  assert.equal(r.json.matrix.connected, false);
  assert.equal(q.get("SELECT 1 FROM bot_channels WHERE kind = 'matrix'"), undefined);
});
