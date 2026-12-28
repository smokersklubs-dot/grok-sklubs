import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// The option « code before sensitive approvals » (floorapproval.ts): one rule, where every yes ends (loop.ts
// decideApproval). In the app, each way of saying yes works with the code; anywhere else the card stays. Linking a
// messaging service, or changing the number that is called, asks for the code too. (Each channel: channels-*.test.ts.)
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-floorcode-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.TELEGRAM_API_URL = "http://127.0.0.1:9"; // never the real service

const { api } = await import("../src/routes.js");
const { approvals, bots, users } = await import("../src/store.js");
const { decideApproval } = await import("../src/agent/loop.js");
const { answerApproval } = await import("../src/channelrelay.js");
const { voiceApprovable } = await import("../src/voice/callflow.js");
const { approvalCallDeps } = await import("../src/telephony/approvalcall.js");
const { beginSetup, confirmSetup } = await import("../src/twofactor.js");
const { savePhoneRules, phoneRules } = await import("../src/telephony/phonestore.js");
const { q } = await import("../src/db.js");
const { waitingCard } = await import("./floor-channel-checks.js");
const { parseTotp, totpNow } = await import("../src/totp.js");

let cookie = "";
async function call(method: string, url: string, body?: unknown) {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = res.headers.get("set-cookie");
  if (set) cookie = set.split(";")[0];
  return { status: res.status, json: (await res.json().catch(() => null)) as any };
}
assert.equal((await call("POST", "/auth/signup", { email: "lea@example.com", name: "Léa", password: "motdepasse-test", locale: "fr" })).status, 200);
const user = users.byEmail("lea@example.com")!;
const botId = (await call("GET", "/bots")).json.bots[0].id as string;
const { secret } = beginSetup(user);
const seed = parseTotp(secret);
const spare = confirmSetup(user, totpNow(seed, Date.now() - 90_000).code, Date.now() - 90_000).recoveryCodes; // each works once
const code = () => spare.pop()!;
assert.equal((await call("PUT", "/security/settings", { floorSecondFactor: true })).json.settings.floorSecondFactor, true);
const FLOOR = { once: true, irreversible: "ce qui est supprimé ne revient pas." };
const status = (id: string) => approvals.byId(id)!.status;

test("in the app: every way of saying yes asks for the code, and works with it; a no never does", async () => {
  for (const decision of ["allow", "always", "conversation"]) {
    const id = waitingCard(botId, "Supprimer la routine", FLOOR);
    assert.equal((await call("POST", `/approvals/${id}`, { decision })).status, 403, decision);
    assert.equal(status(id), "pending", decision);
    assert.equal((await call("POST", `/approvals/${id}`, { decision, code: code() })).status, 200, `${decision}, with the code`);
    assert.notEqual(status(id), "pending", decision);
  }
  const no = waitingCard(botId, "Supprimer la routine", FLOOR);
  assert.equal((await call("POST", `/approvals/${no}`, { decision: "deny" })).status, 200);
  assert.notEqual(status(no), "pending");
  const plain = waitingCard(botId, "Ranger les notes");
  assert.equal((await call("POST", `/approvals/${plain}`, { decision: "allow" })).status, 200, "an ordinary card needs no code");
});

test("a refused code is not a lost session: the apps show the message and stay signed in; a session that is gone still signs out", async () => {
  // The two real clients (web and mobile), each talking to this server.
  const web = await import("../../web/src/api.js"), { ApiClient } = await import("../../mobile/src/api/client.js");
  const realFetch = globalThis.fetch;
  let session = cookie, lost = 0;
  const serve = ((url: string, init: RequestInit = {}) => api.request(String(url).replace(/^(?:https:\/\/x\.fr)?\/api/, ""), { ...init, headers: { ...Object.fromEntries(new Headers(init.headers)), cookie: session } })) as typeof fetch;
  web.setUnauthorizedHandler(() => { lost++; });
  const mobile = new ApiClient({ origin: "https://x.fr", token: null, fetch: serve, onUnauthorized: () => { lost++; } });
  const CLIENTS: [string, (method: "POST" | "PUT" | "GET", path: string, body?: unknown) => Promise<unknown>][] = [
    ["web", (method, path, body) => web.api(method, path, body)],
    ["mobile", (method, path, body) => mobile.request(method, path, body)],
  ];
  globalThis.fetch = serve;
  try {
    for (const [who, ask] of CLIENTS) {
      const id = waitingCard(botId, "Supprimer la routine", FLOOR);
      for (const typed of [undefined, "000000"]) {
        const refused = await ask("POST", `/approvals/${id}`, { decision: "allow", code: typed }).then(() => null, (e: Error & { status: number; serverMessage?: string }) => e);
        assert.ok(refused, who);
        assert.match(refused.serverMessage ?? refused.message, /code/i, `${who}: the reason is shown`);
        assert.equal(lost, 0, `${who}: still signed in (${typed ?? "no code"})`);
        assert.equal(status(id), "pending", who);
      }
      await assert.rejects(ask("PUT", "/security/settings", { floorSecondFactor: false, code: "000000" }), /code/i, who);
      assert.equal(lost, 0, `${who}: turning the option off with a wrong code`);
      session = "sklubot_session=revoked";
      await assert.rejects(ask("GET", "/bots"));
      assert.equal(lost, 1, `${who}: a session that is gone is still seen`);
      session = cookie; lost = 0;
    }
  } finally { globalThis.fetch = realFetch; }
});

test("anywhere else: a yes to a card the code protects changes nothing", async () => {
  const id = waitingCard(botId, "Supprimer la routine", FLOOR);
  const bot = bots.byId(botId)!;
  assert.equal(decideApproval(user.id, id, "allow"), false);
  assert.equal(decideApproval(user.id, id, "always"), false);
  assert.equal(approvalCallDeps.decide(user.id, id, true), false, "the approval call");
  for (const channel of ["Slack", "Discord", "Matrix", "Signal", "WhatsApp", "iMessage", "WhatsApp Business"])
    assert.match(answerApproval(bot, id, true, channel, () => false), /se valide dans l'appli/, channel);
  assert.equal(voiceApprovable({ tool: "app_agenda__event", status: "pending", ...FLOOR } as never, true), false, "the voice");
  assert.equal(status(id), "pending");
  assert.match(answerApproval(bot, id, false, "Slack", () => false), /Refusé/, "a no needs no code");
  assert.notEqual(status(id), "pending");
});

test("a proof is for one card only", async () => {
  const { checkFloorApproval } = await import("../src/floorapproval.js");
  const a = waitingCard(botId, "Supprimer la routine", FLOOR), b = waitingCard(botId, "Payer la facture", FLOOR);
  const pass = checkFloorApproval(user.id, user.id, approvals.byId(a), "allow", code());
  assert.equal(decideApproval(user.id, b, "allow", undefined, pass), false, "another card's");
  assert.equal(decideApproval(user.id, a, "allow", undefined, { approvalId: a } as never), false, "a made-up one");
  assert.equal(status(b), "pending");
  assert.equal(decideApproval(user.id, a, "allow", undefined, pass), true);
  assert.notEqual(status(a), "pending");
});

test("linking a messaging service, or changing the number that is called, asks for the code", async () => {
  const SERVICES: [string, unknown][] = [
    ["telegram", { token: "123456:abcdefghijklmnopqrstuvwxyz" }], ["channels/slack", { botToken: "x" }], ["channels/discord", { token: "x" }], ["channels/matrix", { homeserver: "x", token: "x" }],
    ["channels/signal", { service: "x", number: "x" }], ["channels/whatsapp", {}], ["channels/imessage", { service: "x", password: "x" }], ["channels/twilio", { accountSid: "x" }], ["channels/whatsapp-cloud", { token: "x" }],
  ];
  for (const [where, b] of SERVICES) {
    const r = await call("PUT", `/bots/${botId}/${where}`, b);
    assert.equal(r.status, 403, `${where}: ${JSON.stringify(r.json)}`);
    assert.match(r.json.error, /code/, where);
  }
  assert.equal(q.get("SELECT 1 FROM bot_channels WHERE bot_id = ?", botId), undefined, "nothing was linked");
  // With the code, the request goes on to what the service itself checks.
  const slack = await call("PUT", `/bots/${botId}/channels/slack`, { botToken: "x", code: code() });
  assert.equal(slack.status, 400);
  assert.match(slack.json.error, /xoxb/);
  // The number that is called: changed with the code only; the other settings need none.
  assert.equal((await call("PUT", "/telephony/rules", { ownerNumber: "+33600000001" })).status, 403);
  assert.equal(phoneRules(user.id).ownerNumber, "");
  assert.equal((await call("PUT", "/telephony/rules", { ownerNumber: "+33600000001", code: code() })).status, 200);
  assert.equal(phoneRules(user.id).ownerNumber, "+33600000001");
  assert.equal((await call("PUT", "/telephony/rules", { ownerNumber: "+33600000001", maxCallsPerDay: 7 })).status, 200, "same number: no code");
  const TWILIO = { accountSid: "AC" + "a".repeat(32), secret: "jeton", from: "+33100000001" };
  assert.equal((await call("PUT", "/reminder-call", { ...TWILIO, to: "+33600000002" })).status, 403);
  assert.equal((await call("PUT", "/reminder-call", { ...TWILIO, to: "+33600000002", code: code() })).status, 200);
  assert.equal((await call("PUT", "/reminder-call", { enabled: false })).status, 200, "same number: no code");
});

test("the option off: nothing changes", async () => {
  assert.equal((await call("PUT", "/security/settings", { floorSecondFactor: false, code: code() })).status, 200);
  const id = waitingCard(botId, "Supprimer la routine", FLOOR);
  assert.match(answerApproval(bots.byId(botId)!, id, true, "Slack", () => false), /Autorisé/);
  assert.equal((await call("PUT", `/bots/${botId}/channels/slack`, { botToken: "x" })).status, 400);
  savePhoneRules(user.id, { ownerNumber: "" });
  assert.equal((await call("PUT", "/telephony/rules", { ownerNumber: "+33600000003" })).status, 200);
});
