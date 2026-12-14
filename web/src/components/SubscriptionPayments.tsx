import { useEffect, useState } from "react";
import { api, errText } from "../api";
import { euros, intlTag, sideText } from "../i18n";
import { useStore } from "../store";
import type { HostedPlan } from "../types";
import type { SubscriptionPaymentsView } from "../../../server/src/billing/subscription-types";
import { ErrorNote } from "./ui";

const TEXT = {
  fr: {
    title: "Abonnement en ligne", plan: "Offre mensuelle", manage: "Gérer ou résilier mon abonnement",
    confirm: "J'accepte le paiement de {price} par mois et le renouvellement automatique. Je peux résilier depuis mon espace de facturation.",
    pay: "Continuer vers le paiement", opening: "Ouverture…", sandbox: "Mode test : aucun paiement réel.",
    canceled: "Résiliation prévue le {date}.", reconcile: "Une demande de paiement attend une vérification. Contacte le support avant de recommencer.",
    returned: "Retour du paiement : le statut ci-dessus se met à jour après confirmation du service de paiement.",
    closed: "Le paiement a été fermé. Consulte le statut de ton abonnement avant de recommencer.",
    cancelCheckout: "Annuler cette demande de paiement non réglée",
  },
  en: {
    title: "Online subscription", plan: "Monthly plan", manage: "Manage or cancel my subscription",
    confirm: "I agree to pay {price} each month with automatic renewal. I can cancel from my billing portal.",
    pay: "Continue to payment", opening: "Opening…", sandbox: "Test mode: no real payment.",
    canceled: "Cancellation scheduled for {date}.", reconcile: "A payment request needs verification. Contact support before trying again.",
    returned: "Back from checkout: your status above updates after confirmation from the payment service.",
    closed: "Checkout was closed. Check your subscription status before trying again.",
    cancelCheckout: "Cancel this unpaid checkout request",
  },
};

export function SubscriptionPayments({ plans }: { plans: HostedPlan[] }) {
  const accountId = useStore(s => s.user?.id);
  return accountId ? <AccountSubscriptionPayments key={accountId} accountId={accountId} plans={plans} /> : null;
}
function AccountSubscriptionPayments({ accountId, plans }: { accountId: string; plans: HostedPlan[] }) {
  const locale = useStore(s => s.locale), tick = useStore(s => s.usageTick);
  const text = sideText("subscriptionPayments", TEXT, locale);
  const [view, setView] = useState<SubscriptionPaymentsView | null>(null);
  const [error, setError] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const [chosen, setChosen] = useState(""), [accepted, setAccepted] = useState(false);
  const [returned] = useState(() => {
    const url = new URL(location.href), status = url.searchParams.get("subscription");
    if (status !== "success" && status !== "cancel") return null;
    url.searchParams.delete("subscription"); history.replaceState(history.state, "", url);
    return status;
  });
  useEffect(() => {
    const controller = new AbortController();
    api<SubscriptionPaymentsView>("GET", "/billing/subscription", undefined, controller.signal, accountId)
      .then(setView, e => { if (!controller.signal.aborted) setError(errText(e)); });
    return () => controller.abort();
  }, [accountId, tick]);
  const offered = plans.filter(p => p.kind !== "free" && p.priceEur > 0);
  const plan = offered.find(p => p.id === (chosen || view?.pendingPlanId)) ?? offered[0];
  const open = async (portal: boolean) => {
    if (busy || (!portal && (!plan || !accepted))) return;
    setBusy(true); setError(null);
    try {
      const { url } = await api<{ url: string }>("POST", `/billing/subscription/${portal ? "portal" : "checkout"}`,
        portal ? {} : { planId: plan.id, acceptedPriceEur: plan.priceEur, acceptRecurring: true }, undefined, accountId);
      if (useStore.getState().user?.id === accountId) location.assign(url);
    } catch (e) { if (useStore.getState().user?.id === accountId) setError(errText(e)); }
    finally { setBusy(false); }
  };
  const cancelCheckout = async () => {
    if (busy) return;
    setBusy(true); setError(null);
    try {
      await api("POST", "/billing/subscription/checkout/cancel", { confirm: true }, undefined, accountId);
      const next = await api<SubscriptionPaymentsView>("GET", "/billing/subscription", undefined, undefined, accountId);
      if (useStore.getState().user?.id === accountId) { setView(next); setAccepted(false); setChosen(""); }
    } catch (e) { if (useStore.getState().user?.id === accountId) setError(errText(e)); }
    finally { setBusy(false); }
  };
  if (!view?.enabled && !view?.managed && !error) return null;
  return <section className="hosted-card" aria-label={text.title} aria-busy={busy}>
    <h3>{text.title}</h3><ErrorNote>{error}</ErrorNote>
    {returned && <p role="status">{returned === "success" ? text.returned : text.closed}</p>}
    {view?.environment === "sandbox" && <p className="muted small">{text.sandbox}</p>}
    {view?.cancelAt && <p>{text.canceled.replace("{date}", new Date(view.cancelAt).toLocaleDateString(intlTag(locale)))}</p>}
    {view?.canCancelCheckout && <button className="btn btn-small" type="button" disabled={busy} onClick={() => void cancelCheckout()}>{text.cancelCheckout}</button>}
    {view?.managed ? <button className="btn btn-small" type="button" disabled={busy} onClick={() => void open(true)}>{busy ? text.opening : text.manage}</button>
      : view?.reconciliationRequired ? <p role="status">{text.reconcile}</p>
      : view?.enabled && plan && <>
        <label>{text.plan}<select className="input" value={plan.id} disabled={busy} onChange={e => { setChosen(e.target.value); setAccepted(false); }}>
          {offered.map(p => <option key={p.id} value={p.id}>{({ fr: p.nameFr } as Record<string, string>)[locale] ?? p.nameEn} · {euros(p.priceEur, locale)}</option>)}
        </select></label>
        <label className="check"><input type="checkbox" checked={accepted} disabled={busy} onChange={e => setAccepted(e.target.checked)} />{text.confirm.replace("{price}", euros(plan.priceEur, locale))}</label>
        <button className="btn btn-primary btn-small" type="button" disabled={busy || !accepted} onClick={() => void open(false)}>{busy ? text.opening : text.pay}</button>
      </>}
  </section>;
}
