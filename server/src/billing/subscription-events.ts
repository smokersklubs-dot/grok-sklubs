/** Called only after verification of the raw Paddle webhook signature, through the existing credits webhook.
 * Official provisioning contract, consulted 2026-12-14:
 * https://developer.paddle.com/build/subscriptions/provision-access-webhooks/
 * https://developer.paddle.com/webhooks/subscriptions/subscription-created/
 * https://developer.paddle.com/webhooks/subscriptions/subscription-updated/
 * created carries transaction_id; all lifecycle events carry a subscription snapshot.
 * Never provision from arbitrary custom_data, an unregistered checkout, or a browser redirect. */
import { emit } from "../bus.js";
import { q } from "../db.js";
import { adminLog, hostedSettings, isOperator, plans, stopIfSuspended, subscriptions, subscriptionOperatorHeld } from "../hosted.js";
import { now, users } from "../store.js";
import { minorUnits, paddleKeys } from "./paddle.js";
import { keepSubscriptionPayment } from "./subscription-refunds.js";
import type { PaddleSubscriptionRecord, SubscriptionCheckout } from "./subscription-types.js";

const EVENTS = new Set(["subscription.created", "subscription.updated", "subscription.activated", "subscription.trialing",
  "subscription.past_due", "subscription.paused", "subscription.resumed", "subscription.canceled"]);
const PRIORITY: Record<string, number> = { trialing: 0, active: 1, past_due: 2, paused: 3, canceled: 4 };
const id = (value: unknown, prefix: string): value is string => typeof value === "string" && new RegExp(`^${prefix}_[a-z\\d]{26}$`).test(value);
const timestamp = (value: unknown): number | null => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/.test(value)) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
};
/** Preserve Paddle's microsecond ordering instead of dropping submillisecond precision. */
const eventTime = (value: unknown) => {
  const ms = timestamp(value);
  if (ms === null) return null;
  const fraction = String(value).match(/\.(\d+)/)?.[1] ?? "";
  const result = ms * 1000 + Number(fraction.padEnd(6, "0").slice(3, 6));
  return Number.isSafeInteger(result) ? result : null;
};

function matchesCheckout(data: any, checkout: SubscriptionCheckout): boolean {
  const custom = data.custom_data;
  if (custom?.sklubot_kind !== "subscription" || custom.sklubot_checkout !== checkout.id ||
      custom.sklubot_user !== checkout.user_id || custom.sklubot_plan !== checkout.plan_id ||
      data.collection_mode !== "automatic" || data.currency_code !== "EUR" ||
      data.billing_cycle?.interval !== "month" || data.billing_cycle?.frequency !== 1 ||
      !Array.isArray(data.items) || data.items.length !== 1) return false;
  const item = data.items[0], price = item?.price;
  return item?.quantity === 1 && item.recurring === true && price?.product_id === checkout.product_id &&
    price.tax_mode === "internal" && price.unit_price?.currency_code === "EUR" &&
    minorUnits(price.unit_price?.amount) === checkout.amount_minor &&
    price.billing_cycle?.interval === "month" && price.billing_cycle?.frequency === 1;
}

/** null: not a subscription event; retry: preserve the event for Paddle redelivery, with no writes.
 * Entitlements, audit, binding and the replay receipt commit together. Existing manual subscriptions keep their rules. */
export function handleSubscriptionEvent(event: any): string | null {
  if (!EVENTS.has(event?.event_type)) return null;
  const data = event.data, at = eventTime(event.occurred_at), keys = paddleKeys();
  if (!keys || !id(event.event_id, "evt") || !id(data?.id, "sub") || !id(data?.customer_id, "ctm") ||
      at === null || at > (now() + 300_000) * 1000 || !Object.hasOwn(PRIORITY, data.status)) return "retry";
  let changedUser: string | null = null;
  const result = q.tx(() => {
    if (q.get("SELECT 1 FROM billing_events WHERE provider='paddle:subscription' AND event_id=?", event.event_id)) return "duplicate";
    const bound = q.get<PaddleSubscriptionRecord>("SELECT * FROM paddle_subscriptions WHERE id=?", data.id);
    let checkout: SubscriptionCheckout | undefined;
    if (bound) {
      checkout = q.get<SubscriptionCheckout>("SELECT * FROM paddle_subscription_checkouts WHERE id=?", bound.checkout_id);
    } else if (event.event_type === "subscription.created" && id(data.transaction_id, "txn")) {
      checkout = q.get<SubscriptionCheckout>("SELECT * FROM paddle_subscription_checkouts WHERE transaction_id=?", data.transaction_id);
      // Reconcile an API timeout only from the same signed, server-generated opaque checkout id and all its terms.
      if (!checkout && typeof data.custom_data?.sklubot_checkout === "string")
        checkout = q.get<SubscriptionCheckout>("SELECT * FROM paddle_subscription_checkouts WHERE id=? AND transaction_id IS NULL AND state IN ('creating','uncertain')", data.custom_data.sklubot_checkout);
    }
    // Unrelated Paddle products are safely ignored. Our out-of-order events must be retried after subscription.created.
    if (!checkout) return data.custom_data?.sklubot_kind === "subscription" ? "retry" : "ignored";
    if (checkout.environment !== keys.env || !matchesCheckout(data, checkout) ||
        !users.byId(checkout.user_id) || isOperator(checkout.user_id) || !plans.get(checkout.plan_id)) return "retry";
    if (bound && (bound.customer_id !== data.customer_id || bound.user_id !== checkout.user_id)) return "retry";
    const current = subscriptions.get(checkout.user_id);
    if (!current) return "retry";
    const receipt = () => q.run("INSERT INTO billing_events(provider,event_id,received_at) VALUES('paddle:subscription',?,?)", event.event_id, now());
    // Old subscriptions must never take back ownership after a replacement or an operator intervention.
    if ((bound && (current.provider !== "paddle" || current.externalRef !== bound.id)) ||
        (!bound && checkout.state === "closed") ||
        (bound && (at < bound.event_at || (at === bound.event_at && PRIORITY[data.status] <= PRIORITY[bound.status])))) {
      receipt(); return "stale";
    }
    // A canceled binding is terminal, including repeated canceled snapshots after a manual plan conversion.
    if (bound?.status === "canceled") { receipt(); return "stale"; }
    const end = timestamp(data.current_billing_period?.ends_at), start = timestamp(data.current_billing_period?.starts_at);
    if (["active", "trialing", "past_due"].includes(data.status) && (end === null || start === null || end <= start)) return "retry";
    const cancelAt = data.scheduled_change?.action === "cancel" ? timestamp(data.scheduled_change.effective_at) : null;
    if (data.scheduled_change?.action === "cancel" && cancelAt === null) return "retry";
    if (!bound) {
      const used = q.get("SELECT 1 FROM paddle_subscriptions WHERE checkout_id=?", checkout.id);
      const other = q.get("SELECT 1 FROM paddle_subscription_checkouts WHERE transaction_id=? AND id!=?", data.transaction_id, checkout.id);
      if (used || other) return "retry";
      q.run("UPDATE paddle_subscription_checkouts SET transaction_id=?,state='bound',updated_at=? WHERE id=?", data.transaction_id, now(), checkout.id);
      q.run(`INSERT INTO paddle_subscriptions(id,user_id,checkout_id,customer_id,status,event_at,event_id,period_end,cancel_at)
        VALUES(?,?,?,?,?,?,?,?,?)`, data.id, checkout.user_id, checkout.id, data.customer_id, data.status, at, event.event_id, end, cancelAt);
      if (end !== null) keepSubscriptionPayment(data.transaction_id, end, checkout.amount_minor);
    } else q.run("UPDATE paddle_subscriptions SET status=?,event_at=?,event_id=?,period_end=?,cancel_at=? WHERE id=?", data.status, at, event.event_id, end, cancelAt, data.id);
    const sameUnpaidEpisode = data.status === "past_due" && bound?.status === "past_due";
    const status = subscriptionOperatorHeld(checkout.user_id) ? "suspended" : data.status === "active" ? "active" : data.status === "trialing" ? "trial" : data.status === "past_due"
      ? sameUnpaidEpisode && current.status === "suspended" ? "suspended" : "past_due" : "suspended";
    // A past-due period isn't paid: retaining its future end would make hostedTick incorrectly reactivate the account.
    const periodEnd = data.status === "active" ? end : data.status === "past_due" ? Math.min(current.periodEnd ?? now(), Math.floor(at / 1000)) : null;
    const graceEndsAt = data.status === "past_due"
      ? sameUnpaidEpisode && current.graceEndsAt !== null ? current.graceEndsAt : Math.floor(at / 1000) + hostedSettings.get().graceDays * 86_400_000
      : null;
    subscriptions.update(checkout.user_id, { planId: checkout.plan_id, provider: "paddle", externalRef: data.id,
      status, periodEnd, trialEndsAt: status === "trial" ? end : null, graceEndsAt });
    if (data.status === "canceled") q.run("UPDATE paddle_subscription_checkouts SET state='closed',updated_at=? WHERE id=?", now(), checkout.id);
    adminLog({ id: "paddle", label: "Paddle" }, checkout.user_id, "subscription", `${data.status}; plan ${checkout.plan_id}; ${data.id}`, true);
    receipt(); changedUser = checkout.user_id;
    return "subscription_updated";
  });
  if (changedUser) { stopIfSuspended(changedUser); emit(changedUser, { type: "usage" }); }
  return result;
}
