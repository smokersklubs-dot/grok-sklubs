import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

// What the public offer says and does while this server has no way to take a payment (hosted.ts, hostedpages.ts,
// publicoffer.ts): a paid plan is shown but not opened to sign-up and announces no trial, the free plan stays open, and
// nobody is suspended for a bill they have no way to pay. Also: the trial's real AI budget, the free models and the image /
// video services are announced only as this server really has them.
const dir = mkdtempSync(path.join(tmpdir(), "sklubot-no-payment-"));
process.env.DATA_DIR = dir;
Object.assign(process.env, { SESSION_SECRET: "test-secret-test-secret-test-secret", NO_SCHEDULER: "1", COMPUTER: "browser", OPEN_SIGNUP: "1",
  EMAIL_VERIFICATION: "0", SIGNUP_PER_IP: "100", HOSTED_MODE: "1", PUBLIC_URL: "https://bots.example.test" });
const PADDLE = { PADDLE_ENV: "sandbox", PADDLE_API_KEY: "pdl_sdbx_apikey_fixture", PADDLE_WEBHOOK_SECRET: "fixture-signing-secret", PADDLE_CLIENT_TOKEN: "test_fixture",
  PADDLE_PRODUCT_ID: "pro_00000000000000000000000001", PADDLE_SUBSCRIPTION_PRODUCT_ID: "pro_00000000000000000000000002", PADDLE_SUBSCRIPTIONS: "1" };
const paymentsOff = () => { for (const k of Object.keys(PADDLE)) delete process.env[k]; };
paymentsOff();
for (const k of ["OPENROUTER_API_KEY", "OPENAI_API_KEY", "XAI_API_KEY", "GEMINI_API_KEY", "IMAGE_API_KEY", "FREE_DAILY_REQUESTS_PER_ACCOUNT"]) delete process.env[k];

const { api, site } = await import("../src/routes.js");
const { q, db } = await import("../src/db.js");
const { users } = await import("../src/store.js");
const { createSession, SESSION_COOKIE } = await import("../src/auth.js");
const hosted = await import("../src/hosted.js");
after(() => { db.close(); rmSync(dir, { recursive: true, force: true }); });

const DAY = 86_400_000;
const owner = users.create("operator@example.invalid", "Operator", "fixture-hash");
const actor = { id: owner.id, label: owner.email };
const call = async (method: string, url: string, body?: unknown, userId?: string) => {
  const r = await api.request(url, { method, headers: { origin: process.env.PUBLIC_URL!, host: "bots.example.test", "content-type": "application/json", "accept-language": "fr", ...(userId ? { cookie: `${SESSION_COOKIE}=${createSession(userId).token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, json: await r.json() as any };
};
const signup = (email: string, more: Record<string, unknown> = {}) => call("POST", "/auth/signup", { email, password: "mot-de-passe-test", acceptTerms: true, locale: "fr", ...more });
const pageOf = async (p: string) => (await (await site.request(p)).text()).replaceAll("&#39;", "'");
const settings = (f: Record<string, unknown>) => hosted.hostedSettings.save(f, owner.id);
const sub = (id: string) => hosted.subscriptions.get(id)!;
let n = 0;
/** A customer the operator put on a paid plan. */
function customer(plan = "included") {
  const u = users.create(`c${++n}@example.invalid`, `C${n}`, "fixture-hash");
  hosted.subscriptions.start(u.id, plan);
  return u.id;
}

test("no payment: a paid plan is refused at sign-up, the free one stays open, an invitation still works", async () => {
  const refused = await signup("paid@example.invalid", { plan: "included" });
  assert.equal(refused.status, 409);
  assert.equal(refused.json.code, "plan_closed");
  assert.match(refused.json.error, /pas encore ouverte/);
  assert.equal(q.get<{ n: number }>("SELECT COUNT(*) AS n FROM users WHERE email = 'paid@example.invalid'")!.n, 0, "nothing was created");
  const free = await signup("free@example.invalid", { plan: "free" });
  assert.equal(free.status, 200, JSON.stringify(free.json));
  assert.equal(sub(free.json.user.id).status, "active");
  // A default plan that cannot be paid gives way to an open one.
  settings({ signupDefaultPlan: "included" });
  const dflt = await signup("default@example.invalid");
  assert.equal(dflt.status, 200, JSON.stringify(dflt.json));
  assert.equal(sub(dflt.json.user.id).planId, "free");
  settings({ signupDefaultPlan: "free" });
  // The operator's own invitation is a decision of the operator: it opens the plan.
  const invite = await call("POST", "/admin/invites", { planId: "included" }, owner.id);
  assert.equal(invite.status, 200, JSON.stringify(invite.json));
  const token = new URL(invite.json.invite.link).searchParams.get("plan_invite");
  const invited = await signup("invited@example.invalid", { planInvite: token });
  assert.equal(invited.status, 200, JSON.stringify(invited.json));
  assert.equal(sub(invited.json.user.id).status, "trial");
});

test("no payment: the public pages show the paid plans without a trial, with an honest button", async () => {
  const plans = (await call("GET", "/plans")).json;
  assert.equal(plans.payable, false);
  assert.equal((await call("GET", "/public/landing")).json.hosted.payable, false);
  const fr = await pageOf("/tarifs");
  assert.match(fr, /Tout inclus/);
  assert.match(fr, /href="\/\?plan=free"/);
  assert.ok(!fr.includes("/?plan=included") && !fr.includes("/?plan=byok"), "no sign-up button on a plan nobody can pay");
  assert.ok(!/jours d'essai/.test(fr));
  assert.match(fr, /Bientôt disponible/);
  assert.match(await pageOf("/pricing"), /Coming soon/);
  settings({ contactUrl: "mailto:contact@example.invalid" });
  const contact = await pageOf("/tarifs");
  assert.match(contact, /<a class="cta" href="mailto:contact@example\.invalid">Nous contacter<\/a>/);
  assert.ok(!/Bientôt disponible/.test(contact));
  assert.equal((await call("GET", "/public/landing")).json.hosted.contactUrl, "mailto:contact@example.invalid");
  settings({ contactUrl: "" });
});

test("no payment: nobody is suspended for a bill they cannot pay", async () => {
  const id = customer();
  const t = Date.now();
  assert.equal(sub(id).status, "trial");
  assert.equal(hosted.hostedTick(t + 15 * DAY), 0);
  assert.equal(sub(id).status, "trial", "the trial goes on, on the trial's budget");
  assert.equal(hosted.planBaseEur(id), 2);
  hosted.hostedTick(t + 60 * DAY);
  assert.equal(sub(id).status, "trial");
  // An account the scheduler had already moved comes back; one the operator suspended does not.
  const late = customer(), closed = customer(), held = customer();
  q.run("UPDATE subscriptions SET status = 'past_due', trial_ends_at = ?, grace_ends_at = ? WHERE user_id = ?", t - 9 * DAY, t - 2 * DAY, late);
  q.run("UPDATE subscriptions SET status = 'suspended', trial_ends_at = ?, grace_ends_at = ? WHERE user_id = ?", t - 9 * DAY, t - 2 * DAY, closed);
  hosted.adminActions.setStatus(actor, held, "suspended");
  hosted.hostedTick(t);
  assert.deepEqual([sub(late).status, sub(closed).status, sub(held).status], ["trial", "trial", "suspended"]);
  assert.equal((await call("GET", "/billing", undefined, late)).json.trialEndsAt, null, "no end date that would not apply");
  // An address to write to is not a way to pay: the pages still say that no payment is asked for.
  settings({ contactUrl: "mailto:contact@example.invalid" });
  assert.match(await pageOf("/cgu"), /aucun paiement n'est demandé/);
  hosted.hostedTick(t + 60 * DAY);
  assert.deepEqual([sub(id).status, sub(late).status, sub(closed).status], ["trial", "trial", "trial"]);
  settings({ contactUrl: "" });
  // Someone who already paid once keeps the ordinary rule.
  const paid = customer();
  hosted.adminActions.markPaid(actor, paid, t + DAY);
  hosted.hostedTick(t + 2 * DAY);
  assert.equal(sub(paid).status, "past_due");
});

test("once payment opens, an old trial gets a full grace period, never an immediate suspension", () => {
  const id = customer(), t = Date.now();
  q.run("UPDATE subscriptions SET trial_ends_at = ? WHERE user_id = ?", t - 90 * DAY, id);
  hosted.hostedTick(t);
  assert.equal(sub(id).status, "trial");
  Object.assign(process.env, PADDLE);
  try {
    hosted.hostedTick(t);
    assert.equal(sub(id).status, "past_due");
    assert.equal(sub(id).graceEndsAt, t + 7 * DAY, "the grace starts when the customer is told, and lasts as long as announced");
    hosted.hostedTick(t + 7 * DAY - 1);
    assert.equal(sub(id).status, "past_due");
    hosted.hostedTick(t + 7 * DAY);
    assert.equal(sub(id).status, "suspended", "with a way to pay, the ordinary rule applies");
  } finally { paymentsOff(); }
});

test("a trial that ends on time keeps its grace counted from its own end", () => {
  const trialEndsAt = Date.now();
  for (const late of [0, 600_000, DAY]) assert.equal(hosted.nextState({ status: "trial", trialEndsAt, periodEnd: null, graceEndsAt: null }, { kind: "included" }, trialEndsAt + late, 7)!.graceEndsAt, trialEndsAt + 7 * DAY);
});

test("the operator's own request for payment is not undone by the clock", () => {
  const id = customer(), t = Date.now();
  hosted.adminActions.setStatus(actor, id, "past_due");
  hosted.hostedTick(t + 600_000);
  assert.equal(sub(id).status, "past_due", "the operator asked this customer to settle, by hand");
  hosted.hostedTick(t + 8 * DAY);
  assert.equal(sub(id).status, "suspended", "after the days of grace");
  hosted.hostedTick(t + 9 * DAY);
  assert.equal(sub(id).status, "suspended", "and it stays so");
  // The operator gives time again: the ordinary protection is back.
  hosted.adminActions.extendTrial(actor, id, 5);
  hosted.hostedTick(t + 40 * DAY);
  assert.equal(sub(id).status, "trial");
});

test("an account brought back without a trial date gets one, so that its trial can end once payment opens", () => {
  const id = customer(), t = Date.now();
  q.run("UPDATE subscriptions SET status = 'past_due', trial_ends_at = NULL, grace_ends_at = ? WHERE user_id = ?", t + DAY, id);
  hosted.hostedTick(t);
  assert.deepEqual([sub(id).status, sub(id).trialEndsAt], ["trial", t]);
  Object.assign(process.env, PADDLE);
  try { hosted.hostedTick(t + DAY); assert.equal(sub(id).status, "past_due"); } finally { paymentsOff(); }
});

test("with payment on: the trial is announced with its real AI budget, and sign-up opens", async () => {
  Object.assign(process.env, PADDLE);
  try {
    assert.equal((await call("GET", "/plans")).json.payable, true);
    const land = (await call("GET", "/public/landing")).json.hosted;
    assert.equal(land.payable, true);
    assert.equal(land.trialBudgetEur, 2);
    const fr = await pageOf("/tarifs");
    assert.match(fr, /14 jours d'essai/);
    assert.match(fr, /Budget IA inclus : 20 € par mois \(clés d'IA du service\), dont 2 € pendant l'essai/);
    assert.match(fr, /\/\?plan=included/);
    assert.match(await pageOf("/pricing"), /€2 of it during the trial/);
    const r = await signup("buyer@example.invalid", { plan: "included" });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal(sub(r.json.user.id).status, "trial");
  } finally { paymentsOff(); }
});

test("free models and image / video services are announced only when this server has them", async () => {
  const bare = (await call("GET", "/public/landing")).json.hosted;
  assert.deepEqual([bare.freeModels, bare.media], [false, false]);
  const page = await pageOf("/tarifs");
  assert.match(page, /Avec ta propre clé d'IA ou ton abonnement/);
  assert.ok(!/Budget IA inclus : 0 €/.test(page), "a budget of nothing is not a budget");
  assert.match(page, /Images et vidéos par IA : avec ta propre clé/);
  process.env.OPENROUTER_API_KEY = "sk-or-fixture";
  try {
    assert.equal((await call("GET", "/public/landing")).json.hosted.freeModels, true);
    assert.match(await pageOf("/tarifs"), /Modèles d'IA gratuits via OpenRouter/);
  } finally { delete process.env.OPENROUTER_API_KEY; }
});
