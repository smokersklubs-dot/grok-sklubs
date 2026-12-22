/** Monthly plans use the existing hosted entitlement and Paddle checkout authorities.
 * API reference: https://developer.paddle.com/api-reference/transactions/create-transaction/
 * No charge happens here: the customer confirms the recurring payment on Paddle's hosted page.
 * Keep an uncertain request durable; retrying it must never create a second subscription. */
import type { Context, Hono } from "hono";
import { config } from "../config.js";
import { q } from "../db.js";
import { adminLog, customerActor, hostedMode, HostedError, isOperator, planName, plans, subscriptions, subscriptionOperatorHeld } from "../hosted.js";
import { localize } from "../lang/index.js";
import { newId, now, type UserRecord } from "../store.js";
import { cancelUnpaidTransaction, subscriptionManagementLink, createTransaction, paddleKeys, PaddleError } from "./paddle.js";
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
  "Cancel or reconcile your online subscription before deleting this account. Contact support if a checkout is still pending.": "Résilie ou rapproche ton abonnement en ligne avant de supprimer ce compte. Contacte le support si un paiement est encore en attente.",
};
export class SubscriptionError extends HostedError {
  constructor(status: 400 | 403 | 404 | 409 | 502 | 503, english: string, code: string) { super(status, english, {}, code); }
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

export function subscriptionPaymentsView(userId: string): SubscriptionPaymentsView {
  const keys = paddleKeys(), record = boundSubscription(userId), checkout = pending(userId);
  return {
    enabled: !isOperator(userId) && !subscriptionOperatorHeld(userId) && subscriptionsOn(), environment: keys?.env ?? null,
    managed: !!record && record.status !== "canceled", cancelAt: record?.cancel_at ?? null,
    pendingPlanId: checkout && checkout.state !== "bound" ? checkout.plan_id : null,
    canCancelCheckout: checkout?.state === "open" && !!checkout.transaction_id && checkout.environment === keys?.env,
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
    if (!url) throw new PaddleError(502, "Invalid subscription checkout URL.");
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
    q.run("UPDATE paddle_subscription_checkouts SET state='uncertain', updated_at=? WHERE id=? AND state='creating'", now(), id);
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
  if (confirm !== true || row?.state !== "open" || !row.transaction_id || row.environment !== paddleKeys()?.env)
    throw new SubscriptionError(409, "This payment request needs reconciliation. Contact support before trying again.", "reconciliation_required");
  try { await cancelUnpaidTransaction(row.transaction_id); }
  catch { throw new SubscriptionError(502, "This payment request needs reconciliation. Contact support before trying again.", "reconciliation_required"); }
  q.tx(() => {
    const changed = q.run("UPDATE paddle_subscription_checkouts SET state='closed',updated_at=? WHERE id=? AND user_id=? AND state='open'", now(), row.id, user.id);
    // A concurrent webhook may already have confirmed cancellation; an active binding must never be closed here.
    if (!changed.changes && q.get<{ state: string }>("SELECT state FROM paddle_subscription_checkouts WHERE id=?", row.id)?.state !== "closed")
      throw new SubscriptionError(409, "Manage your existing subscription before starting another.", "subscription_exists");
    if (changed.changes) adminLog(customerActor(user.id), user.id, "subscription-checkout-canceled", row.transaction_id!, true);
  });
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
