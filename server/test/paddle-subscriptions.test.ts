import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

const dir = mkdtempSync(path.join(tmpdir(), "sklubot-plan-payments-"));
process.env.DATA_DIR = dir;
Object.assign(process.env, { DB_PATH: path.join(dir, "test.db"), SESSION_SECRET: "subscription-test-not-production",
  NO_SCHEDULER: "1", COMPUTER: "browser", EMAIL_VERIFICATION: "0", HOSTED_MODE: "1", PUBLIC_URL: "https://bots.example.test",
  PADDLE_ENV: "sandbox", PADDLE_API_KEY: "pdl_sdbx_apikey_fixture", PADDLE_WEBHOOK_SECRET: "fixture-signing-secret",
  PADDLE_CLIENT_TOKEN: "test_fixture", PADDLE_PRODUCT_ID: "pro_00000000000000000000000001", PADDLE_SUBSCRIPTION_PRODUCT_ID: "pro_00000000000000000000000002" });
delete process.env.PADDLE_SUBSCRIPTIONS;
const { api, site } = await import("../src/routes.js");
const { users } = await import("../src/store.js");
const { createSession, SESSION_COOKIE } = await import("../src/auth.js");
const { subscriptions, hostedTick, hostedSettings, adminActions } = await import("../src/hosted.js");
const { q, db } = await import("../src/db.js");
const paddle = await import("../src/billing/paddle.js");
const { handleSubscriptionEvent } = await import("../src/billing/subscription-events.js");
const { cancelSubscriptionCheckout } = await import("../src/billing/subscriptions.js");
const owner = users.create("operator@example.invalid", "Operator", "fixture-hash");
let counter = 1, eventCounter = 1, providerCalls = 0;
const ident = (prefix: string, value: number) => prefix + "_" + String(value).padStart(26, "0");
const requests = new Map<string, any>();
const request = async (userId: string | null, method: string, url: string, body?: any, origin = process.env.PUBLIC_URL!, extraHeaders: Record<string, string> = {}) => {
  const cookie = userId ? `${SESSION_COOKIE}=${createSession(userId).token}` : "";
  const r = await api.request(url, { method, headers: { cookie, origin, host: "bots.example.test", "content-type": "application/json", ...extraHeaders },
    body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, json: await r.json(), headers: r.headers };
};
function client() {
  const n = counter++, user = users.create(`plan${n}@example.invalid`, `Plan ${n}`, "fixture-hash");
  subscriptions.ensure(user.id); return user;
}
function mockProvider() {
  paddle._setPaddleFetch(async (url, init) => {
    providerCalls++;
    assert.equal(url, "https://sandbox-api.paddle.com/transactions");
    assert.equal(init.method, "POST");
    const body = JSON.parse(String(init.body)), id = ident("txn", counter++);
    requests.set(id, body);
    return Response.json({ data: { id, checkout: { url: `https://bots.example.test/paiement?_ptxn=${id}` } } }, { status: 201 });
  });
}
const form = { planId: "included", acceptedPriceEur: 39, acceptRecurring: true };
async function checkout(user = client()) {
  mockProvider();
  const r = await request(user.id, "POST", "/billing/subscription/checkout", form);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const txn = new URL((r.json as any).url).searchParams.get("_ptxn")!;
  return { user, txn, body: requests.get(txn) };
}
const baseTime = Date.now() - 120_000;
function eventFor(c: Awaited<ReturnType<typeof checkout>>, changes: any = {}) {
  const n = eventCounter++;
  return {
    event_id: ident("evt", n), event_type: "subscription.created", occurred_at: new Date(baseTime + n * 100).toISOString(),
    data: {
      id: ident("sub", Number(c.txn.slice(-6))), customer_id: ident("ctm", Number(c.txn.slice(-6))), transaction_id: c.txn,
      custom_data: c.body.custom_data, status: "active", collection_mode: "automatic", currency_code: "EUR",
      billing_cycle: { interval: "month", frequency: 1 },
      current_billing_period: { starts_at: new Date(baseTime).toISOString(), ends_at: new Date(Date.now() + 30 * 86_400_000).toISOString() },
      items: c.body.items.map((item: any) => ({ ...item, recurring: true })), scheduled_change: null, ...changes,
    },
  };
}
async function hook(event: any, signature?: string) {
  const body = JSON.stringify(event);
  const r = await api.request("/billing/paddle/webhook", { method: "POST", headers: { "content-type": "application/json",
    "paddle-signature": signature ?? paddle.signPaddlePayload(body, process.env.PADDLE_WEBHOOK_SECRET!) }, body });
  return { status: r.status, json: await r.json() as any };
}
after(() => { paddle._setPaddleFetch(null); db.close(); rmSync(dir, { recursive: true, force: true }); });

test("monthly checkout is opt-in, authenticated, same-origin and explicitly priced", async () => {
  const u = client(); mockProvider(); const before = providerCalls;
  assert.equal((await request(u.id, "POST", "/billing/subscription/checkout", form)).status, 503);
  process.env.PADDLE_SUBSCRIPTIONS = "1";
  assert.equal((await request(null, "POST", "/billing/subscription/checkout", form)).status, 401);
  assert.equal((await request(u.id, "POST", "/billing/subscription/checkout", form, "https://evil.example")).status, 403);
  assert.equal((await request(owner.id, "POST", "/billing/subscription/checkout", form)).status, 409);
  for (const body of [{ ...form, acceptRecurring: false }, { ...form, acceptedPriceEur: 0.01 }, { ...form, planId: "free" }, {}])
    assert.equal((await request(u.id, "POST", "/billing/subscription/checkout", body)).status, 400);
  assert.equal(providerCalls, before);
});

test("server sets monthly terms, reuses the pending checkout, and separates the subscription return page", async () => {
  const c = await checkout(); const before = providerCalls;
  assert.equal(c.body.items[0].price.product_id, process.env.PADDLE_SUBSCRIPTION_PRODUCT_ID);
  assert.notEqual(c.body.items[0].price.product_id, process.env.PADDLE_PRODUCT_ID);
  assert.deepEqual(c.body.items[0].price.billing_cycle, { interval: "month", frequency: 1 });
  assert.deepEqual(c.body.items[0].price.unit_price, { amount: "3900", currency_code: "EUR" });
  assert.equal(c.body.items[0].price.tax_mode, "internal");
  assert.equal(c.body.custom_data.sklubot_user, c.user.id);
  const again = await request(c.user.id, "POST", "/billing/subscription/checkout", form);
  assert.equal(again.status, 200); assert.equal(providerCalls, before);
  assert.equal(new URL((again.json as any).url).searchParams.get("_ptxn"), c.txn);
  assert.equal((await request(c.user.id, "POST", "/billing/subscription/checkout", { ...form, planId: "byok", acceptedPriceEur: 15 })).status, 409);
  assert.equal(subscriptions.get(c.user.id)?.planId, "free", "opening checkout never grants a paid plan");
  const html = await (await site.request(`/paiement?_ptxn=${c.txn}`)).text();
  assert.ok(html.includes("?subscription=success")); assert.ok(!html.includes("?credits=success"));
});

test("signed created/renewal events provision only the bound account and commit one replay receipt", async () => {
  const c = await checkout(), outsider = client(), event = eventFor(c);
  assert.equal((await hook(event, "bad")).status, 400);
  assert.equal(subscriptions.get(c.user.id)?.planId, "free");
  assert.equal((await hook(event)).json.result, "subscription_updated");
  assert.equal(subscriptions.get(c.user.id)?.planId, "included");
  assert.equal(subscriptions.get(outsider.id)?.planId, "free");
  assert.equal((await hook(event)).json.duplicate, true);
  assert.equal(q.get<{ n: number }>("SELECT count(*) n FROM admin_audit WHERE target_id=? AND action='subscription'", c.user.id)?.n, 1);
  const renewal = eventFor(c); renewal.event_type = "subscription.updated";
  delete (renewal.data as any).transaction_id;
  renewal.data.current_billing_period.ends_at = new Date(Date.now() + 60 * 86_400_000).toISOString();
  assert.equal((await hook(renewal)).status, 200);
  assert.equal(subscriptions.get(c.user.id)?.periodEnd, Date.parse(renewal.data.current_billing_period.ends_at));
});

test("out-of-order and malformed events cannot provision another user or overwrite newer state", async () => {
  const c = await checkout(), created = eventFor(c), update = eventFor(c); update.event_type = "subscription.updated";
  assert.equal((await hook(update)).status, 503);
  assert.equal(q.get("SELECT 1 FROM billing_events WHERE event_id=?", update.event_id), undefined);
  const altered = structuredClone(created); altered.data.custom_data.sklubot_user = client().id;
  assert.equal((await hook(altered)).status, 503);
  const underpaid = structuredClone(created); underpaid.data.items[0].price.unit_price.amount = "1";
  assert.equal((await hook(underpaid)).status, 503);
  assert.equal((await hook(created)).status, 200);
  assert.equal((await hook(update)).status, 200);
  const stale = eventFor(c); stale.event_type = "subscription.updated"; stale.occurred_at = created.occurred_at;
  stale.data.status = "paused"; stale.data.current_billing_period = null as any;
  assert.equal((await hook(stale)).json.result, "stale");
  assert.equal(subscriptions.get(c.user.id)?.status, "active");
});

test("repeated past-due updates do not reset grace or unsuspend an unpaid account", async () => {
  const c = await checkout(); await hook(eventFor(c));
  hostedSettings.save({ graceDays: 0 }, owner.id);
  const late = eventFor(c, { status: "past_due" }); late.event_type = "subscription.past_due";
  assert.equal((await hook(late)).status, 200);
  const grace = subscriptions.get(c.user.id)!.graceEndsAt;
  hostedTick(); assert.equal(subscriptions.get(c.user.id)?.status, "suspended");
  const details = eventFor(c, { status: "past_due" }); details.event_type = "subscription.updated";
  await hook(details);
  assert.equal(subscriptions.get(c.user.id)?.status, "suspended");
  assert.equal(subscriptions.get(c.user.id)?.graceEndsAt, grace);
  const paid = eventFor(c); paid.event_type = "subscription.updated"; await hook(paid);
  assert.equal(subscriptions.get(c.user.id)?.status, "active");
});

test("scheduled cancellation preserves access, effective cancellation suspends, and an old binding cannot reclaim access", async () => {
  const c = await checkout(); const created = eventFor(c); await hook(created);
  const scheduled = eventFor(c, { scheduled_change: { action: "cancel", effective_at: created.data.current_billing_period.ends_at } });
  scheduled.event_type = "subscription.updated"; await hook(scheduled);
  assert.equal(subscriptions.get(c.user.id)?.status, "active");
  const canceled = eventFor(c, { status: "canceled", current_billing_period: null }); canceled.event_type = "subscription.canceled";
  await hook(canceled); assert.equal(subscriptions.get(c.user.id)?.status, "suspended");
  const view = await request(c.user.id, "GET", "/billing/subscription");
  assert.equal(view.status, 200); assert.equal((view.json as any).managed, false); assert.equal((view.json as any).enabled, true);
  const replacement = await checkout(c.user); await hook(eventFor(replacement));
  const old = eventFor(c); old.event_type = "subscription.updated";
  assert.equal((await hook(old)).json.result, "stale");
  assert.notEqual(subscriptions.get(c.user.id)?.externalRef, created.data.id);
});

test("a timeout stays uncertain across attempts; a matching signed created event can reconcile it", async () => {
  const u = client(); let body: any; const before = providerCalls;
  paddle._setPaddleFetch(async (_url, init) => { providerCalls++; body = JSON.parse(String(init.body)); throw new Error("connection lost after accept"); });
  assert.equal((await request(u.id, "POST", "/billing/subscription/checkout", form)).status, 502);
  assert.equal((await request(u.id, "POST", "/billing/subscription/checkout", form)).status, 409);
  assert.equal(providerCalls, before + 1);
  const event = eventFor({ user: u, body, txn: ident("txn", counter++) });
  assert.equal((await hook(event)).status, 200);
  assert.equal(subscriptions.get(u.id)?.status, "active");
});

test("management uses the account binding, strips autologin tokens and cannot unlock unrelated writes", async () => {
  const c = await checkout(), created = eventFor(c); await hook(created);
  subscriptions.update(c.user.id, { status: "suspended" });
  paddle._setPaddleFetch(async (url, init) => {
    assert.equal(init.method, "GET"); assert.equal(url, `https://sandbox-api.paddle.com/subscriptions/${created.data.id}`);
    return Response.json({ data: { id: created.data.id, customer_id: created.data.customer_id,
      management_urls: { cancel: `https://sandbox-buyer-portal.paddle.com/subscriptions/${created.data.id}/cancel?token=must-not-leak&unexpected=secret#token` } } });
  });
  const portal = await request(c.user.id, "POST", "/billing/subscription/portal", { userId: client().id, subscriptionId: "not-used" });
  assert.equal(portal.status, 200); assert.equal(portal.headers.get("cache-control"), "no-store");
  assert.equal((portal.json as any).url, `https://sandbox-buyer-portal.paddle.com/subscriptions/${created.data.id}/cancel`);
  assert.equal((await request(client().id, "POST", "/billing/subscription/portal", { userId: c.user.id })).status, 404);
  assert.equal((await request(c.user.id, "POST", "/bots", { name: "Must stay forbidden" })).status, 403);
});

test("webhook updates roll back the binding, entitlement and receipt together when auditing fails", async () => {
  const c = await checkout(), event = eventFor(c);
  q.run("CREATE TRIGGER test_fail_subscription_audit BEFORE INSERT ON admin_audit WHEN NEW.action='subscription' BEGIN SELECT RAISE(ABORT,'test failure'); END");
  try { assert.throws(() => handleSubscriptionEvent(event), /test failure/); }
  finally { q.run("DROP TRIGGER test_fail_subscription_audit"); }
  assert.equal(subscriptions.get(c.user.id)?.planId, "free");
  assert.equal(q.get("SELECT 1 FROM paddle_subscriptions WHERE id=?", event.data.id), undefined);
  assert.equal(q.get("SELECT 1 FROM billing_events WHERE event_id=?", event.event_id), undefined);
  assert.equal((await hook(event)).json.result, "subscription_updated");
});

test("operator suspensions survive paid webhooks; a manual conversion cannot orphan online billing", async () => {
  const c = await checkout(); await hook(eventFor(c));
  const actor = { id: owner.id, label: owner.email };
  adminActions.setStatus(actor, c.user.id, "suspended");
  const renewal = eventFor(c); renewal.event_type = "subscription.updated";
  await hook(renewal); assert.equal(subscriptions.get(c.user.id)?.status, "suspended");
  assert.throws(() => adminActions.markPaid(actor, c.user.id, Date.now() + 86_400_000), /reconcile/);
  assert.throws(() => adminActions.setPlan(actor, c.user.id, "byok"), /reconcile/);
  assert.throws(() => adminActions.extendTrial(actor, c.user.id, 7), /reconcile/);
  assert.throws(() => adminActions.setOperator(actor, c.user.id, true), /reconcile/);
  assert.equal(subscriptions.get(c.user.id)?.provider, "paddle");
  adminActions.setStatus(actor, c.user.id, "active");
  assert.equal(q.get<{ operator_hold: number }>("SELECT operator_hold FROM subscriptions WHERE user_id=?", c.user.id)?.operator_hold, 0);
});

test("database deletion guard preserves payment bindings until cancellation is confirmed", async () => {
  const c = await checkout(); const created = eventFor(c); await hook(created);
  assert.throws(() => q.run("DELETE FROM users WHERE id=?", c.user.id), /reconcile/);
  assert.ok(users.byId(c.user.id)); assert.ok(q.get("SELECT 1 FROM paddle_subscriptions WHERE id=?", created.data.id));
  const canceled = eventFor(c, { status: "canceled", current_billing_period: null }); canceled.event_type = "subscription.canceled";
  await hook(canceled);
  q.run("DELETE FROM users WHERE id=?", c.user.id); assert.equal(users.byId(c.user.id), null);
});

test("modern management links retain only the bound subscription, never authentication or arbitrary redirects", async () => {
  const c = await checkout(), created = eventFor(c); await hook(created);
  const base = `https://sandbox-customer-portal.paddle.com/${ident("cpl", 1)}`;
  let link = `${base}?token=private&action=cancel_subscription&subscription_id=${created.data.id}&redirect=https://evil.example#private`;
  paddle._setPaddleFetch(async () => Response.json({ data: { id: created.data.id, customer_id: created.data.customer_id, management_urls: { cancel: link } } }));
  const result = await request(c.user.id, "POST", "/billing/subscription/portal", {});
  assert.equal(result.status, 200);
  assert.equal((result.json as any).url, `${base}?action=cancel_subscription&subscription_id=${created.data.id}`);
  for (const bad of [
    `https://customer-portal.paddle.com/${ident("cpl",1)}?subscription_id=${created.data.id}`,
    `${base}?subscription_id=${ident("sub",999)}`, `https://evil.example/subscriptions/${created.data.id}/cancel`,
    `http://sandbox-buyer-portal.paddle.com/subscriptions/${created.data.id}/cancel`,
    `https://user:pass@sandbox-buyer-portal.paddle.com/subscriptions/${created.data.id}/cancel`,
  ]) { link = bad; assert.equal((await request(c.user.id, "POST", "/billing/subscription/portal", {})).status, 502); }
});

const cancelPath = "/billing/subscription/checkout/cancel";
const checkoutRow = (transactionId: string) => q.get<any>("SELECT * FROM paddle_subscription_checkouts WHERE transaction_id=?", transactionId);
const cancelAudits = (userId: string) => q.all<{ actor_id: string; target_id: string; detail: string }>(
  "SELECT actor_id,target_id,detail FROM admin_audit WHERE target_id=? AND action='subscription-checkout-canceled'", userId);

test("canceling a checkout requires an explicit confirmation, the session account and the same origin", async () => {
  const c = await checkout(), outsider = client(), before = providerCalls, row = checkoutRow(c.txn);
  assert.equal((await request(null, "POST", cancelPath, { confirm: true })).status, 401);
  assert.equal((await request(c.user.id, "POST", cancelPath, { confirm: true }, "https://evil.example")).status, 403);
  for (const body of [undefined, {}, { confirm: false }, { confirm: "true" }, { confirm: 1 }])
    assert.equal((await request(c.user.id, "POST", cancelPath, body)).status, 409);
  const changedAccount = await request(c.user.id, "POST", cancelPath, { confirm: true }, process.env.PUBLIC_URL!, { "x-sklubot-account": outsider.id });
  assert.equal(changedAccount.status, 409); assert.equal((changedAccount.json as any).code, "account_changed");
  assert.equal((await request(outsider.id, "POST", cancelPath, { confirm: true, userId: c.user.id, transactionId: c.txn })).status, 409);
  assert.equal(providerCalls, before, "rejected browser requests never call the payment provider");
  assert.deepEqual(checkoutRow(c.txn), row); assert.deepEqual(cancelAudits(c.user.id), []);
});

test("confirmed unpaid cancellation closes only the authenticated account's checkout and preserves its history", async () => {
  const c = await checkout(), other = await checkout(), before = subscriptions.get(c.user.id), methods: string[] = [];
  paddle._setPaddleFetch(async (url, init) => {
    methods.push(init.method!);
    assert.equal(url, `https://sandbox-api.paddle.com/transactions/${c.txn}`);
    assert.deepEqual(JSON.parse(String(init.body)), { status: "canceled" });
    return Response.json({ data: { id: c.txn, status: "canceled", subscription_id: null } });
  });
  assert.equal(((await request(c.user.id, "GET", "/billing/subscription")).json as any).canCancelCheckout, true);
  const result = await request(c.user.id, "POST", cancelPath, { confirm: true, userId: other.user.id, transactionId: other.txn });
  assert.equal(result.status, 200); assert.deepEqual(result.json, { ok: true }); assert.equal(result.headers.get("cache-control"), "no-store");
  assert.deepEqual(methods, ["PATCH"]);
  assert.equal(checkoutRow(c.txn)?.state, "closed"); assert.equal(checkoutRow(other.txn)?.state, "open");
  assert.equal(checkoutRow(c.txn)?.transaction_id, c.txn); assert.ok(checkoutRow(c.txn)?.checkout_url);
  assert.deepEqual(subscriptions.get(c.user.id), before, "canceling an unpaid checkout never grants or removes an entitlement");
  assert.deepEqual(cancelAudits(c.user.id).map(row => ({ ...row })), [{ actor_id: c.user.id, target_id: c.user.id, detail: c.txn }]);
  assert.deepEqual(cancelAudits(other.user.id), []);
  assert.equal((await request(c.user.id, "POST", cancelPath, { confirm: true })).status, 409);
  assert.deepEqual(methods, ["PATCH"], "a closed checkout cannot trigger another provider cancellation");
  const replacement = await checkout(c.user);
  assert.notEqual(replacement.txn, c.txn); assert.equal(checkoutRow(c.txn)?.state, "closed");
  assert.equal(checkoutRow(replacement.txn)?.state, "open");
});

for (const lost of [false, true]) test(`cancellation reconciles a ${lost ? "lost PATCH response" : "PATCH conflict"} by reading the exact transaction`, async () => {
  const c = await checkout(), methods: string[] = [];
  paddle._setPaddleFetch(async (url, init) => {
    methods.push(init.method!); assert.equal(url, `https://sandbox-api.paddle.com/transactions/${c.txn}`);
    if (init.method === "PATCH") {
      if (lost) throw new Error("connection lost after cancellation");
      return Response.json({ error: { code: "transaction_canceled" } }, { status: 409 });
    }
    assert.equal(init.method, "GET"); assert.equal(init.body, undefined);
    return Response.json({ data: { id: c.txn, status: "canceled", subscription_id: null } });
  });
  const result = await request(c.user.id, "POST", cancelPath, { confirm: true });
  assert.equal(result.status, 200); assert.deepEqual(methods, ["PATCH", "GET"]);
  assert.equal(checkoutRow(c.txn)?.state, "closed"); assert.equal(cancelAudits(c.user.id).length, 1);
});

test("failed, paid, linked or unidentifiable transactions never release a checkout", async context => {
  const scenarios = [
    { name: "network failure", response: (_txn: string) => { throw new Error("provider unavailable"); } },
    { name: "non-success HTTP response", response: (txn: string) => Response.json({ data: { id: txn, status: "canceled", subscription_id: null } }, { status: 503 }) },
    { name: "completed payment", response: (txn: string) => Response.json({ data: { id: txn, status: "completed", subscription_id: null } }) },
    { name: "linked subscription", response: (txn: string) => Response.json({ data: { id: txn, status: "canceled", subscription_id: ident("sub", 999) } }) },
    { name: "missing subscription link field", response: (txn: string) => Response.json({ data: { id: txn, status: "canceled" } }) },
    { name: "different transaction", response: (_txn: string) => Response.json({ data: { id: ident("txn", 999), status: "canceled", subscription_id: null } }) },
    { name: "malformed provider response", response: (_txn: string) => new Response("not JSON", { status: 200 }) },
  ];
  for (const scenario of scenarios) await context.test(scenario.name, async () => {
    const c = await checkout(), row = checkoutRow(c.txn), entitlement = subscriptions.get(c.user.id), methods: string[] = [];
    paddle._setPaddleFetch(async (url, init) => {
      assert.equal(url, `https://sandbox-api.paddle.com/transactions/${c.txn}`); methods.push(init.method!);
      return scenario.response(c.txn);
    });
    const result = await request(c.user.id, "POST", cancelPath, { confirm: true });
    assert.equal(result.status, 502, JSON.stringify(result.json)); assert.equal((result.json as any).code, "reconciliation_required");
    assert.deepEqual(methods, ["PATCH", "GET"]); assert.deepEqual(checkoutRow(c.txn), row);
    assert.deepEqual(cancelAudits(c.user.id), []); assert.deepEqual(subscriptions.get(c.user.id), entitlement);
    assert.throws(() => q.run("DELETE FROM users WHERE id=?", c.user.id), /reconcile/);
  });
});

test("checkout closure and its audit roll back together and recover after provider cancellation succeeded", async () => {
  const c = await checkout(), row = checkoutRow(c.txn), methods: string[] = [];
  let providerCanceled = false;
  paddle._setPaddleFetch(async (url, init) => {
    methods.push(init.method!); assert.equal(url, `https://sandbox-api.paddle.com/transactions/${c.txn}`);
    if (init.method === "PATCH" && providerCanceled) return Response.json({ error: { code: "already_canceled" } }, { status: 409 });
    providerCanceled = true;
    return Response.json({ data: { id: c.txn, status: "canceled", subscription_id: null } });
  });
  q.run("CREATE TRIGGER test_fail_checkout_cancel_audit BEFORE INSERT ON admin_audit WHEN NEW.action='subscription-checkout-canceled' BEGIN SELECT RAISE(ABORT,'cancel audit failure'); END");
  try { await assert.rejects(() => cancelSubscriptionCheckout(c.user, true), /cancel audit failure/); }
  finally { q.run("DROP TRIGGER test_fail_checkout_cancel_audit"); }
  assert.equal(providerCanceled, true); assert.deepEqual(checkoutRow(c.txn), row); assert.deepEqual(cancelAudits(c.user.id), []);
  assert.throws(() => q.run("DELETE FROM users WHERE id=?", c.user.id), /reconcile/);
  assert.equal((await request(c.user.id, "POST", cancelPath, { confirm: true })).status, 200);
  assert.deepEqual(methods, ["PATCH", "PATCH", "GET"]); assert.equal(checkoutRow(c.txn)?.state, "closed");
  assert.equal(cancelAudits(c.user.id).length, 1);
});

test("a paid webhook arriving during cancellation cannot be overwritten by the cancellation response", async () => {
  const c = await checkout();
  let entered!: () => void, release!: () => void;
  const started = new Promise<void>(resolve => { entered = resolve; }), gate = new Promise<void>(resolve => { release = resolve; });
  paddle._setPaddleFetch(async (url, init) => {
    assert.equal(url, `https://sandbox-api.paddle.com/transactions/${c.txn}`); assert.equal(init.method, "PATCH");
    entered(); await gate;
    return Response.json({ data: { id: c.txn, status: "canceled", subscription_id: null } });
  });
  const canceling = request(c.user.id, "POST", cancelPath, { confirm: true });
  try {
    await started;
    assert.equal((await hook(eventFor(c))).json.result, "subscription_updated");
    assert.equal(checkoutRow(c.txn)?.state, "bound");
  } finally { release(); }
  assert.equal((await canceling).status, 409);
  assert.equal(checkoutRow(c.txn)?.state, "bound"); assert.equal(subscriptions.get(c.user.id)?.status, "active");
  assert.deepEqual(cancelAudits(c.user.id), []);
});

test("simultaneous checkout requests reserve one durable row and create one provider transaction", async () => {
  const u = client(), before = providerCalls, txn = ident("txn", counter++);
  let entered!: () => void, release!: () => void;
  const started = new Promise<void>(resolve => { entered = resolve; }), gate = new Promise<void>(resolve => { release = resolve; });
  paddle._setPaddleFetch(async (url, init) => {
    providerCalls++; assert.equal(url, "https://sandbox-api.paddle.com/transactions"); assert.equal(init.method, "POST");
    entered(); await gate;
    return Response.json({ data: { id: txn, checkout: { url: `https://bots.example.test/paiement?_ptxn=${txn}` } } }, { status: 201 });
  });
  const first = request(u.id, "POST", "/billing/subscription/checkout", form);
  try {
    await started;
    const second = await request(u.id, "POST", "/billing/subscription/checkout", form);
    assert.equal(second.status, 409); assert.equal((second.json as any).code, "reconciliation_required");
    assert.equal(q.get<{ state: string }>("SELECT state FROM paddle_subscription_checkouts WHERE user_id=?", u.id)?.state, "creating");
    assert.equal(q.get<{ n: number }>("SELECT count(*) n FROM paddle_subscription_checkouts WHERE user_id=?", u.id)?.n, 1);
    assert.equal(providerCalls, before + 1);
  } finally { release(); }
  const completed = await first;
  assert.equal(completed.status, 200); assert.equal(checkoutRow(txn)?.state, "open");
  assert.deepEqual((await request(u.id, "POST", "/billing/subscription/checkout", form)).json, completed.json);
  assert.equal(providerCalls, before + 1); assert.equal(subscriptions.get(u.id)?.planId, "free");
});

test("missing or invalid subscription products disable monthly checkout without falling back to the credits product", async () => {
  const configured = process.env.PADDLE_SUBSCRIPTION_PRODUCT_ID, u = client(), before = providerCalls;
  mockProvider(); assert.ok(paddle.paddleKeys(), "the separate credits configuration remains valid");
  try {
    for (const product of [undefined, "", "pro_invalid"]) {
      if (product === undefined) delete process.env.PADDLE_SUBSCRIPTION_PRODUCT_ID;
      else process.env.PADDLE_SUBSCRIPTION_PRODUCT_ID = product;
      const view = await request(u.id, "GET", "/billing/subscription");
      assert.equal(view.status, 200); assert.equal((view.json as any).enabled, false);
      const result = await request(u.id, "POST", "/billing/subscription/checkout", form);
      assert.equal(result.status, 503); assert.equal((result.json as any).code, "payments_off");
      assert.equal(paddle.paddleKeys()?.productId, process.env.PADDLE_PRODUCT_ID);
    }
  } finally {
    if (configured === undefined) delete process.env.PADDLE_SUBSCRIPTION_PRODUCT_ID;
    else process.env.PADDLE_SUBSCRIPTION_PRODUCT_ID = configured;
  }
  assert.equal(providerCalls, before);
  assert.equal(q.get("SELECT 1 FROM paddle_subscription_checkouts WHERE user_id=?", u.id), undefined);
});

test("an operator hold applied before subscription.created survives payment and cancellation until explicitly lifted", async () => {
  const c = await checkout(), actor = { id: owner.id, label: owner.email };
  adminActions.setStatus(actor, c.user.id, "suspended");
  assert.equal(q.get<{ operator_hold: number }>("SELECT operator_hold FROM subscriptions WHERE user_id=?", c.user.id)?.operator_hold, 1);
  assert.equal((await hook(eventFor(c))).json.result, "subscription_updated");
  assert.equal(subscriptions.get(c.user.id)?.status, "suspended");
  const canceled = eventFor(c, { status: "canceled", current_billing_period: null }); canceled.event_type = "subscription.canceled";
  assert.equal((await hook(canceled)).json.result, "subscription_updated");
  assert.equal(checkoutRow(c.txn)?.state, "closed");
  const view = await request(c.user.id, "GET", "/billing/subscription");
  assert.equal((view.json as any).managed, false); assert.equal((view.json as any).enabled, false);
  const before = providerCalls, held = await request(c.user.id, "POST", "/billing/subscription/checkout", form);
  assert.equal(held.status, 403); assert.equal((held.json as any).code, "operator_hold"); assert.equal(providerCalls, before);
  adminActions.setStatus(actor, c.user.id, "active");
  assert.equal(q.get<{ operator_hold: number }>("SELECT operator_hold FROM subscriptions WHERE user_id=?", c.user.id)?.operator_hold, 0);
  assert.equal(((await request(c.user.id, "GET", "/billing/subscription")).json as any).enabled, true);
  assert.notEqual((await checkout(c.user)).txn, c.txn);
});

test("a new cancellation event from an old subscription cannot undo an operator's later free-plan assignment", async () => {
  const c = await checkout(); await hook(eventFor(c));
  const canceled = eventFor(c, { status: "canceled", current_billing_period: null }); canceled.event_type = "subscription.canceled";
  await hook(canceled);
  adminActions.setPlan({ id: owner.id, label: owner.email }, c.user.id, "free");
  const assigned = subscriptions.get(c.user.id), audits = q.get<{ n: number }>("SELECT count(*) n FROM admin_audit WHERE target_id=? AND action='subscription'", c.user.id)?.n;
  assert.equal(assigned?.planId, "free");
  const late = eventFor(c, { status: "canceled", current_billing_period: null }); late.event_type = "subscription.canceled";
  assert.notEqual(late.event_id, canceled.event_id);
  assert.equal((await hook(late)).json.result, "stale"); assert.deepEqual(subscriptions.get(c.user.id), assigned);
  assert.equal(q.get<{ n: number }>("SELECT count(*) n FROM admin_audit WHERE target_id=? AND action='subscription'", c.user.id)?.n, audits);
  assert.ok(q.get("SELECT 1 FROM billing_events WHERE event_id=?", late.event_id));
});

test("a late transaction response cannot reopen a checkout already closed by signed webhooks", async () => {
  const u = client(), txn = ident("txn", counter++);
  let createdResult, canceledResult;
  paddle._setPaddleFetch(async (_url, init) => {
    const c = { user: u, txn, body: JSON.parse(String(init.body)) };
    createdResult = (await hook(eventFor(c))).json.result;
    const canceled = eventFor(c, { status: "canceled", current_billing_period: null });
    canceled.event_type = "subscription.canceled";
    canceledResult = (await hook(canceled)).json.result;
    return Response.json({ data: { id: txn, checkout: { url: `https://bots.example.test/paiement?_ptxn=${txn}` } } }, { status: 201 });
  });
  const result = await request(u.id, "POST", "/billing/subscription/checkout", form);
  assert.equal(createdResult, "subscription_updated");
  assert.equal(canceledResult, "subscription_updated");
  assert.equal(result.status, 409);
  assert.equal((result.json as any).code, "reconciliation_required");
  assert.equal((result.json as any).url, undefined);
  assert.equal(checkoutRow(txn)?.state, "closed");
  assert.equal(subscriptions.get(u.id)?.status, "suspended");
  assert.notEqual((await checkout(u)).txn, txn);
});

test("reopening a stored checkout checks the site, product and transaction without creating another charge", async () => {
  const c = await checkout(), other = await checkout(), before = providerCalls;
  const row = checkoutRow(c.txn), original = row.checkout_url;
  const save = (link: string, product = row.product_id) => q.run(
    "UPDATE paddle_subscription_checkouts SET checkout_url=?, product_id=? WHERE id=?", link, product, row.id);
  for (const [link, product] of [
    [original.replace("bots.example.test", "old.example.test"), row.product_id],
    [original.replace(c.txn, other.txn), row.product_id],
    [original + "&_ptxn=" + c.txn, row.product_id],
    [original, ident("pro", 999)],
  ]) {
    save(link, product);
    const result = await request(c.user.id, "POST", "/billing/subscription/checkout", form);
    assert.equal(result.status, 409);
    assert.equal((result.json as any).code, "reconciliation_required");
    assert.equal((result.json as any).url, undefined);
    const view = (await request(c.user.id, "GET", "/billing/subscription")).json as any;
    assert.equal(view.reconciliationRequired, true);
    assert.equal(view.canCancelCheckout, true);
    assert.equal(checkoutRow(c.txn)?.state, "open");
  }
  save(original + "&unexpected=discard");
  const valid = await request(c.user.id, "POST", "/billing/subscription/checkout", form);
  assert.equal(valid.status, 200);
  assert.equal((valid.json as any).url, original);
  assert.equal(providerCalls, before);
  assert.equal(checkoutRow(other.txn)?.state, "open");
  assert.equal(subscriptions.get(c.user.id)?.planId, "free");
});

test("an operator hold during checkout creation blocks the link while preserving unpaid cancellation", async () => {
  const user = client(), txn = ident("txn", counter++);
  paddle._setPaddleFetch(async () => {
    adminActions.setStatus({ id: owner.id, label: owner.email }, user.id, "suspended");
    return Response.json({ data: { id: txn, checkout: { url: `https://bots.example.test/paiement?_ptxn=${txn}` } } }, { status: 201 });
  });
  const result = await request(user.id, "POST", "/billing/subscription/checkout", form);
  assert.equal(result.status, 403);
  assert.equal((result.json as any).code, "operator_hold");
  assert.equal((result.json as any).url, undefined);
  assert.equal(checkoutRow(txn)?.state, "open");
  assert.equal(((await request(user.id, "GET", "/billing/subscription")).json as any).canCancelCheckout, true);
});

// ── A payment request the provider refused, or whose answer was lost ─────────────────────────────────────────────
const pendingRow = (userId: string) => q.get<any>("SELECT * FROM paddle_subscription_checkouts WHERE user_id=? ORDER BY rowid DESC LIMIT 1", userId);
const auditOf = (userId: string, action: string) => q.all<{ actor_id: string; detail: string }>("SELECT actor_id,detail FROM admin_audit WHERE target_id=? AND action=? ORDER BY id", userId, action);
const paddleAnswers = (status: number, body: unknown) => paddle._setPaddleFetch(async () => typeof body === "string" ? new Response(body, { status }) : Response.json(body, { status }));
const reconcile = (userId: string, as: string | null = owner.id) => request(as, "POST", `/admin/customers/${userId}/reconcile-checkout`, {});
/** A request whose answer never came back, made `minutes` ago. */
async function lost(minutes: number) {
  const user = client();
  let body: any;
  paddle._setPaddleFetch(async (_url, init) => { body = JSON.parse(String(init.body)); throw new Error("connection lost"); });
  assert.equal((await request(user.id, "POST", "/billing/subscription/checkout", form)).status, 502);
  q.run("UPDATE paddle_subscription_checkouts SET created_at=?, updated_at=? WHERE user_id=?", Date.now() - minutes * 60_000, Date.now() - minutes * 60_000, user.id);
  return { user, txn: ident("txn", counter++), body, row: pendingRow(user.id) };
}
/** Paddle's list of transactions, by pages, and its answer to a cancellation. */
function paddleHas(pages: any[][], opts: { cancel?: "canceled" | "completed"; status?: number; meta?: (page: number) => unknown } = {}) {
  const calls: { method: string; url: URL }[] = [];
  paddle._setPaddleFetch(async (raw, init) => {
    const url = new URL(raw); calls.push({ method: init.method!, url });
    assert.equal(url.origin, "https://sandbox-api.paddle.com");
    if (url.pathname === "/transactions") {
      assert.equal(init.method, "GET");
      if (opts.status) return Response.json({ error: { type: "api_error", code: "internal_error" } }, { status: opts.status });
      const page = Number(url.searchParams.get("after") ?? 0), next = new URL(url); next.searchParams.set("after", String(page + 1));
      return Response.json({ data: pages[page] ?? [], meta: opts.meta ? opts.meta(page) : { pagination: { per_page: 30, next: next.href, has_more: page < pages.length - 1, estimated_total: 1 } } });
    }
    return Response.json({ data: { id: url.pathname.split("/")[2], status: opts.cancel ?? "canceled", subscription_id: null } });
  });
  return calls;
}

for (const status of [400, 401, 403, 404, 422, 429]) test(`a refusal by the payment service (${status}) releases the request: the customer can try again`, async () => {
  const u = client();
  paddleAnswers(status, { error: { type: "request_error", code: "refused", detail: "fixture" } });
  const refused = await request(u.id, "POST", "/billing/subscription/checkout", form);
  assert.equal(refused.status, 502); assert.equal((refused.json as any).code, "provider_unavailable");
  assert.equal(pendingRow(u.id).state, "closed"); assert.equal(pendingRow(u.id).transaction_id, null);
  assert.match(auditOf(u.id, "subscription-checkout-refused")[0]!.detail, new RegExp(String(status)));
  assert.equal(((await request(u.id, "GET", "/billing/subscription")).json as any).reconciliationRequired, false);
  const again = await checkout(u);
  assert.equal(checkoutRow(again.txn)?.state, "open");
});

test("an answer that does not say what happened keeps the request waiting for a check", async () => {
  const cases: [number, unknown][] = [[408, { error: { code: "timeout" } }], [500, { error: { code: "internal_error" } }], [503, "unavailable"],
    [409, { error: { code: "conflict" } }], [403, "<html>refused by something else</html>"], [201, "not JSON"], [201, { data: {} }]];
  for (const [status, body] of cases) {
    const u = client(); paddleAnswers(status, body);
    const r = await request(u.id, "POST", "/billing/subscription/checkout", form);
    assert.equal((r.json as any).code, "reconciliation_required", `${status}`);
    assert.equal(pendingRow(u.id).state, "uncertain", `${status}`);
    assert.equal((await request(u.id, "POST", "/billing/subscription/checkout", form)).status, 409);
  }
});

test("repeated refusals are limited: the customer waits before asking the payment service again", async () => {
  const u = client(); let calls = 0;
  paddle._setPaddleFetch(async () => { calls++; return Response.json({ error: { code: "refused" } }, { status: 403 }); });
  for (let i = 0; i < 10; i++) assert.equal((await request(u.id, "POST", "/billing/subscription/checkout", form)).status, 502);
  const r = await request(u.id, "POST", "/billing/subscription/checkout", form);
  assert.equal(r.status, 429); assert.equal((r.json as any).code, "throttled"); assert.equal(calls, 10);
});

for (const [name, link] of [["missing", null], ["unexpected", "https://elsewhere.example/paiement?_ptxn=txn"]] as const)
  test(`a transaction created with a ${name} payment link keeps its id, and can be canceled`, async () => {
    const u = client(), txn = ident("txn", counter++);
    paddleAnswers(201, { data: { id: txn, checkout: { url: link } } });
    assert.equal((await request(u.id, "POST", "/billing/subscription/checkout", form)).status, 502);
    assert.equal(checkoutRow(txn)?.state, "uncertain"); assert.equal(checkoutRow(txn)?.user_id, u.id);
    assert.equal(((await request(u.id, "GET", "/billing/subscription")).json as any).canCancelCheckout, true);
    paddleHas([]);
    assert.equal((await request(u.id, "POST", cancelPath, { confirm: true })).status, 200);
    assert.equal(checkoutRow(txn)?.state, "closed");
    assert.equal(checkoutRow((await checkout(u)).txn)?.state, "open");
  });

test("an operator check closes a request the payment service does not know, and unblocks the account", async () => {
  const l = await lost(30), actor = { id: owner.id, label: owner.email };
  assert.throws(() => adminActions.setPlan(actor, l.user.id, "byok"), /reconcile/);
  assert.equal(((await request(owner.id, "GET", "/admin/customers")).json as any).customers.find((c: any) => c.id === l.user.id).checkoutToCheck, true);
  // Another transaction made at the same time, for another request, is not this one's.
  const calls = paddleHas([[{ id: ident("txn", 901), status: "ready", subscription_id: null, custom_data: { sklubot_checkout: "sch_other" } }], [{ id: ident("txn", 902), status: "completed", subscription_id: null, custom_data: null }]]);
  const r = await reconcile(l.user.id);
  assert.equal(r.status, 200, JSON.stringify(r.json)); assert.equal((r.json as any).checkout, "closed");
  assert.deepEqual(calls.map(c => c.method), ["GET", "GET"], "every page is read before concluding");
  const from = Date.parse(calls[0]!.url.searchParams.get("created_at[GTE]")!), to = Date.parse(calls[0]!.url.searchParams.get("created_at[LTE]")!);
  assert.ok(from < l.row.created_at && to > l.row.created_at, "the time the request was made is inside the period asked for");
  assert.equal(pendingRow(l.user.id).state, "closed");
  assert.equal(auditOf(l.user.id, "subscription-checkout-check").at(-1)!.actor_id, owner.id);
  assert.equal(((await request(owner.id, "GET", "/admin/customers")).json as any).customers.find((c: any) => c.id === l.user.id).checkoutToCheck, undefined);
  adminActions.setPlan(actor, l.user.id, "byok");
  assert.equal(subscriptions.get(l.user.id)?.planId, "byok");
});

test("an operator check cancels the unpaid transaction it finds before closing the request", async () => {
  const l = await lost(1);
  const calls = paddleHas([[{ id: l.txn, status: "ready", subscription_id: null, custom_data: l.body.custom_data }]]);
  assert.equal(((await reconcile(l.user.id)).json as any).checkout, "closed");
  assert.deepEqual(calls.map(c => `${c.method} ${c.url.pathname}`), ["GET /transactions", `PATCH /transactions/${l.txn}`]);
  assert.equal(checkoutRow(l.txn)?.state, "closed"); assert.match(auditOf(l.user.id, "subscription-checkout-check").at(-1)!.detail, new RegExp(l.txn));
  assert.equal(checkoutRow((await checkout(l.user)).txn)?.state, "open");
});

test("an operator check never closes a paid request: it is attached, and its notification then opens the plan", async () => {
  const l = await lost(30);
  paddleHas([[{ id: l.txn, status: "completed", subscription_id: ident("sub", 777), custom_data: l.body.custom_data }]]);
  const r = await reconcile(l.user.id);
  assert.equal(r.status, 200); assert.equal((r.json as any).checkout, "kept");
  assert.equal(checkoutRow(l.txn)?.state, "uncertain"); assert.equal(checkoutRow(l.txn)?.id, l.row.id);
  assert.throws(() => q.run("DELETE FROM users WHERE id=?", l.user.id), /reconcile/);
  assert.equal((await hook(eventFor({ user: l.user, body: l.body, txn: l.txn }))).json.result, "subscription_updated");
  assert.equal(checkoutRow(l.txn)?.state, "bound"); assert.equal(subscriptions.get(l.user.id)?.status, "active");
  assert.equal((await reconcile(l.user.id)).status, 409, "a bound subscription has nothing left to check");
});

test("an operator check concludes nothing when the payment service does not answer completely", async context => {
  const scenarios: [string, () => void][] = [
    ["service unavailable", () => { paddleHas([], { status: 503 }); }],
    ["connection lost", () => { paddle._setPaddleFetch(async () => { throw new Error("connection lost"); }); }],
    ["page count missing", () => { paddleHas([[]], { meta: () => ({}) }); }],
    ["next page elsewhere", () => { paddleHas([[], []], { meta: () => ({ pagination: { has_more: true, next: "https://elsewhere.example/transactions?after=1" } }) }); }],
    ["endless pages", () => { paddleHas([[]], { meta: page => ({ pagination: { has_more: true, next: `https://sandbox-api.paddle.com/transactions?after=${page + 1}` } }) }); }],
  ];
  for (const [name, provider] of scenarios) await context.test(name, async () => {
    const l = await lost(30); provider();
    const r = await reconcile(l.user.id);
    assert.equal(r.status, 502); assert.equal((r.json as any).code, "provider_unavailable");
    assert.deepEqual(pendingRow(l.user.id), l.row);
  });
  await context.test("cancellation not confirmed", async () => {
    const l = await lost(30);
    paddleHas([[{ id: l.txn, status: "ready", subscription_id: null, custom_data: l.body.custom_data }]], { cancel: "completed" });
    assert.equal((await reconcile(l.user.id)).status, 502);
    assert.equal(checkoutRow(l.txn)?.state, "uncertain", "the transaction found stays attached, so the check can be done again");
  });
  await context.test("request too recent", async () => {
    const l = await lost(2); paddleHas([[]]);
    const r = await reconcile(l.user.id);
    assert.equal(r.status, 409); assert.equal((r.json as any).code, "reconciliation_early"); assert.deepEqual(pendingRow(l.user.id), l.row);
  });
});

test("the check is for operators only, and only on a request that waits for one", async () => {
  const l = await lost(30), calls = paddleHas([[]]);
  assert.equal((await reconcile(l.user.id, null)).status, 401);
  assert.equal((await reconcile(l.user.id, l.user.id)).status, 404);
  assert.equal((await reconcile(client().id)).status, 409);
  assert.equal(calls.length, 0); assert.deepEqual(pendingRow(l.user.id), l.row);
  const open = await checkout(); paddleHas([[]]);
  assert.equal((await reconcile(open.user.id)).status, 409); assert.equal(checkoutRow(open.txn)?.state, "open");
});

test("a request cut off by a stop is marked for a check; one still being opened is left alone", async () => {
  const cut = await lost(5), recent = await lost(0);
  q.run("UPDATE paddle_subscription_checkouts SET state='creating' WHERE id IN (?,?)", cut.row.id, recent.row.id);
  const { sweepCutCheckouts } = await import("../src/billing/subscriptions.js");
  assert.equal(sweepCutCheckouts(), 1); assert.equal(sweepCutCheckouts(), 0);
  assert.equal(pendingRow(cut.user.id).state, "uncertain"); assert.equal(pendingRow(recent.user.id).state, "creating");
  assert.equal(auditOf(cut.user.id, "subscription-checkout-cut").length, 1);
  paddleHas([[]]); assert.equal(((await reconcile(cut.user.id)).status), 409, "five minutes is too recent to conclude");
});

// ── Refunds and disputes of subscription payments ────────────────────────────────────────────────────────────────
const { addPrepaid, budgetEur, monthBounds, operatorBlock, planBaseEur, prepaidLeftEur, prepaidUseByMonth, stopNotice } = await import("../src/hosted.js");
const DAY = 86_400_000;
let adjCounter = 1;
function adjustment(c: { txn: string }, changes: any = {}) {
  const n = eventCounter++;
  return { event_id: ident("evt", n), event_type: "adjustment.created", occurred_at: new Date().toISOString(),
    data: { id: ident("adj", adjCounter++), action: "refund", type: "full", status: "approved", transaction_id: c.txn, subscription_id: ident("sub", Number(c.txn.slice(-6))),
      customer_id: ident("ctm", Number(c.txn.slice(-6))), currency_code: "EUR", totals: { subtotal: "3250", tax: "650", total: "3900", currency_code: "EUR" }, ...changes } };
}
/** Paddle's payment of a renewal, and the subscription's new period. */
function renewal(c: Awaited<ReturnType<typeof checkout>>, from: number, to: number) {
  const txn = ident("txn", counter++), period = { starts_at: new Date(from).toISOString(), ends_at: new Date(to).toISOString() };
  const updated = eventFor(c, { current_billing_period: period }); updated.event_type = "subscription.updated";
  const paid = { event_id: ident("evt", eventCounter++), event_type: "transaction.completed", occurred_at: new Date().toISOString(), data: {
    id: txn, status: "completed", origin: "subscription_recurring", subscription_id: updated.data.id, customer_id: updated.data.customer_id, currency_code: "EUR", billing_period: period, details: { totals: { total: "3900", grand_total: "3900", currency_code: "EUR" } } } };
  return { txn, updated, paid };
}
const refundLines = (userId: string) => q.all<{ action: string; detail: string }>("SELECT action,detail FROM admin_audit WHERE target_id=? AND action IN ('subscription-refund','subscription-dispute','subscription-adjustment') ORDER BY id", userId);
const spend = (userId: string, usd: number, at = Date.now()) => q.run("INSERT INTO usage (user_id, bot_id, at, model, input_tokens, output_tokens, cached_tokens, cost_usd, est_cost_usd, payer) VALUES (?, 'fixture', ?, 'fixture', 0, 0, 0, ?, 0, 'operator')", userId, at, usd);

test("a total refund of the current period removes that period's AI budget, leaves the account open and is written once", async () => {
  const c = await checkout(); await hook(eventFor(c)); spend(c.user.id, 5);
  const spent = 5 * hostedSettings.get().usdToEur;
  assert.equal(budgetEur(c.user.id), 20); assert.equal(operatorBlock(c.user.id), null);
  const refund = adjustment(c);
  assert.equal((await hook(refund)).status, 200);
  assert.equal(subscriptions.get(c.user.id)?.status, "active", "the account is not suspended");
  assert.ok(Math.abs(budgetEur(c.user.id) - spent) < 0.001, `what is left of the budget is gone: ${budgetEur(c.user.id)}`);
  assert.equal(operatorBlock(c.user.id), "budget");
  assert.equal((stopNotice(c.user.id, "budget") as any).action.resetAt, undefined, "the notice does not promise a new budget on the 1st");
  const lines = refundLines(c.user.id);
  assert.equal(lines.length, 1); assert.equal(lines[0]!.action, "subscription-refund");
  for (const part of [refund.data.id, c.txn, "39.00 EUR", "total", "approved"]) assert.ok(lines[0]!.detail.includes(part), `${part}: ${lines[0]!.detail}`);
  // Told again: the same event, then another event about the same adjustment.
  await hook(refund); await hook({ ...refund, event_id: ident("evt", eventCounter++), event_type: "adjustment.updated" });
  assert.equal(refundLines(c.user.id).length, 1);
  // Credits paid apart still work, and are not eaten by what was spent before the refund.
  addPrepaid(c.user.id, 10, { source: "manual", actor: null });
  assert.equal(operatorBlock(c.user.id), null); assert.equal(prepaidLeftEur(c.user.id), 10);
});

test("a partial, pending or rejected refund, and a dispute, are written in the administration log and change nothing", async () => {
  const c = await checkout(); await hook(eventFor(c)); const before = subscriptions.get(c.user.id);
  const cases: [any, string, string[]][] = [
    [{ type: "partial", totals: { total: "1000", currency_code: "EUR" } }, "subscription-refund", ["10.00 EUR", "partial", "approved"]],
    [{ status: "pending_approval" }, "subscription-refund", ["39.00 EUR", "total", "pending_approval"]],
    [{ status: "rejected" }, "subscription-refund", ["rejected"]],
    [{ action: "chargeback_warning" }, "subscription-dispute", ["chargeback_warning"]],
    [{ action: "chargeback" }, "subscription-dispute", ["39.00 EUR", "total", "approved"]],
    [{ action: "chargeback_reverse" }, "subscription-dispute", ["chargeback_reverse"]],
    [{ totals: null, type: null }, "subscription-refund", ["amount unknown"]],
  ];
  for (const [changes, action, parts] of cases) {
    assert.equal((await hook(adjustment(c, changes))).json.result, "logged", JSON.stringify(changes));
    const line = refundLines(c.user.id).at(-1)!;
    assert.equal(line.action, action); for (const part of parts) assert.ok(line.detail.includes(part), `${part}: ${line.detail}`);
    assert.equal(budgetEur(c.user.id), 20); assert.equal(operatorBlock(c.user.id), null); assert.deepEqual(subscriptions.get(c.user.id), before);
  }
  assert.equal(refundLines(c.user.id).length, cases.length);
});

test("a pending refund counts once it is approved, and partial refunds that add up to the payment are a total refund", async () => {
  const c = await checkout(); await hook(eventFor(c));
  const pending = adjustment(c, { status: "pending_approval" });
  await hook(pending); assert.equal(budgetEur(c.user.id), 20);
  await hook({ ...pending, event_id: ident("evt", eventCounter++), event_type: "adjustment.updated", data: { ...pending.data, status: "approved" } });
  assert.equal(budgetEur(c.user.id), 0); assert.equal(refundLines(c.user.id).length, 2);
  const d = await checkout(); await hook(eventFor(d));
  await hook(adjustment(d, { type: "partial", totals: { total: "1900", currency_code: "EUR" } })); assert.equal(budgetEur(d.user.id), 20);
  await hook(adjustment(d, { type: "partial", totals: { total: "2000", currency_code: "EUR" } })); assert.equal(budgetEur(d.user.id), 0);
});

test("a renewal is recognised: its refund removes its budget, and the next paid period gives the budget back", async () => {
  const c = await checkout(); await hook(eventFor(c));
  const now = Date.now(), second = renewal(c, now - DAY, now + 40 * DAY);
  assert.equal((await hook(second.paid)).status, 200); await hook(second.updated);
  // The first payment's period is over: its refund is written, the paid period keeps its budget.
  assert.equal((await hook(adjustment(c))).json.result, "logged"); assert.equal(budgetEur(c.user.id), 20);
  assert.equal((await hook(adjustment({ txn: second.txn }, { subscription_id: second.updated.data.id }))).json.result, "budget_removed");
  assert.equal(budgetEur(c.user.id), 0);
  await hook({ ...eventFor(c, { current_billing_period: second.updated.data.current_billing_period }), event_type: "subscription.updated" });
  assert.equal(budgetEur(c.user.id), 0, "another notice about the same period changes nothing");
  const third = renewal(c, now + 40 * DAY, now + 70 * DAY); await hook(third.updated); await hook(third.paid);
  assert.equal(budgetEur(c.user.id), 20);
});

test("a refund on an unknown payment of a known subscription is written, and nothing is removed on a guess", async () => {
  const c = await checkout(); await hook(eventFor(c));
  const other = adjustment({ txn: ident("txn", counter++) }, { subscription_id: ident("sub", Number(c.txn.slice(-6))) });
  assert.equal((await hook(other)).json.result, "logged"); assert.match(refundLines(c.user.id)[0]!.detail, /period unknown/);
  assert.equal(budgetEur(c.user.id), 20);
  const foreign = await hook(adjustment({ txn: ident("txn", counter++) }, { subscription_id: ident("sub", 888) }));
  assert.equal(foreign.status, 200); assert.equal(foreign.json.result, "ignored", "another product's payment is not ours");
});

test("a refund received before its subscription is kept for later, then applied", async () => {
  const c = await checkout(), refund = adjustment(c);
  assert.equal((await hook(refund)).status, 503); assert.equal(refundLines(c.user.id).length, 0);
  await hook(eventFor(c)); assert.equal(budgetEur(c.user.id), 20);
  assert.equal((await hook(refund)).status, 200); assert.equal(budgetEur(c.user.id), 0);
});

test("once the refunded subscription is canceled, an account the operator opens again by hand has its plan's budget", async () => {
  for (const [status, periodEnd, budget] of [["active", undefined, 20], ["active", Date.now() + 5 * DAY, 20], ["trial", undefined, hostedSettings.get().trialBudgetEur]] as const) {
    const c = await checkout(); await hook(eventFor(c)); await hook(adjustment(c));
    // While the subscription still runs at the payment service, saving the same status again does not undo the refund.
    adminActions.setStatus({ id: owner.id, label: owner.email }, c.user.id, "active");
    assert.equal(budgetEur(c.user.id), 0);
    const canceled = eventFor(c, { status: "canceled", current_billing_period: null }); canceled.event_type = "subscription.canceled";
    await hook(canceled);
    assert.equal(subscriptions.get(c.user.id)?.status, "suspended"); assert.equal(budgetEur(c.user.id), 0);
    adminActions.setStatus({ id: owner.id, label: owner.email }, c.user.id, status, periodEnd);
    assert.equal(budgetEur(c.user.id), budget, `${status} ${periodEnd ?? "without a date"}`); assert.equal(operatorBlock(c.user.id), null);
  }
});

test("after a refund, months are counted right: the plan paid what came before it, credits pay what comes after", async () => {
  const c = await checkout(); await hook(eventFor(c));
  addPrepaid(c.user.id, 30, { source: "manual", actor: null });
  spend(c.user.id, 10); await hook(adjustment(c));
  const next = monthBounds(monthBounds().end).start + DAY;
  assert.equal(planBaseEur(c.user.id, next), 0, "no plan budget next month while nothing new is paid");
  const months = prepaidUseByMonth(c.user.id, next);
  assert.equal(months.find(m => m.month === monthBounds().label)?.fromCreditsEur, 0, "the credits did not pay what the plan covered");
  assert.equal(prepaidLeftEur(c.user.id, next), 30);
});
