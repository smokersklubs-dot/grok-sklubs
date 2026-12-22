import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

// imessage.ts: iMessage through the owner's BlueBubbles service, against a FAKE service on 127.0.0.1
// (no real network, no Mac, no Apple ID). The address is private and the first account is the server
// operator, so the narrow private-origin exception applies (same as Signal's test). Ping checks the
// password; polling /api/v1/message brings messages (first pass seeds only, no history replay); the
// owner links with the code and talks as the owner; someone else gets an access code and, once approved,
// talks as a member; the owner's photo reaches the library; a group that is not turned on gets the lock
// notice; disconnect removes the sealed password.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-channels-imessage-"));
process.env.SESSION_SECRET = "channels-imessage-secret-channels-im";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.DEFAULT_MODEL = "script:script-1";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
process.env.CHANNEL_RETRY_MS = "50";
process.env.IMESSAGE_POLL_S = "1";
for (const k of ["ALLOWED_EMAILS", "SETUP_CODE", "SKLUBOT_SETUP_CODE", "HOSTED_MODE", "DATA_KEYS", "DATA_KEY", "ALLOW_PRIVATE_FETCH"]) delete process.env[k];

const PASSWORD = "bb-test-password";
const OWNER_ADDR = "+33600000002";
const LEA_ADDR = "lea@icloud.example";
const DM_GUID = `any;-;${OWNER_ADDR}`;
const LEA_DM_GUID = `any;-;${LEA_ADDR}`;
const GROUP_GUID = "any;+;chat999";

interface SentText { chatGuid: string; message: string }
const sentTexts: SentText[] = [];
const calls: string[] = [];
let queue: any[] = [];
let ts = 1_700_000_000_000;
let outSeq = 0;

const service = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://x");
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const raw = Buffer.concat(chunks).toString("utf8");
  let body: any = {};
  try { body = raw ? JSON.parse(raw) : {}; } catch { body = {}; }
  const p = url.pathname;
  calls.push(`${req.method} ${p}`);
  res.setHeader("content-type", "application/json");
  const json = (status: number, v: unknown) => { res.statusCode = status; res.end(JSON.stringify(v)); };
  if (url.searchParams.get("password") !== PASSWORD) return json(401, { status: 401, message: "Invalid password" });
  if (p === "/api/v1/ping") return json(200, { status: 200, message: "Ping received!", data: "pong" });
  if (p === "/api/v1/message" && req.method === "GET") {
    const list = [...queue].sort((a, b) => b.dateCreated - a.dateCreated);
    queue = [];
    return json(200, { status: 200, message: "Success", data: list });
  }
  if (p === "/api/v1/message/text" && req.method === "POST") {
    sentTexts.push({ chatGuid: String(body.chatGuid ?? ""), message: String(body.message ?? body.text ?? "") });
    return json(200, { status: 200, message: "Message sent!", data: { guid: `out-${++outSeq}`, text: body.message, isFromMe: true, dateCreated: ++ts } });
  }
  if (p === "/api/v1/message/attachment" && req.method === "POST") {
    sentTexts.push({ chatGuid: "(attachment)", message: `(multipart ${raw.length} bytes)` });
    return json(200, { status: 200, message: "Message sent!", data: { guid: `out-att-${++outSeq}`, isFromMe: true, dateCreated: ++ts } });
  }
  if (p.startsWith("/api/v1/attachment/") && p.endsWith("/download")) {
    res.setHeader("content-type", "image/png");
    return res.end(Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]));
  }
  if (p.includes("/typing")) return json(200, { status: 200, message: "Success", data: {} });
  return json(404, { status: 404, message: "not found" });
});
await new Promise<void>((r) => service.listen(0, "127.0.0.1", () => r()));
const SERVICE = `http://127.0.0.1:${(service.address() as { port: number }).port}`;

const dm = (fromAddr: string, chatGuid: string, text: string, extra: Record<string, unknown> = {}) => ({
  guid: `in-${++ts}`,
  text, isFromMe: false, dateCreated: ts,
  handle: { address: fromAddr, service: "iMessage" },
  chats: [{ guid: chatGuid, chatIdentifier: fromAddr, displayName: "", participants: [{ address: fromAddr, service: "iMessage" }] }],
  attachments: [], ...extra,
});
const push = (msg: any) => { queue.push({ ...msg, dateCreated: ++ts }); };

const { registerProvider } = await import("../src/llm/index.js");
const { checkOutsideChannel, outsideAnswer, ASK } = await import("./outside-checks.js");
const { checkFloorOnChannel } = await import("./floor-channel-checks.js");
const { api } = await import("../src/routes.js");
const { q } = await import("../src/db.js");
const { channels } = await import("../src/channelroutes.js");
import type { TurnRequest, TurnResult } from "../src/llm/types.js";

const seen: TurnRequest[] = [];
registerProvider({
  id: "script", label: "Scripted", models: ["script-1"], available: () => true,
  async runTurn(req: TurnRequest): Promise<TurnResult> {
    seen.push(req);
    return { content: [{ type: "text", text: outsideAnswer(req) ?? "Entendu." }], stopReason: "end", model: "script-1", usage: { inputTokens: 1, outputTokens: 1, cachedTokens: 0 } };
  },
});

const jars: Record<string, string> = {};
async function call(method: string, url: string, body?: unknown, jar = "a") {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", cookie: jars[jar] ?? "" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = res.headers.get("set-cookie");
  if (set) jars[jar] = set.split(";")[0];
  const text = await res.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, json, text };
}
async function until(fn: () => boolean, what: string, ms = 10000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (fn()) return;
    await new Promise((r) => setTimeout(r, 80));
  }
  assert.fail(`timeout waiting for ${what}`);
}
const textsTo = (guid: string) => sentTexts.filter((x) => x.chatGuid === guid).map((x) => x.message);

let botId = "";
const im = async () => (await call("GET", `/bots/${botId}/channels`)).json.imessage;

test("setup: owner, bot, channels started, iMessage initially disconnected", async () => {
  channels.start();
  const su = await call("POST", "/auth/signup", { email: "owner@im.example", name: "Owner", password: "password-123", locale: "fr", acceptTerms: true });
  assert.ok(su.json?.user?.id, su.text);
  botId = (await call("POST", "/bots", { name: "Bot IM" })).json.bot.id;
  assert.equal((await im()).connected, false);
});

test("connect checks the service password (wrong refused), then polls online; the password is sealed, never shown", async () => {
  const wrong = await call("PUT", `/bots/${botId}/channels/imessage`, { service: SERVICE, password: "wrong" });
  assert.equal(wrong.status, 400, wrong.text);
  assert.match(wrong.text, /BlueBubbles|bleu/i);
  const put = await call("PUT", `/bots/${botId}/channels/imessage`, { service: SERVICE, password: PASSWORD });
  assert.equal(put.status, 200, put.text);
  assert.equal(put.json.imessage.connected, true);
  assert.ok(!put.text.includes(PASSWORD), "the password never comes back out");
  let st = await im();
  for (let i = 0; i < 60 && !st.online; i++) { await new Promise((r) => setTimeout(r, 120)); st = await im(); }
  assert.equal(st.online, true, "the poll loop is online");
  assert.ok(st.linkCode, "a link code waits for the owner");
  (globalThis as any).__linkCode = st.linkCode;
  const row = q.get<{ secret_enc: string }>("SELECT secret_enc FROM bot_channels WHERE bot_id = ? AND kind = 'imessage'", botId)!;
  assert.ok(row && !row.secret_enc.includes(PASSWORD), "sealed at rest");
});

test("the owner links with the code, then talks as the owner and the reply comes back", async () => {
  push(dm(OWNER_ADDR, DM_GUID, (globalThis as any).__linkCode));
  await until(() => textsTo(DM_GUID).some((t) => t.includes("relié")), "owner linked reply");
  assert.equal((await im()).linked, true);
  push(dm(OWNER_ADDR, DM_GUID, "Bonjour iMessage"));
  await until(() => textsTo(DM_GUID).some((t) => t.includes("Entendu.")), "bot reply on iMessage");
});

test("a stranger gets an access code; approved, their reply comes back too", async () => {
  push(dm(LEA_ADDR, LEA_DM_GUID, "Coucou"));
  await until(() => textsTo(LEA_DM_GUID).some((t) => t.includes("code de demande")), "access code to the stranger");
  const pending = (await call("GET", `/bots/${botId}/channels`)).json.contacts.find((c: any) => c.externalId === LEA_ADDR);
  assert.ok(pending?.code);
  assert.equal((await call("POST", `/bots/${botId}/contacts/approve`, { code: pending.code })).status, 200);
  await until(() => textsTo(LEA_DM_GUID).some((t) => t.includes("accepté")), "approved notice");
  push(dm(LEA_ADDR, LEA_DM_GUID, "Merci !"));
  await until(() => textsTo(LEA_DM_GUID).some((t) => t.includes("Entendu.")), "approved person's reply");
});

test("an outside person's thread: none of the owner's tools or notes, a reply that quotes one waits for the owner (agent/outsiders.ts)", async () => {
  await checkOutsideChannel({ botId, seen, wire: () => sentTexts, ask: () => push(dm(LEA_ADDR, LEA_DM_GUID, ASK)) });
});

test("the owner's photo reaches the bot's library", async () => {
  const before = seen.length;
  push(dm(OWNER_ADDR, DM_GUID, "voici le plan", { attachments: [{ guid: "att-plan", transferName: "plan.png", mimeType: "image/png", totalBytes: 7 }] }));
  await until(() => seen.length > before, "turn with the photo");
  const last = JSON.stringify(seen.at(-1)?.messages.at(-1));
  assert.ok(last.includes("plan.png"), "the photo is attached to the owner's turn");
  assert.ok(q.get<{ n: number }>("SELECT COUNT(*) AS n FROM audit WHERE text LIKE '%iMessage file received (plan.png)%'")!.n >= 1);
});

test("a mention in a group that is not turned on gets the lock notice, in the group", async () => {
  push({
    guid: `in-group-${++ts}`, text: "Bot IM, tu es là ?", isFromMe: false, dateCreated: ts,
    handle: { address: LEA_ADDR, service: "iMessage" },
    chats: [{ guid: GROUP_GUID, chatIdentifier: "chat999", displayName: "Atelier", participants: [{ address: LEA_ADDR }, { address: OWNER_ADDR }] }],
    attachments: [],
  });
  await until(() => textsTo(GROUP_GUID).some((t) => t.includes("ne répond pas encore")), "group lock notice");
});

test("« code before sensitive approvals »: a card it protects is not settled from iMessage", async () => {
  await checkFloorOnChannel({ botId, wire: () => textsTo(DM_GUID), yes: () => push(dm(OWNER_ADDR, DM_GUID, "oui")) });
});

test("disconnect removes the sealed service password", async () => {
  const del = await call("DELETE", `/bots/${botId}/channels/imessage`);
  assert.equal(del.status, 200, del.text);
  assert.equal(del.json.imessage.connected, false);
  assert.equal(q.get("SELECT 1 FROM bot_channels WHERE bot_id = ? AND kind = 'imessage'", botId), undefined);
});

after(() => { service.close(); });
