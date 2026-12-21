/** Monthly plans use the existing hosted entitlement and Paddle checkout authorities.
 * API reference: https://developer.paddle.com/api-reference/transactions/create-transaction/
 * No charge happens here: the customer confirms the recurring payment on Paddle's hosted page.
 * Keep an uncertain request durable; retrying it must never create a second subscription. */
import type { Context, Hono } from "hono";
import { config } from "../config.js";
import { q } from "../db.js";
import { adminLog, hostedMode, HostedError, isOperator, planName, plans, subscriptions, subscriptionOperatorHeld } from "../hosted.js";
import { localize } from "../lang/index.js";
import { newId, now, type UserRecord } from "../store.js";
import { cancelUnpaidTransaction, subscriptionManagementLink, createTransaction, paddleKeys, PaddleError, refusedBy, transactionsCreatedBetween } from "./paddle.js";
import type { Locale } from "../shared.js";
import type { PaddleSubscriptionRecord, SubscriptionCheckout, SubscriptionPaymentsView } from "./subscription-types.js";

const FR: Record<string, string> = {
  "Online subscriptions are not available on this server.": "Les abonnements en ligne ne sont pas disponibles sur ce serveur.",
  "Your operator account has no subscription to buy.": "Ton compte opérateur n'a pas d'abonnement à acheter.",
  "Choose an available paid plan.": "Choisis une offre payante disponible.",
  "Confirm the monthly price and automatic renewal before continuing.": "Confirme le prix mensuel et le renouvellement automatique avant de continuer.",
  "A subscription checkout is already pending. Reopen that plan or contact support.": "Un paiement d'abonnement est déjà en attente. Rouvre cette offre ou contacte le support.",
  "This payment request needs reconciliation. Contact support before trying again.": "Cette demande de paiement doit être vérifiée. Contacte le support avant de réessayer.",
  "Manage your existing subscription before starting another.": "Gère ton abonnement existant avant d'en commencer un autre.",
  "The payment service is temporarily unavailable.": "Le service de paiement est momentanément indisponible.",
  "There is no online subscription for this account.": "Ce compte n'a pas d'abonnement en ligne.",
  "Contact support to lift this account suspension before subscribing.": "Contacte le support pour lever la suspension de ce compte avant de souscrire.",
  "Too many attempts. Wait a few minutes and try again.": "Trop de tentatives. Attends quelques minutes puis réessaie.",
  "This account has no payment request waiting for a check.": "Ce compte n'a pas de demande de paiement à vérifier.",
  "This payment request is too recent to conclude. Check again in ten minutes.": "Cette demande de paiement est trop récente pour conclure. Vérifie de nouveau dans dix minutes.",
  "The payment service did not confirm this request: nothing is closed. Check again later.": "Le service de paiement n'a pas confirmé cette demande : rien n'est fermé. Vérifie de nouveau plus tard.",
  "Cancel or reconcile your online subscription before deleting this account. Contact support if a checkout is still pending.": "Résilie ou rapproche ton abonnement en ligne avant de supprimer ce compte. Contacte le support si un paiement est encore en attente.",
};
export class SubscriptionError extends HostedError {
  constructor(status: 400 | 403 | 404 | 409 | 429 | 502 | 503, english: string, code: string) { super(status, english, {}, code); }
  override text(locale: Locale | undefined) { return localize(locale, this.english, FR); }
}
const subscriptionProductId = () => /^pro_[a-z\d]{26}$/.test(process.env.PADDLE_SUBSCRIPTION_PRODUCT_ID ?? "") ? process.env.PADDLE_SUBSCRIPTION_PRODUCT_ID! : "";
export const subscriptionsOn = () => process.env.PADDLE_SUBSCRIPTIONS === "1" && !!paddleKeys() && !!subscriptionProductId();
export function assertSubscriptionDeletionSafe(userId: string): void {
  if (pending(userId)) throw new SubscriptionError(409, "Cancel or reconcile your online subscription before deleting this account. Contact support if a checkout is still pending.", "subscription_open");
}
export const isSubscriptionCheckout = (transactionId: string) => !!q.get("SELECT 1 FROM paddle_subscription_checkouts WHERE transaction_id=?", transactionId);
const pending = (userId: string) => q.get<SubscriptionCheckout>(
  "SELECT * FROM paddle_subscription_checkouts WHERE user_id = ? AND state != 'closed'", userId);
export const boundSubscription = (userId: string) => {
  const sub = subscriptions.get(userId);
  return sub?.provider === "paddle" ? q.get<PaddleSubscriptionRecord>("SELECT * FROM paddle_subscriptions WHERE id = ? AND user_id = ?", sub.externalRef, userId) : undefined;
};

// A saved link can outlive a domain or product change. Validate both the initial
// provider response and every reopen, returning only the approved transaction URL.
function checkoutUrl(raw: string | null, txn: string | null): string | null {
  if (!txn || !/^txn_[a-z\d]{26}$/.test(txn) || !raw || !URL.canParse(raw)) return null;
  const url = new URL(raw), expected = new URL(`${config.publicUrl}/paiement`);
  if (url.origin !== expected.origin || url.pathname !== expected.pathname || url.username || url.password ||
      url.hash || url.searchParams.getAll("_ptxn").length !== 1 || url.searchParams.get("_ptxn") !== txn) return null;
  expected.searchParams.set("_ptxn", txn);
  return expected.href;
}

function openCheckoutUrl(row: SubscriptionCheckout): string | null {
  if (row.state !== "open" || row.environment !== paddleKeys()?.env || row.product_id !== subscriptionProductId()) return null;
  return checkoutUrl(row.checkout_url, row.transaction_id);
}

/** A request with a transaction Paddle can be asked to cancel: open, or created with a payment link we refuse to use. */
const cancelable = (row: SubscriptionCheckout | undefined): row is SubscriptionCheckout & { transaction_id: string } =>
  (row?.state === "open" || row?.state === "uncertain") && !!row.transaction_id;

export function subscriptionPaymentsView(userId: string): SubscriptionPaymentsView {
  const keys = paddleKeys(), record = boundSubscription(userId), checkout = pending(userId);
  return {
    enabled: !isOperator(userId) && !subscriptionOperatorHeld(userId) && subscriptionsOn(), environment: keys?.env ?? null,
    managed: !!record && record.status !== "canceled", cancelAt: record?.cancel_at ?? null,
    pendingPlanId: checkout && checkout.state !== "bound" ? checkout.plan_id : null,
    canCancelCheckout: cancelable(checkout) && checkout.environment === keys?.env,
    reconciliationRequired: checkout?.state === "creating" || checkout?.state === "uncertain" ||
      (checkout?.state === "open" && !openCheckoutUrl(checkout)),
  };
}

function existingCheckout(row: SubscriptionCheckout, planId: string, amount: number): { url: string } {
  if (row.state === "bound") throw new SubscriptionError(409, "Manage your existing subscription before starting another.", "subscription_exists");
  const url = openCheckoutUrl(row);
  if (!url) throw new SubscriptionError(409, "This payment request needs reconciliation. Contact support before trying again.", "reconciliation_required");
  if (row.plan_id !== planId || row.amount_minor !== amount)
    throw new SubscriptionError(409, "A subscription checkout is already pending. Reopen that plan or contact support.", "checkout_pending");
  return { url };
}

function requireCheckoutAccess(user: UserRecord) {
  if (isOperator(user.id)) throw new SubscriptionError(409, "Your operator account has no subscription to buy.", "operator");
  if (subscriptionOperatorHeld(user.id)) throw new SubscriptionError(403, "Contact support to lift this account suspension before subscribing.", "operator_hold");
  const keys = paddleKeys();
  if (!subscriptionsOn() || !keys) throw new SubscriptionError(503, "Online subscriptions are not available on this server.", "payments_off");
  return keys;
}

export async function startSubscriptionCheckout(user: UserRecord, input: Record<string, unknown>): Promise<{ url: string }> {
  const keys = requireCheckoutAccess(user);
  const plan = plans.offered().find(p => p.id === input.planId && p.kind !== "free" && p.priceEur > 0);
  if (!plan) throw new SubscriptionError(400, "Choose an available paid plan.", "plan_unavailable");
  const amount = Math.round(plan.priceEur * 100);
  if (!Number.isSafeInteger(amount) || input.acceptRecurring !== true || input.acceptedPriceEur !== amount / 100)
    throw new SubscriptionError(400, "Confirm the monthly price and automatic renewal before continuing.", "confirmation_required");
  const existing = pending(user.id);
  if (existing) return existingCheckout(existing, plan.id, amount);
  const current = subscriptions.ensure(user.id)!;
  // Avoid overlapping a manually paid period. The operator can reconcile it before an online conversion.
  if (current.periodEnd && current.periodEnd > now() && current.status === "active")
    throw new SubscriptionError(409, "Manage your existing subscription before starting another.", "subscription_exists");
  const id = newId("sch"), createdAt = now();
  // A refused request can be made again at once: keep the attempts within reason.
  if (q.get<{ n: number }>("SELECT count(*) n FROM paddle_subscription_checkouts WHERE user_id=? AND created_at>?", user.id, createdAt - 15 * 60_000)!.n >= 10)
    throw new SubscriptionError(429, "Too many attempts. Wait a few minutes and try again.", "throttled");
  // SQLite's unique pending-per-account index is the cross-process lock, acquired before the network request.
  const productId = subscriptionProductId();
  try {
    q.run(`INSERT INTO paddle_subscription_checkouts
      (id,user_id,plan_id,amount_minor,environment,product_id,state,created_at,updated_at) VALUES (?,?,?,?,?,?,'creating',?,?)`,
      id, user.id, plan.id, amount, keys.env, productId, createdAt, createdAt);
  } catch (error) {
    const winner = pending(user.id);
    if (winner) return existingCheckout(winner, plan.id, amount);
    throw error;
  }
  try {
    const txn = await createTransaction({
      items: [{ quantity: 1, price: {
        product_id: productId, description: `Sklubot monthly plan ${plan.id}`, name: planName(plan, user.locale),
        unit_price: { amount: String(amount), currency_code: "EUR" }, tax_mode: "internal",
        billing_cycle: { interval: "month", frequency: 1 }, trial_period: null, quantity: { minimum: 1, maximum: 1 },
      } }],
      currency_code: "EUR", collection_mode: "automatic",
      custom_data: { sklubot_kind: "subscription", sklubot_checkout: id, sklubot_user: user.id, sklubot_plan: plan.id },
      checkout: { url: `${config.publicUrl}/paiement` },
    });
    const url = checkoutUrl(txn.checkout?.url ?? null, txn.id);
    if (!url) throw new PaddleError(502, "Invalid subscription checkout URL.", { transactionId: txn.id });
    q.run("UPDATE paddle_subscription_checkouts SET transaction_id=?, checkout_url=?, state='open', updated_at=? WHERE id=? AND state='creating'",
      txn.id, url, now(), id);
    // A verified webhook may have bound or closed this request, and the customer
    // may even have opened a replacement while the provider response was in flight.
    const after = pending(user.id);
    if (!after || after.id !== id || after.transaction_id !== txn.id)
      throw new SubscriptionError(409, "This payment request needs reconciliation. Contact support before trying again.", "reconciliation_required");
    requireCheckoutAccess(user);
    return existingCheckout(after, plan.id, amount);
  } catch (error) {
    // Refused by Paddle: nothing exists there, so nothing to wait for. The customer can try again.
    const refused = refusedBy(error);
    if (refused && q.tx(() => {
      if (!q.run("UPDATE paddle_subscription_checkouts SET state='closed', updated_at=? WHERE id=? AND state='creating' AND transaction_id IS NULL", now(), id).changes) return false;
      adminLog({ id: user.id, label: user.email }, user.id, "subscription-checkout-refused", `Paddle answered ${refused}: no transaction created, request closed`, true);
      return true;
    })) throw new SubscriptionError(502, "The payment service is temporarily unavailable.", "provider_unavailable");
    // Created without a usable link: its id is kept, so that it can be canceled.
    const made = error instanceof PaddleError ? error.known.transactionId : undefined;
    q.run("UPDATE paddle_subscription_checkouts SET state='uncertain', transaction_id=COALESCE(transaction_id,?), updated_at=? WHERE id=? AND state='creating'",
      made && !isSubscriptionCheckout(made) ? made : null, now(), id);
    if (error instanceof SubscriptionError) throw error;
    // Provider details and checkout links can contain private information: never print them.
    throw new SubscriptionError(502, "This payment request needs reconciliation. Contact support before trying again.", "reconciliation_required");
  }
}

export async function subscriptionPortal(userId: string): Promise<{ url: string }> {
  const bound = boundSubscription(userId);
  if (!bound) throw new SubscriptionError(404, "There is no online subscription for this account.", "subscription_missing");
  const row = q.get<SubscriptionCheckout>("SELECT * FROM paddle_subscription_checkouts WHERE id=? AND user_id=?", bound.checkout_id, userId);
  if (!row || row.environment !== paddleKeys()?.env) throw new SubscriptionError(503, "Online subscriptions are not available on this server.", "payments_off");
  try { return { url: await subscriptionManagementLink(bound.customer_id, bound.id) }; }
  catch { throw new SubscriptionError(502, "The payment service is temporarily unavailable.", "provider_unavailable"); }
}

export async function cancelSubscriptionCheckout(user: UserRecord, confirm: unknown): Promise<void> {
  const row = pending(user.id);
  if (confirm !== true || !cancelable(row) || row.environment !== paddleKeys()?.env)
    throw new SubscriptionError(409, "This payment request needs reconciliation. Contact support before trying again.", "reconciliation_required");
  try { await cancelUnpaidTransaction(row.transaction_id); }
  catch { throw new SubscriptionError(502, "This payment request needs reconciliation. Contact support before trying again.", "reconciliation_required"); }
  q.tx(() => {
    const changed = q.run("UPDATE paddle_subscription_checkouts SET state='closed',updated_at=? WHERE id=? AND user_id=? AND state IN ('open','uncertain')", now(), row.id, user.id);
    // A concurrent webhook may already have confirmed cancellation; an active binding must never be closed here.
    if (!changed.changes && q.get<{ state: string }>("SELECT state FROM paddle_subscription_checkouts WHERE id=?", row.id)?.state !== "closed")
      throw new SubscriptionError(409, "Manage your existing subscription before starting another.", "subscription_exists");
    if (changed.changes) adminLog({ id: user.id, label: user.email }, user.id, "subscription-checkout-canceled", row.transaction_id, true);
  });
}

// ── Requests whose outcome is unknown ────────────────────────────────────────────────────────────────────────────
/** Paddle's clock and ours can differ, and a request can be handled a little after we stopped waiting for its answer. */
const CHECK_MARGIN = 10 * 60_000;
/** Accounts with a request that waits for an operator's check (Administration → Customers). */
export const checkoutsToCheck = (): Set<string> => new Set(q.all<{ user_id: string }>(
  "SELECT user_id FROM paddle_subscription_checkouts WHERE state IN ('creating','uncertain')").map(r => r.user_id));

/** A request still "creating" long after its call's time limit was cut off by a stop: it waits for a check, and the log says so. */
export function sweepCutCheckouts(t = now()): number {
  return q.tx(() => {
    const cut = q.all<{ id: string; user_id: string }>("SELECT id,user_id FROM paddle_subscription_checkouts WHERE state='creating' AND created_at<?", t - 60_000);
    for (const row of cut) {
      q.run("UPDATE paddle_subscription_checkouts SET state='uncertain',updated_at=? WHERE id=? AND state='creating'", t, row.id);
      adminLog(null, row.user_id, "subscription-checkout-cut", "payment request cut off by a stop of the server: check it with Paddle (Customers → Manage)", true);
    }
    return cut.length;
  });
}

/**
 * An operator's check of one account's request, against Paddle's own records. Closed only when Paddle confirms that no
 * transaction exists for it, or that its transaction is canceled (an unpaid one is canceled first). Paid: the transaction is
 * attached to the request, which stays, and its notification — sent again from Paddle — opens the plan. No answer, or an
 * incomplete one: nothing changes.
 */
export async function checkSubscriptionCheckout(actor: { id: string; label: string }, userId: string): Promise<"closed" | "kept"> {
  const row = pending(userId);
  if (row?.state !== "creating" && row?.state !== "uncertain")
    throw new SubscriptionError(409, "This account has no payment request waiting for a check.", "reconciliation_none");
  if (row.environment !== paddleKeys()?.env) throw new SubscriptionError(503, "Online subscriptions are not available on this server.", "payments_off");
  const log = (detail: string) => adminLog(actor, userId, "subscription-checkout-check", detail, true);
  const unconfirmed = () => new SubscriptionError(502, "The payment service did not confirm this request: nothing is closed. Check again later.", "provider_unavailable");
  const close = (detail: string) => q.tx(() => {
    // A notification received meanwhile is right: only a request still waiting is closed.
    if (!q.run("UPDATE paddle_subscription_checkouts SET state='closed',updated_at=? WHERE id=? AND state IN ('creating','uncertain')", now(), row.id).changes)
      throw new SubscriptionError(409, "This account has no payment request waiting for a check.", "reconciliation_none");
    log(`closed: ${detail}`);
    return "closed" as const;
  });
  let found;
  // The request's own mark in the transaction (custom_data) says which one is ours: a time or an amount never does.
  try { found = (await transactionsCreatedBetween(row.created_at - CHECK_MARGIN, row.created_at + CHECK_MARGIN)).filter(txn => txn.custom_data?.sklubot_checkout === row.id); }
  catch (error) { console.error(`[subscriptions] check of a payment request: ${error instanceof PaddleError ? error.message : "no answer from Paddle"}`); throw unconfirmed(); }
  const txn = found[0];
  if (found.length > 1 || (txn && (!/^txn_[a-z\d]{26}$/.test(txn.id) || (row.transaction_id && row.transaction_id !== txn.id))) || (!txn && row.transaction_id)) throw unconfirmed();
  if (!txn) {
    if (now() - row.created_at < CHECK_MARGIN) throw new SubscriptionError(409, "This payment request is too recent to conclude. Check again in ten minutes.", "reconciliation_early");
    return close(`Paddle has no transaction for the request of ${new Date(row.created_at).toISOString()}`);
  }
  if (!row.transaction_id) q.run("UPDATE paddle_subscription_checkouts SET transaction_id=?,state='uncertain',updated_at=? WHERE id=? AND transaction_id IS NULL AND state IN ('creating','uncertain')", txn.id, now(), row.id);
  if (txn.subscription_id === undefined) throw unconfirmed();
  if (txn.subscription_id === null && txn.status === "canceled") return close(`${txn.id} is canceled at Paddle`);
  if (txn.subscription_id === null && (txn.status === "draft" || txn.status === "ready")) {
    try { await cancelUnpaidTransaction(txn.id); } catch { throw unconfirmed(); }
    return close(`${txn.id} was not paid; canceled at Paddle`);
  }
  log(`kept: ${txn.id} is ${txn.status} at Paddle; send its notifications again from Paddle to open the plan`);
  return "kept";
}

/** Billing POSTs remain available to suspended customers so they can settle or cancel their own subscription.
 * They are still behind session, same-origin and verified-address middleware. No plan is granted by a browser return. */
export function registerSubscriptionPrivate(api: Hono<any>) {
  const guard = (fn: (c: Context) => Promise<Response> | Response) => async (c: Context) => {
    if (!hostedMode()) return c.json({ error: "No such endpoint." }, 404);
    try { return await fn(c); }
    catch (error) {
      if (error instanceof SubscriptionError) return c.json({ error: error.text((c.get("user") as UserRecord).locale), code: error.code }, error.status);
      throw error;
    }
  };
  api.get("/billing/subscription", guard(c => { c.header("cache-control", "no-store"); return c.json(subscriptionPaymentsView((c.get("user") as UserRecord).id)); }));
  api.post("/billing/subscription/checkout", guard(async c => {
    c.header("cache-control", "no-store");
    const input = await c.req.json().catch(() => null);
    return c.json(await startSubscriptionCheckout(c.get("user") as UserRecord, input && typeof input === "object" && !Array.isArray(input) ? input : {}));
  }));
  api.post("/billing/subscription/portal", guard(async c => {
    c.header("cache-control", "no-store");
    return c.json(await subscriptionPortal((c.get("user") as UserRecord).id));
  }));
  api.post("/billing/subscription/checkout/cancel", guard(async c => {
    const input = await c.req.json().catch(() => null);
    await cancelSubscriptionCheckout(c.get("user") as UserRecord, input?.confirm);
    c.header("cache-control", "no-store"); return c.json({ ok: true });
  }));
}
