/**
 * Refunds and disputes of subscription payments, told by Paddle's `adjustment.*` notifications (credits.ts checks their
 * signature and handles those of credit packs).
 * https://developer.paddle.com/webhooks/adjustments/adjustment-created — `action` refund | chargeback | chargeback_warning |
 *   their reversals | credit; `type` full ("The grand total for the related transaction is adjusted") | partial; `status`
 *   pending_approval | approved | rejected | reversed; `transaction_id`, `subscription_id` (null when there is none), `totals`.
 * https://developer.paddle.com/webhooks/transactions/transaction-completed — a renewal's transaction has `subscription_id`,
 *   `origin` "subscription_recurring" and `billing_period` { starts_at, ends_at }.
 *
 * Each one leaves a line in the administration log, once per adjustment and status. An approved total refund of the period
 * in progress also takes back that period's AI budget (hosted.ts planBaseEur); the account stays open. A partial refund, a
 * dispute or anything not approved changes nothing by itself: the operator decides.
 *
 * No table of its own: like the refunds of credits, facts are kept as billing_events rows (provider, event_id):
 *   paddle:subscription-payment:<txn>   <end of the period paid, ms>:<amount, cents>
 *   paddle:refund:<txn>                 <adjustment>:<cents>
 *   paddle:refunded-period:<sub>        <end of the period, ms>:<month of the refund>:<USD spent that month, millionths>
 */
import { emit } from "../bus.js";
import { q } from "../db.js";
import { adminLog, monthBounds, operatorSpendUsd, refundedPeriodKey, subscriptions } from "../hosted.js";
import { audit, now } from "../store.js";
import { minorUnits } from "./paddle.js";
import type { PaddleSubscriptionRecord, SubscriptionCheckout } from "./subscription-types.js";

const PADDLE = { id: "paddle", label: "Paddle" };
const DAY = 86_400_000;
const text = (value: unknown, max = 100) => (typeof value === "string" ? value.slice(0, max) : "");
const facts = (provider: string) => q.all<{ event_id: string }>("SELECT event_id FROM billing_events WHERE provider=?", provider).map(r => r.event_id);
const keep = (provider: string, fact: string) => q.run("INSERT OR IGNORE INTO billing_events(provider,event_id,received_at) VALUES(?,?,?)", provider, fact, now()).changes > 0;
const paymentKey = (txn: string) => `paddle:subscription-payment:${txn}`;

/** The period a payment covers: known from subscription.created (first payment) or from the renewal's own transaction. */
export function keepSubscriptionPayment(txn: string, periodEnd: number, amountMinor: number | null): void {
  if (!facts(paymentKey(txn)).length) keep(paymentKey(txn), `${periodEnd}:${amountMinor ?? ""}`);
}
/** transaction.paid / transaction.completed: true when it is a renewal of one of our subscriptions. */
export function keepRenewalPayment(txn: any): boolean {
  if (txn?.origin !== "subscription_recurring" || (txn.status !== "paid" && txn.status !== "completed") || !/^txn_[a-z\d]{26}$/.test(text(txn.id))) return false;
  if (!q.get("SELECT 1 FROM paddle_subscriptions WHERE id=?", text(txn.subscription_id))) return false;
  const end = Date.parse(text(txn.billing_period?.ends_at));
  if (Number.isFinite(end)) keepSubscriptionPayment(txn.id, end, txn.currency_code === "EUR" ? minorUnits(txn.details?.totals?.grand_total ?? txn.details?.totals?.total) : null);
  return true;
}

/** An adjustment on a payment that is not a credit pack. "retry": its subscription is not known yet, Paddle sends it again. */
export function handleSubscriptionAdjustment(adj: any): "budget_removed" | "logged" | "duplicate" | "ignored" | "retry" {
  const id = text(adj?.id), txn = text(adj?.transaction_id);
  const checkout = q.get<SubscriptionCheckout>("SELECT * FROM paddle_subscription_checkouts WHERE transaction_id=?", txn);
  const sub = q.get<PaddleSubscriptionRecord>("SELECT * FROM paddle_subscriptions WHERE id=?", text(adj?.subscription_id)) ??
    (checkout && q.get<PaddleSubscriptionRecord>("SELECT * FROM paddle_subscriptions WHERE checkout_id=?", checkout.id));
  if (!id || !txn || (!sub && !checkout)) return "ignored";
  // Notifications can arrive in any order (https://developer.paddle.com/webhooks/about/how-webhooks-work).
  if (!sub && checkout!.state !== "closed") return "retry";
  const userId = sub?.user_id ?? checkout!.user_id;
  const action = text(adj.action, 40), status = text(adj.status, 40);
  const currency = text(adj.totals?.currency_code ?? adj.currency_code, 3), minor = minorUnits(adj.totals?.total);
  const cents = currency === "EUR" && minor !== null && minor > 0 ? minor : null;
  const result = q.tx(() => {
    if (!keep("paddle:subscription-adjustment", `${id}:${status}`)) return "duplicate" as const;
    const [end, paid] = (facts(paymentKey(txn))[0] ?? "").split(":").map(v => (v ? Number(v) : null));
    let total = adj.type === "full", effect = "nothing changed automatically";
    if (action === "refund" && status === "approved") {
      if (cents !== null) keep(`paddle:refund:${txn}`, `${id}:${cents}`);
      // Several partial refunds that add up to the payment give all of it back.
      const refunded = facts(`paddle:refund:${txn}`).reduce((n, fact) => n + (Number(fact.split(":").pop()) || 0), 0);
      total ||= !!paid && refunded >= paid;
      const current = subscriptions.get(userId);
      if (!total) effect = "partial: nothing changed automatically";
      else if (!end) effect = "period unknown: nothing changed automatically, decide in Customers";
      else if (!sub || current?.provider !== "paddle" || current.externalRef !== sub.id || end <= now() || end < (sub.period_end ?? 0) - DAY) effect = "not the period in progress: nothing changed automatically";
      else {
        keep(refundedPeriodKey(sub.id), `${end}:${monthBounds().label}:${Math.floor(operatorSpendUsd(userId) * 1e6)}`);
        effect = "the AI budget of this period is removed until the next payment; the account stays open";
      }
    }
    const amount = cents !== null ? `${(cents / 100).toFixed(2)} EUR` : minor !== null && currency ? `${minor} ${currency} (smallest unit)` : "amount unknown";
    const kind = action === "refund" ? "subscription-refund" : action.startsWith("chargeback") ? "subscription-dispute" : "subscription-adjustment";
    adminLog(PADDLE, userId, kind, `${action} ${id}: ${amount}, ${total ? "total" : adj.type === "partial" ? "partial" : "type unknown"}, ${status}; ${txn}${sub ? ` of ${sub.id}` : ""} — ${effect}`, true);
    return effect.startsWith("the AI budget") ? "budget_removed" as const : "logged" as const;
  });
  if (result === "budget_removed") {
    audit(userId, "account", "Subscription payment refunded: the plan's AI budget is removed until the next payment");
    emit(userId, { type: "usage" });
  }
  return result;
}
