import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// Identity proposals (bot proposes, owner approves), inbound phone webhook, bot sites — hard-probe follow-ups.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-idmore-"));
process.env.SESSION_SECRET = "idmore-secret-idmore-secret-0000";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "none";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
process.env.PUBLIC_URL = "https://sklubot.example";
for (const k of ["ALLOWED_EMAILS", "SETUP_CODE", "SKLUBOT_SETUP_CODE", "HOSTED_MODE", "OPENAI_API_KEY", "AGENTPHONE_WEBHOOK_SECRET", "SKLUBOT_PHONE_ROUTES"]) delete process.env[k];

const { registerProvider } = await import("../src/llm/index.js");
const { api } = await import("../src/routes.js");
const { bots, users } = await import("../src/store.js");
const { identityProposeTools } = await import("../src/agent/identity-propose.js");
const { saveFile } = await import("../src/computer.js");
type TurnRequest = import("../src/llm/types.js").TurnRequest;
type TurnResult = import("../src/llm/types.js").TurnResult;
registerProvider({
  id: "script", label: "Scripted", models: ["script-1"], available: () => true,
  async runTurn(_req: TurnRequest): Promise<TurnResult> {
    return { content: [{ type: "text", text: "ok" }], stopReason: "end", model: "script-1", usage: { inputTokens: 1, outputTokens: 1, cachedTokens: 0 } };
  },
});

async function call(method: string, url: string, body?: unknown, cookie = "", headers: Record<string, string> = {}, rawBody?: string) {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}), ...headers }, body: rawBody !== undefined ? rawBody : body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text().catch(() => "");
  let json: any = null;
  try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: res.status, json, text, setCookie: res.headers.get("set-cookie") ?? "" };
}
async function signup(email: string): Promise<string> {
  return (await call("POST", "/auth/signup", { email, name: "Probe", password: "password-123", locale: "en" })).setCookie.split(";")[0];
}

const cookieA = await signup("propa@identity.example");
const cookieB = await signup("propb@identity.example");
const userA = users.byId((await call("GET", "/me", undefined, cookieA)).json.user.id)!;
const botA = (await call("POST", "/bots", { name: "PropBot" }, cookieA)).json.bot.id as string;
await call("PATCH", `/bots/${botA}`, { instructions: "Instructions v1." }, cookieA);
const botB = (await call("POST", "/bots", { name: "OtherBot" }, cookieB)).json.bot.id as string;

async function propose(field: string, after: string, reason = "test") {
  const tool = identityProposeTools[0]!;
  const ctx = { bot: bots.byId(botA)!, user: userA, thread: 0, signal: AbortSignal.timeout(5000), depth: 0, origin: "user" } as any;
  return tool.run({ field, after, reason } as any, ctx);
}

test("identity_propose: nothing applies until the owner approves; deny and conflict are handled", async () => {
  const r1 = await propose("instructions", "Instructions v2.");
  assert.equal(r1.isError, undefined, r1.content);
  assert.equal(bots.byId(botA)!.instructions, "Instructions v1.", "not applied yet");
  let view = (await call("GET", `/bots/${botA}/identity-files`, undefined, cookieA)).json;
  assert.equal(view.proposals.length, 1);
  const seq1 = view.proposals[0].seq as number;
  assert.equal(view.proposals[0].before, "Instructions v1.");

  const denied = await call("POST", `/bots/${botA}/identity-proposals/${seq1}/answer`, { decision: "deny" }, cookieA);
  assert.equal(denied.status, 200);
  assert.equal(bots.byId(botA)!.instructions, "Instructions v1.", "denied: unchanged");
  const again = await call("POST", `/bots/${botA}/identity-proposals/${seq1}/answer`, { decision: "allow" }, cookieA);
  assert.equal(again.status, 409, "already answered");

  await propose("instructions", "Instructions v2.");
  view = (await call("GET", `/bots/${botA}/identity-files`, undefined, cookieA)).json;
  const seq2 = view.proposals[0].seq as number;
  const allowed = await call("POST", `/bots/${botA}/identity-proposals/${seq2}/answer`, { decision: "allow" }, cookieA);
  assert.equal(allowed.status, 200);
  assert.equal(bots.byId(botA)!.instructions, "Instructions v2.");

  // Conflict: the field moved after the proposal was made.
  await propose("instructions", "Instructions v3.");
  await call("PATCH", `/bots/${botA}`, { instructions: "Instructions v2-bis (owner edit)." }, cookieA);
  view = (await call("GET", `/bots/${botA}/identity-files`, undefined, cookieA)).json;
  const seq3 = view.proposals[0].seq as number;
  const conflict = await call("POST", `/bots/${botA}/identity-proposals/${seq3}/answer`, { decision: "allow" }, cookieA);
  assert.equal(conflict.status, 409);
  assert.equal(bots.byId(botA)!.instructions, "Instructions v2-bis (owner edit).");

  const stranger = await call("POST", `/bots/${botA}/identity-proposals/${seq3}/answer`, { decision: "allow" }, cookieB);
  assert.equal(stranger.status, 404);
});

const sign = (raw: string, secret: string) => createHmac("sha256", secret).update(raw).digest("hex");

test("phone webhook: dormant without secret, signature-checked, deduped, routed to the bot", async () => {
  const payload = { id: "sms-1", from: "+33600000000", to: "+33123456789", text: "Bonjour le bot" };
  const raw = JSON.stringify(payload);
  const off = await call("POST", "/webhooks/agentphone", undefined, "", {}, raw);
  assert.equal(off.status, 501, "not configured yet");

  process.env.AGENTPHONE_WEBHOOK_SECRET = "phone-test-secret";
  process.env.SKLUBOT_PHONE_ROUTES = JSON.stringify({ "+33123456789": botA });
  const bad = await call("POST", "/webhooks/agentphone", undefined, "", { "x-sklubot-signature": "deadbeef" }, raw);
  assert.equal(bad.status, 401);
  const good = await call("POST", "/webhooks/agentphone", undefined, "", { "x-sklubot-signature": sign(raw, "phone-test-secret") }, raw);
  assert.equal(good.status, 200, good.text);
  let rowsText = JSON.stringify((await call("GET", `/bots/${botA}/rows`, undefined, cookieA)).json);
  assert.ok(rowsText.includes("Bonjour le bot"));

  const dup = await call("POST", "/webhooks/agentphone", undefined, "", { "x-sklubot-signature": sign(raw, "phone-test-secret") }, raw);
  assert.equal(dup.json.deduped, true);
  rowsText = JSON.stringify((await call("GET", `/bots/${botA}/rows`, undefined, cookieA)).json);
  assert.equal(rowsText.split("Bonjour le bot").length - 1, 1, "delivered once");

  const callRaw = JSON.stringify({ id: "call-1", type: "call", from: "+33600000001", to: "+33123456789", transcript: "Résumé d'appel test" });
  const callRes = await call("POST", "/webhooks/agentphone", undefined, "", { "x-sklubot-signature": sign(callRaw, "phone-test-secret") }, callRaw);
  assert.equal(callRes.status, 200);
  rowsText = JSON.stringify((await call("GET", `/bots/${botA}/rows`, undefined, cookieA)).json);
  assert.ok(rowsText.includes("Résumé d'appel test"));

  const unknownRaw = JSON.stringify({ from: "+33600000002", to: "+33199999999", text: "personne" });
  const unknown = await call("POST", "/webhooks/agentphone", undefined, "", { "x-sklubot-signature": sign(unknownRaw, "phone-test-secret") }, unknownRaw);
  assert.equal(unknown.status, 404);
});

test("sites: publish from the bot library, visibility toggle, unpublish, tenant isolation", async () => {
  saveFile(botA, "sites/demo/index.html", "<h1>Démo</h1>");
  saveFile(botA, "sites/demo/style.css", "h1{color:red}");
  const published = await call("POST", `/bots/${botA}/sites`, { slug: "demo", title: "Démo" }, cookieA);
  assert.equal(published.status, 200, published.text);
  const token = published.json.site.token as string;
  assert.ok(token);
  const list = await call("GET", `/bots/${botA}/sites`, undefined, cookieA);
  assert.equal(list.json.sites.length, 1);
  assert.equal(list.json.sites[0].visibility, "link");

  const priv = await call("POST", `/bots/${botA}/sites/${token}/visibility`, { visibility: "private" }, cookieA);
  assert.equal(priv.json.site.visibility, "private");

  const stranger = await call("GET", `/bots/${botA}/sites`, undefined, cookieB);
  assert.equal(stranger.status, 404);
  const missing = await call("POST", `/bots/${botA}/sites`, { slug: "inexistant" }, cookieA);
  assert.equal(missing.status, 400);

  const removed = await call("DELETE", `/bots/${botA}/sites/${token}`, undefined, cookieA);
  assert.equal(removed.status, 200);
  const after = await call("GET", `/bots/${botA}/sites`, undefined, cookieA);
  assert.equal(after.json.sites.length, 0);
  void botB;
});

test("pending proposals outlive chat pagination across threads, stay owner-only and expire on reset", async () => {
  const { rows } = await import("../src/store.js");
  const b = bots.create(userA.id, { name: "Relecteur" });
  const url = `/bots/${b.id}/identity-files`;
  const root = rows.append(b, { kind: "message", role: "user", text: "Dossier" } as any);
  const submit = async (thread: number, field: string) => {
    const reply = await identityProposeTools[0]!.run({ field, after: "Réponse précise.", reason: "Correction" }, { bot: b, user: userA, thread } as any);
    assert.ok(!reply.isError);
  };
  await submit(0, "description");
  await submit(root.seq, "instructions");
  for (let i = 0; i < 501; i++) rows.append(b, { kind: "notice", tone: "info", text: "Point " + i });
  const all = (await call("GET", url, undefined, cookieA)).json;
  assert.deepEqual(all.proposals.map((p: any) => p.thread), [root.seq, 0]);
  const answer = `/bots/${b.id}/identity-proposals/${all.proposals[0].seq}/answer`;
  const approval = { decision: "allow", revision: all.revision };
  assert.equal((await call("POST", answer, approval, cookieB)).status, 404);
  const r = await call("POST", answer, approval, cookieA);
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.proposals.length, 1);
  assert.equal(r.json.proposals[0].thread, 0);
  assert.equal(bots.byId(b.id)!.instructions, "Réponse précise.");
  assert.equal((await call("GET", url + "/history", undefined, cookieA)).json.versions[0].instructions, b.instructions);
  bots.resetConversation(b.id);
  const reset = (await call("GET", url, undefined, cookieA)).json;
  assert.deepEqual(reset.proposals, []);
  assert.notEqual(reset.revision, r.json.revision);
  assert.equal((await call("POST", answer, approval, cookieA)).status, 409);
});
