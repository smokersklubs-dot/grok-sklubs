import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// whatsapp.ts: WhatsApp through a self-hosted linked device (Baileys), against a FAKE socket injected via
// the test seam — no real network, no real WhatsApp account, fake numbers only. Pairing shows a QR (SVG);
// the device opens; the owner links their WhatsApp with the code from the screen and talks as the owner;
// anyone else gets an access code and, once approved, talks as a member; the owner's file reaches the
// library; a mention in a group the owner has not turned on is answered with the lock notice; disconnect
// logs the device out and removes the sealed session.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-channels-whatsapp-"));
process.env.SESSION_SECRET = "channels-whatsapp-secret-channels-wa";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.DEFAULT_MODEL = "script:script-1";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
process.env.CHANNEL_RETRY_MS = "50";
for (const k of ["ALLOWED_EMAILS", "SETUP_CODE", "SKLUBOT_SETUP_CODE", "HOSTED_MODE", "DATA_KEYS", "DATA_KEY"]) delete process.env[k];

// Fake numbers only: never a real person's.
const BOT_NUM = "33600000001";
const BOT_JID = `${BOT_NUM}:4@s.whatsapp.net`;
const OWNER_JID = "33600000002@s.whatsapp.net";
const LEA_JID = "33600000003@s.whatsapp.net";
const GROUP_JID = "120363000001@g.us";

class FakeSock {
  user = { id: BOT_JID, name: "Bot" };
  sent: { jid: string; content: any }[] = [];
  presences: string[] = [];
  loggedOut = false;
  ended = false;
  #listeners = new Map<string, ((p: any) => void)[]>();
  #n = 0;
  ev = {
    on: (name: string, cb: (p: any) => void) => {
      const list = this.#listeners.get(name) ?? [];
      list.push(cb);
      this.#listeners.set(name, list);
    },
  };
  emit(name: string, payload: any) { for (const cb of this.#listeners.get(name) ?? []) cb(payload); }
  async sendMessage(jid: string, content: any) {
    this.sent.push({ jid, content });
    return { key: { id: `sent-${++this.#n}`, remoteJid: jid } };
  }
  async sendPresenceUpdate(type: string) { this.presences.push(type); }
  async groupMetadata() { return { subject: "Atelier" }; }
  async downloadMediaMessage() { return Buffer.from("le plan"); }
  async logout() { this.loggedOut = true; }
  end() { this.ended = true; }
}
const socks: FakeSock[] = [];

const { registerProvider } = await import("../src/llm/index.js");
const { checkOutsideChannel, outsideAnswer, ASK } = await import("./outside-checks.js");
const { checkFloorOnChannel } = await import("./floor-channel-checks.js");
const { api } = await import("../src/routes.js");
const { q } = await import("../src/db.js");
const { channels } = await import("../src/channelroutes.js");
const { _setWhatsappSocketFactoryForTest } = await import("../src/whatsapp.js");
import type { TurnRequest, TurnResult } from "../src/llm/types.js";

const seen: TurnRequest[] = [];
registerProvider({
  id: "script", label: "Scripted", models: ["script-1"], available: () => true,
  async runTurn(req: TurnRequest): Promise<TurnResult> {
    seen.push(req);
    return { content: [{ type: "text", text: outsideAnswer(req) ?? "Entendu." }], stopReason: "end", model: "script-1", usage: { inputTokens: 1, outputTokens: 1, cachedTokens: 0 } };
  },
});
_setWhatsappSocketFactoryForTest(async () => {
  const s = new FakeSock();
  socks.push(s);
  return s;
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
async function until(fn: () => boolean, what: string, ms = 8000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (fn()) return;
    await new Promise((r) => setTimeout(r, 60));
  }
  assert.fail(`timeout waiting for ${what}`);
}
const wa = async () => (await call("GET", `/bots/${botId}/channels`)).json.whatsapp;
const textsTo = (jid: string) => socks.flatMap((s) => s.sent).filter((x) => x.jid === jid && typeof x.content?.text === "string").map((x) => x.content.text as string);

let botId = "";
const dm = (fromJid: string, text: string, extra: Record<string, unknown> = {}, pushName = "") => ({
  key: { remoteJid: fromJid, fromMe: false, id: `in-${Math.random().toString(36).slice(2, 9)}` },
  pushName, message: { conversation: text, ...extra },
});

test("setup: owner, bot, channels started, WhatsApp initially disconnected", async () => {
  channels.start();
  const su = await call("POST", "/auth/signup", { email: "owner@wa.example", name: "Owner", password: "password-123", locale: "fr", acceptTerms: true });
  assert.ok(su.json?.user?.id, su.text);
  botId = (await call("POST", "/bots", { name: "Bot WA" })).json.bot.id;
  const st = await wa();
  assert.equal(st.connected, false);
  assert.equal(st.qrSvg, null);
});

test("connect opens a pairing session; the QR is shown as SVG; the device opening reports its number", async () => {
  const put = await call("PUT", `/bots/${botId}/channels/whatsapp`, {});
  assert.equal(put.status, 200, put.text);
  assert.equal(put.json.whatsapp.connected, true);
  assert.equal(socks.length, 1);
  socks[0].emit("connection.update", { qr: "2@fake-pairing-payload" });
  // Status is read through the API (info patch landed).
  let st = await wa();
  for (let i = 0; i < 50 && !(st.qrSvg?.includes("<svg")); i++) { await new Promise((r) => setTimeout(r, 100)); st = await wa(); }
  assert.ok(st.qrSvg?.includes("<svg"), "QR svg in status");
  socks[0].emit("connection.update", { connection: "open" });
  st = await wa();
  await until(() => st.online && st.number === BOT_NUM, "device online with its number");
  assert.equal(st.qrSvg, null, "QR gone once paired");
  assert.ok(st.linkCode, "a link code waits for the owner");
  (globalThis as any).__linkCode = st.linkCode;
});

test("the owner links with the code, then talks as the owner and the reply comes back on WhatsApp", async () => {
  const code = (globalThis as any).__linkCode as string;
  socks[0].emit("messages.upsert", { type: "notify", messages: [dm(OWNER_JID, code, {}, "Owner")] });
  await until(() => textsTo(OWNER_JID).some((t) => t.includes("relié")), "owner linked reply");
  const st = await wa();
  assert.equal(st.linked, true);
  socks[0].emit("messages.upsert", { type: "notify", messages: [dm(OWNER_JID, "Bonjour WhatsApp")] });
  await until(() => textsTo(OWNER_JID).some((t) => t.includes("Entendu.")), "bot reply on WhatsApp");
  const last = JSON.stringify(seen.at(-1)?.messages.at(-1));
  assert.ok(last.includes("Bonjour WhatsApp"), "the owner's words reached the bot as the owner");
});

test("a stranger gets an access code; approved, their reply comes back on WhatsApp too", async () => {
  socks[0].emit("messages.upsert", { type: "notify", messages: [dm(LEA_JID, "Coucou", {}, "Léa")] });
  await until(() => textsTo(LEA_JID).some((t) => t.includes("code de demande")), "access code to the stranger");
  const pending = (await call("GET", `/bots/${botId}/channels`)).json.contacts.find((c: any) => c.externalId === LEA_JID);
  assert.ok(pending?.code, "the pending request carries its code for the owner");
  assert.equal((await call("POST", `/bots/${botId}/contacts/approve`, { code: pending.code })).status, 200);
  await until(() => textsTo(LEA_JID).some((t) => t.includes("accepté")), "approved notice");
  socks[0].emit("messages.upsert", { type: "notify", messages: [dm(LEA_JID, "Merci !", {}, "Léa")] });
  await until(() => textsTo(LEA_JID).some((t) => t.includes("Entendu.")), "approved person's reply");
});

test("an outside person's thread: none of the owner's tools or notes, a reply that quotes one waits for the owner (agent/outsiders.ts)", async () => {
  await checkOutsideChannel({ botId, seen, wire: () => socks.flatMap((s) => s.sent), ask: () => socks[0].emit("messages.upsert", { type: "notify", messages: [dm(LEA_JID, ASK, {}, "Léa")] }) });
});

test("the owner's photo reaches the bot's library", async () => {
  const before = seen.length;
  socks[0].emit("messages.upsert", {
    type: "notify",
    messages: [{
      key: { remoteJid: OWNER_JID, fromMe: false, id: "in-photo" }, pushName: "Owner",
      message: { imageMessage: { mimetype: "image/png", fileName: "plan.png", fileLength: 7, caption: "voici le plan" } },
    }],
  });
  await until(() => seen.length > before, "turn with the photo");
  const last = JSON.stringify(seen.at(-1)?.messages.at(-1));
  assert.ok(last.includes("plan.png"), "the photo is attached to the owner's turn");
  assert.ok(q.get<{ n: number }>("SELECT COUNT(*) AS n FROM audit WHERE text LIKE '%WhatsApp file received (plan.png)%'")!.n >= 1);
});

test("a mention in a group that is not turned on gets the lock notice, in the group", async () => {
  socks[0].emit("messages.upsert", {
    type: "notify",
    messages: [{
      key: { remoteJid: GROUP_JID, participant: LEA_JID, fromMe: false, id: "in-group" }, pushName: "Léa",
      message: { extendedTextMessage: { text: "Bot, tu es là ?", contextInfo: { mentionedJid: [BOT_JID.replace(":4@", "@")] } } },
    }],
  });
  await until(() => textsTo(GROUP_JID).some((t) => t.includes("ne répond pas encore")), "group lock notice");
});

test("« code before sensitive approvals »: a card it protects is not settled from WhatsApp", async () => {
  await checkFloorOnChannel({ botId, wire: () => textsTo(OWNER_JID), yes: () => socks[0].emit("messages.upsert", { type: "notify", messages: [dm(OWNER_JID, "oui")] }) });
});

test("disconnect logs the device out and removes the session", async () => {
  const del = await call("DELETE", `/bots/${botId}/channels/whatsapp`);
  assert.equal(del.status, 200, del.text);
  assert.equal(del.json.whatsapp.connected, false);
  assert.equal(socks[0].loggedOut, true, "the device was logged out on WhatsApp's side");
  const st = await wa();
  assert.equal(st.linked, false);
});
