import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { createServer, type IncomingMessage } from "node:http";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

// WhatsApp through Meta's official Cloud API only (docs/TELEPHONIE.md): the webhook's verify token and signature, the
// owner's messages and approval buttons, the access code for anyone else, STOP, the 24-hour window and the owner-only
// notification template. The Graph API is a local FAKE recording every request.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-wa-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.ALLOW_PRIVATE_FETCH = "1";
for (const k of ["OPENAI_API_KEY", "HOSTED_MODE", "PUBLIC_URL"]) delete process.env[k];

interface Seen { method: string; url: string; headers: IncomingMessage["headers"]; body: any }
const graphSeen: Seen[] = [];
const graph = createServer(async (req, res) => {
  const chunks: Buffer[] = [];
  for await (const ch of req) chunks.push(ch as Buffer);
  const raw = Buffer.concat(chunks).toString();
  graphSeen.push({ method: req.method!, url: req.url!, headers: req.headers, body: raw ? JSON.parse(raw) : null });
  res.setHeader("content-type", "application/json");
  if (req.url === "/555666") { res.end(JSON.stringify({ url: `http://127.0.0.1:${(graph.address() as { port: number }).port}/media/555666.ogg`, file_size: 4 })); return; }
  if (req.url === "/media/555666.ogg") { res.setHeader("content-type", "audio/ogg"); res.end("OggS"); return; }
  res.end(JSON.stringify({ messages: [{ id: `wamid.${graphSeen.length}` }] }));
});
await new Promise<void>((r) => graph.listen(0, "127.0.0.1", () => r()));
process.env.WHATSAPP_API_BASE = `http://127.0.0.1:${(graph.address() as { port: number }).port}`;
after(() => { graph.closeAllConnections(); graph.close(); });

const { api } = await import("../src/routes.js");
const { initComputer } = await import("../src/computer.js");
const { bots, rows, users } = await import("../src/store.js");
const { createSession, hashPassword, SESSION_COOKIE } = await import("../src/auth.js");
const { startTelephony } = await import("../src/telephony/index.js");
const { telephonyTools, telephonyOffered } = await import("../src/telephony/tools.js");
const { sendWhatsApp } = await import("../src/telephony/whatsapp.js");
const { voiceTextDeps } = await import("../src/telegramvoice.js");
const { access } = await import("../src/channelaccess.js");
await initComputer();
startTelephony();

const lea = users.create("lea-wa@example.com", "Léa", hashPassword("password123"), "fr");
const max = users.create("max-wa@example.com", "Max", hashPassword("password123"), "en");
const cookieOf = (id: string) => `${SESSION_COOKIE}=${createSession(id).token}`;
const leaCookie = cookieOf(lea.id), maxCookie = cookieOf(max.id);
async function call(method: string, url: string, body?: unknown, as = leaCookie) {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", cookie: as }, body: body === undefined || method === "GET" ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let json: any = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, json, text };
}
const SECRET = "0123456789abcdef0123456789abcdef";
const OWNER = "33600000001";
let botId = "", hookPath = "", verify = "";
const settle = () => new Promise((r) => setTimeout(r, 300)); // Meta gets its 200 first; the message is handled right after
async function inbound(messages: unknown[], contacts: unknown[] = [], secret = SECRET) {
  const raw = JSON.stringify({ object: "whatsapp_business_account", entry: [{ id: "WABA", changes: [{ field: "messages", value: { messaging_product: "whatsapp", contacts, messages } }] }] });
  const sig = `sha256=${createHmac("sha256", secret).update(raw).digest("hex")}`;
  const res = await api.request(hookPath, { method: "POST", headers: { "content-type": "application/json", "x-hub-signature-256": sig }, body: raw });
  await settle();
  return res.status;
}
const sent = () => graphSeen.filter((s) => s.method === "POST" && s.url === "/123456789/messages");

test("connect: secrets checked and never sent back; a webhook address and verify token per account", async () => {
  botId = (await call("POST", "/bots", { name: "Juno" })).json.bot.id;
  assert.match((await call("PUT", "/telephony/whatsapp", { phoneNumberId: "123456789", token: "EAAB-token" })).json.error, /clé secrète|app secret/);
  const maxBot = (await call("POST", "/bots", { name: "Nox" }, maxCookie)).json.bot.id;
  assert.equal((await call("PUT", "/telephony/whatsapp", { phoneNumberId: "123456789", token: "EAAB-token", appSecret: SECRET, botId: maxBot })).status, 404, "only one's own bot");
  const r = await call("PUT", "/telephony/whatsapp", { phoneNumberId: "123456789", token: "EAAB-token", appSecret: SECRET, botId, ownerNumber: "+33 6 00 00 00 01", templateName: "sklubot_notification", templateLang: "fr" });
  assert.equal(r.status, 200, r.text);
  assert.ok(!r.text.includes("EAAB-token") && !r.text.includes(SECRET), "secrets never sent back");
  const wa = r.json.whatsapp;
  assert.match(wa.webhookUrl, /^http:\/\/localhost:8787\/api\/telephony\/whatsapp\/[0-9a-f]{24}$/);
  hookPath = wa.webhookUrl.replace("http://localhost:8787/api", "");
  verify = wa.verifyToken;
  assert.equal(wa.ownerNumber, "+33600000001");
  assert.ok(telephonyOffered(botId, lea.id, "whatsapp_send"));
  assert.equal((await call("GET", "/telephony", undefined, maxCookie)).json.whatsapp.connected, false);
});

test("Meta's subscription check: the challenge only with the right verify token", async () => {
  const ok = await api.request(`${hookPath}?hub.mode=subscribe&hub.verify_token=${encodeURIComponent(verify)}&hub.challenge=4242`);
  assert.equal(ok.status, 200);
  assert.equal(await ok.text(), "4242");
  assert.equal((await api.request(`${hookPath}?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=4242`)).status, 403);
});

test("a POST without Meta's signature is refused; nothing reaches the bot", async () => {
  const b = bots.byId(botId)!;
  const before = rows.list(b.id, b.generation).length;
  assert.equal(await inbound([{ from: OWNER, id: "w1", type: "text", text: { body: "Salut" } }], [], "another-secret-another-secret-00"), 401);
  assert.equal(rows.list(b.id, b.generation).length, before);
});

test("the owner's text reaches the bot as theirs; a command is answered by the server inside the 24-hour window", async () => {
  assert.equal(await inbound([{ from: OWNER, id: "w2", type: "text", text: { body: "Prépare le devis Martin" } }], [{ wa_id: OWNER, profile: { name: "Léa" } }]), 200);
  const b = bots.byId(botId)!;
  const mine = rows.list(b.id, b.generation).map((r: any) => r.body).find((x: any) => x.kind === "message" && x.role === "user" && x.text === "Prépare le devis Martin");
  assert.ok(mine, "posted in the main chat as the owner's own message");
  assert.equal(mine.origin, undefined, "the owner's words, not an outside person's");
  const n = sent().length;
  await inbound([{ from: OWNER, id: "w3", type: "text", text: { body: "!etat" } }]);
  const reply = sent().slice(n)[0];
  assert.ok(reply, "a reply went out");
  assert.equal(reply.body.to, OWNER);
  assert.equal(reply.body.type, "text");
  assert.match(reply.body.text.body, /Juno/);
  assert.equal(reply.headers.authorization, "Bearer EAAB-token");
});

test("the owner's voice note is written out with the account's speech-to-text", async () => {
  voiceTextDeps.stt = () => async () => "Rappelle le plombier demain";
  voiceTextDeps.decode = async () => Buffer.alloc(64);
  await inbound([{ from: OWNER, id: "w4", type: "audio", audio: { id: "555666", mime_type: "audio/ogg; codecs=opus", voice: true } }]);
  const b = bots.byId(botId)!;
  const msg = rows.list(b.id, b.generation).map((r: any) => r.body).find((x: any) => x.kind === "message" && /Rappelle le plombier/.test(x.text ?? ""));
  assert.ok(msg, "the transcript is the message");
  assert.equal(msg.attachments?.length, 1, "the recording stays attached");
});

test("approval buttons: « Oui » / « Non » as interactive reply buttons; a press answers it (never a private one)", async () => {
  const { approvals } = await import("../src/store.js");
  const b = bots.byId(botId)!;
  const id = "apr_wa1";
  const row = rows.append(b, { kind: "card", card: { type: "approval", approvalId: id, tool: "routine_create", title: "Créer la routine", status: "pending" } } as any, 0);
  approvals.create(b.id, lea.id, b.generation, row.seq, "routine_create", id);
  const { tell } = await import("../src/agent/loop.js");
  const n = sent().length;
  tell({ type: "waiting", bot: b, text: "Créer la routine ?", approvalId: id, tool: "routine_create" });
  await settle();
  const ask = sent().slice(n)[0];
  assert.equal(ask.body.type, "interactive");
  assert.deepEqual(ask.body.interactive.action.buttons.map((x: any) => x.reply), [{ id: `apr:allow:${id}`, title: "✅ Oui" }, { id: `apr:deny:${id}`, title: "❌ Non" }]);
  // Someone else pressing a forged button: not the owner, nothing happens to the approval.
  await inbound([{ from: "33677777777", id: "w5", type: "interactive", interactive: { type: "button_reply", button_reply: { id: `apr:allow:${id}`, title: "Oui" } } }]);
  assert.equal(approvals.byId(id)!.status, "pending");
  await inbound([{ from: OWNER, id: "w6", type: "interactive", interactive: { type: "button_reply", button_reply: { id: `apr:deny:${id}`, title: "Non" } } }]);
  assert.notEqual(approvals.byId(id)!.status, "pending", "answered by the owner's button");
});

test("anyone else gets an access code; STOP is honoured; a bot never starts a conversation", async () => {
  const n = sent().length;
  await inbound([{ from: "33688888888", id: "w7", type: "text", text: { body: "Bonjour, vous êtes ouverts ?" } }], [{ wa_id: "33688888888", profile: { name: "Paul" } }]);
  const code = sent().slice(n)[0];
  assert.equal(code.body.to, "33688888888");
  assert.match(code.body.text.body, /code/);
  assert.equal(access.list(botId).find((c: any) => c.externalId === "33688888888")?.name, "Paul");
  const wa = telephonyTools.find((t) => t.spec.name === "whatsapp_send")!;
  const ctx = { bot: bots.byId(botId)!, user: users.byId(lea.id)!, depth: 0, signal: new AbortController().signal, thread: 0 } as any;
  assert.match(String((await wa.run({ to: "+33688888888", text: "Oui" }, ctx)).content), /approved/, "not approved yet: no reply from the bot");
  assert.match(String((await wa.run({ to: "+33699999990", text: "Promo" }, ctx)).content), /start the conversation/);
  assert.equal(wa.gate!({ to: "+33688888888", text: "x" }, { botId, tainted: false })!.strict, true);
  await inbound([{ from: "33688888888", id: "w8", type: "text", text: { body: "STOP" } }]);
  await assert.rejects(sendWhatsApp(lea.id, botId, "33688888888", { type: "text", text: "Encore ?" }), /STOP/);
});

test("outside the 24-hour window: free text refused; the owner gets the approved template; nobody else does", async () => {
  await assert.rejects(sendWhatsApp(lea.id, botId, "33611111111", { type: "text", text: "Bonjour" }), /24 hours/);
  await assert.rejects(sendWhatsApp(lea.id, botId, "33611111111", { type: "template", param: "x" }), /Only your own number/);
  const n = sent().length;
  await sendWhatsApp(lea.id, botId, OWNER, { type: "template", param: "Juno attend ton accord" });
  const t = sent().slice(n)[0];
  assert.deepEqual(t.body.template, { name: "sklubot_notification", language: { code: "fr" }, components: [{ type: "body", parameters: [{ type: "text", text: "Juno attend ton accord" }] }] });
});
