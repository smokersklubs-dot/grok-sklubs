import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// « Paiement Stripe » (stripetrigger.ts): a ready-made signed webhook routine. "Si un client paie plus de 1 000 €,
// préviens-moi" is one routine_create call; a call is refused until Stripe's signing secret is pasted; a signed
// payment of at least the amount runs the routine; another event, currency or a smaller amount is ignored (2xx).
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-stripe-"));
process.env.SESSION_SECRET = "stripe-secret-stripe-secret-stripe-xx";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.DEFAULT_MODEL = "script:script-1";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
for (const k of ["ALLOWED_EMAILS", "SETUP_CODE", "SKLUBOT_SETUP_CODE", "HOSTED_MODE", "DATA_KEYS", "DATA_KEY"]) delete process.env[k];

const { registerProvider } = await import("../src/llm/index.js");
const { api } = await import("../src/routes.js");
const { q } = await import("../src/db.js");
const { bots, users } = await import("../src/store.js");
const { routines } = await import("../src/routines.js");
const { builtinTools } = await import("../src/agent/tools.js");
const { cleanStripe, stripeMismatch, describeStripe, decimalsOf } = await import("../src/stripetrigger.js");
import type { TurnRequest, TurnResult } from "../src/llm/types.js";
import type { ToolContext } from "../src/agent/tools.js";

const prompts: string[] = [];
registerProvider({
  id: "script", label: "Scripted", models: ["script-1"], available: () => true,
  async runTurn(req: TurnRequest): Promise<TurnResult> {
    prompts.push(JSON.stringify(req.messages));
    return { content: [{ type: "text", text: "ok" }], stopReason: "end", model: "script-1", usage: { inputTokens: 1, outputTokens: 1, cachedTokens: 0 } };
  },
});

const cookies: Record<string, string> = {};
async function call(method: string, url: string, body?: unknown, who: "a" | "b" | "none" = "a", headers: Record<string, string> = {}) {
  const raw = typeof body === "string" ? body : body === undefined ? undefined : JSON.stringify(body);
  const res = await api.request(url, { method, headers: { "content-type": "application/json", cookie: who === "none" ? "" : cookies[who] ?? "", ...headers }, body: raw });
  const set = res.headers.get("set-cookie");
  if (set && who !== "none") cookies[who] = set.split(";")[0];
  return { status: res.status, json: (await res.json().catch(() => null)) as any };
}
const runsOf = (id: string) => q.all<{ status: string }>("SELECT status FROM routine_runs WHERE routine_id = ?", id);
const SECRET = "whsec_stripe_test_secret_123456";
/** A call signed the way Stripe signs (https://docs.stripe.com/webhooks#verify-manually). */
function stripeCall(token: string, event: Record<string, unknown>) {
  const raw = JSON.stringify(event);
  const t = Math.floor(Date.now() / 1000);
  const v1 = createHmac("sha256", SECRET).update(`${t}.${raw}`).digest("hex");
  return call("POST", `/hooks/${token}`, raw, "none", { "stripe-signature": `t=${t},v1=${v1}` });
}
let n = 0;
const payment = (amount: number, currency = "eur") => ({ id: `evt_${++n}`, type: "payment_intent.succeeded", data: { object: { id: `pi_${n}`, amount, amount_received: amount, currency } } });

await call("POST", "/auth/signup", { email: "owner@example.com", name: "Owner", password: "password-123", locale: "fr" });
await call("POST", "/auth/signup", { email: "other@example.com", password: "password-123", locale: "en" }, "b");
const bot = (await call("GET", "/bots")).json.bots[0];
await call("PATCH", `/bots/${bot.id}`, { model: "script:script-1" });
const tokenOf = (id: string) => routines.byId(id)!.hookToken!;

test("the checks: event, currency, amount in the currency's own unit; a subscription has no amount", () => {
  assert.deepEqual(cleanStripe({ event: "payment", minAmount: "1 000,50", currency: "EUR" }), { event: "payment", minAmount: 1000.5, currency: "eur" });
  assert.deepEqual(cleanStripe({ event: "subscription_canceled", minAmount: 5, currency: "usd" }), { event: "subscription_canceled", minAmount: null, currency: "" });
  assert.match(String(cleanStripe({ event: "refund" })), /Choose the Stripe event/);
  assert.match(String(cleanStripe({ event: "payment", minAmount: -1 })), /amount/);
  assert.match(String(cleanStripe({ event: "payment", currency: "euro" })), /three-letter/);
  const p = { event: "payment" as const, minAmount: 1000, currency: "eur" };
  assert.equal(stripeMismatch(p, payment(100_000)), null, "1 000,00 € = 100 000 cents");
  assert.match(stripeMismatch(p, payment(99_999))!, /under 1000/);
  assert.match(stripeMismatch(p, payment(500_000, "usd"))!, /currency "usd"/);
  assert.match(stripeMismatch(p, { type: "charge.refunded", data: { object: {} } })!, /expected "payment_intent.succeeded"/);
  assert.equal(decimalsOf("jpy"), 0);
  assert.equal(stripeMismatch({ event: "payment", minAmount: 5000, currency: "jpy" }, payment(5000, "jpy")), null, "yen have no cents");
  assert.equal(stripeMismatch({ event: "invoice_failed", minAmount: 10, currency: "eur" }, { type: "invoice.payment_failed", data: { object: { amount_due: 1500, currency: "eur" } } }), null);
  assert.equal(describeStripe(p, "fr"), "Quand un paiement Stripe d'au moins 1 000 € réussit");
  assert.equal(describeStripe({ event: "subscription_canceled", minAmount: null, currency: "" }, "en"), "When a Stripe subscription is cancelled");
});

test("one sentence in chat: routine_create kind stripe sets the preset and says the one step to do in Stripe", async () => {
  const tool = builtinTools({}).find((t) => t.spec.name === "routine_create")!;
  const ctx: ToolContext = { bot: bots.byId(bot.id)!, user: users.byId(bots.byId(bot.id)!.userId)!, depth: 0, signal: new AbortController().signal, thread: 0, origin: "user" };
  const out = await tool.run({ name: "Gros paiement", prompt: "Préviens-moi avec le nom du client.", kind: "stripe", stripe_event: "payment", min_amount: 1000, currency: "eur" }, ctx);
  assert.ok(!out.isError, String(out.content));
  const res = JSON.parse(String(out.content));
  assert.equal(res.stripe_event, "payment_intent.succeeded");
  assert.match(res.webhook_url, /\/api\/hooks\//);
  assert.match(res.note, /Signing secret/);
  const r = routines.byId(res.id)!;
  assert.equal(r.trigger, "webhook");
  const listed = (await call("GET", `/bots/${bot.id}/routines`)).json.routines.find((x: { id: string }) => x.id === r.id);
  assert.match(listed.describe, /Quand un paiement Stripe d'au moins 1\s000\s€ réussit/);
  const view = (await call("GET", `/routines/${r.id}/hook`)).json;
  assert.deepEqual(view.stripe, { event: "payment", minAmount: 1000, currency: "eur" });
  assert.equal(view.signed, false);
  assert.equal((await tool.run({ name: "x", prompt: "y", kind: "stripe", stripe_event: "nope" }, ctx)).isError, true);
});

test("unsigned calls are refused until the secret is pasted; then the amount decides; a repeat runs once", async () => {
  const made = await call("POST", `/bots/${bot.id}/routines/stripe`, { name: "Paiement", prompt: "Dis-le-moi.", event: "payment", minAmount: 1000, currency: "eur" });
  assert.equal(made.status, 200);
  const id = made.json.routine.id as string;
  const token = tokenOf(id);
  const unsigned = await call("POST", `/hooks/${token}`, payment(500_000), "none");
  assert.equal(unsigned.status, 401, "never an unsigned call");
  assert.equal((await stripeCall(token, payment(500_000))).status, 401, "signed, but the secret is not known yet");
  assert.equal(runsOf(id).length, 0);
  assert.equal((await call("GET", `/routines/${id}/hook`)).json.refusals[0].reason, "no_signature");
  assert.equal((await call("POST", `/routines/${id}/hook/test`)).json.wouldRun, false, "« Envoyer un exemple » says it would not run");
  await call("POST", `/routines/${id}/hook/secret`, { secret: SECRET });
  assert.equal((await call("POST", `/hooks/${token}`, payment(500_000), "none")).status, 401, "still never an unsigned call once the secret is set");
  const forged = JSON.stringify(payment(500_000));
  assert.equal((await call("POST", `/hooks/${token}`, forged, "none", { "stripe-signature": `t=${Math.floor(Date.now() / 1000)},v1=${"0".repeat(64)}` })).status, 401, "a wrong signature is refused");
  const old = Math.floor(Date.now() / 1000) - 3600, oldSig = createHmac("sha256", SECRET).update(`${old}.${forged}`).digest("hex");
  assert.equal((await call("POST", `/hooks/${token}`, forged, "none", { "stripe-signature": `t=${old},v1=${oldSig}` })).status, 401, "a call signed an hour ago is refused (±5 min)");
  assert.equal(runsOf(id).length, 0);
  const big = payment(120_000);
  assert.deepEqual((await stripeCall(token, big)).json, { ok: true });
  assert.equal(runsOf(id).length, 1, "1 200 € ≥ 1 000 €: the bot is woken");
  assert.equal((await stripeCall(token, big)).json.duplicate, true, "Stripe's retry of the same event runs once");
  assert.deepEqual((await stripeCall(token, payment(99_000))).json, { ok: true, ignored: "filter" });
  assert.deepEqual((await stripeCall(token, payment(900_000, "usd"))).json, { ok: true, ignored: "filter" });
  assert.deepEqual((await stripeCall(token, { id: "evt_x", type: "charge.refunded", data: { object: {} } })).json, { ok: true, ignored: "filter" });
  assert.equal(runsOf(id).length, 1);
  const refusals = (await call("GET", `/routines/${id}/hook`)).json.refusals;
  assert.ok(refusals.some((r: { reason: string; detail: string }) => r.reason === "filtered" && /under 1000/.test(r.detail)));
});

test("the amount can be changed; another account sees nothing", async () => {
  const id = (await call("POST", `/bots/${bot.id}/routines/stripe`, { name: "Facture", prompt: "Relance.", event: "invoice_failed" })).json.routine.id as string;
  const changed = await call("PUT", `/routines/${id}/hook/stripe`, { minAmount: 50, currency: "usd" });
  assert.deepEqual(changed.json, { event: "invoice_failed", minAmount: 50, currency: "usd" });
  assert.equal((await call("PUT", `/routines/${id}/hook/stripe`, { minAmount: "beaucoup" })).status, 400);
  assert.equal((await call("GET", `/routines/${id}/hook/stripe`, undefined, "b")).status, 404);
  assert.equal((await call("PUT", `/routines/${id}/hook/stripe`, { minAmount: 1 }, "b")).status, 404);
  assert.equal((await call("POST", `/bots/${bot.id}/routines/stripe`, { name: "x", prompt: "y", event: "payment" }, "b")).status, 404);
  const plain = routines.create(bot.id, { name: "Plain", prompt: "x", trigger: "webhook" });
  assert.equal((await call("GET", `/routines/${plain.id}/hook/stripe`)).status, 404, "a plain webhook has no preset");
  assert.deepEqual((await call("POST", `/hooks/${plain.hookToken}`, { type: "anything" }, "none")).json, { ok: true }, "plain webhooks unchanged");
});
