import { useId, useState, type FormEvent } from "react";
import { api, enc, errText } from "../api";
import { useT, type Key } from "../i18n";
import { useStore } from "../store";
import type { Bot } from "../types";
import { Icon, Spinner } from "./Icon";
import { ErrorNote } from "./ui";

/**
 * « Paiement Stripe » (server: stripetrigger.ts): a ready-made webhook routine that wakes the bot on one Stripe event —
 * a payment of at least X, a cancelled subscription, an unpaid invoice. NewStripeTrigger creates it (Réglages du bot →
 * Routines); StripeSetup, inside the webhook's protection (HookSecurity.tsx), shows the one step to do in Stripe and
 * lets the owner change the event or the amount. Until Stripe's signing secret is pasted, every call is refused.
 */
export type StripeEvent = "payment" | "subscription_canceled" | "invoice_failed";
export interface StripePreset { event: StripeEvent; minAmount: number | null; currency: string }
export const STRIPE_EVENT_NAMES: Record<StripeEvent, string> = { payment: "payment_intent.succeeded", subscription_canceled: "customer.subscription.deleted", invoice_failed: "invoice.payment_failed" };
const EVENTS: StripeEvent[] = ["payment", "subscription_canceled", "invoice_failed"];
const CURRENCIES = ["eur", "usd", "gbp", "chf", "cad", "jpy"];

/** The event, amount and currency fields, shared by the creation form and the setup panel. */
function StripeFields({ value, onChange }: { value: StripePreset; onChange: (v: StripePreset) => void }) {
  const t = useT();
  const id = useId();
  const money = value.event !== "subscription_canceled";
  return (
    <div className="form-cols stripe-fields">
      <div className="field">
        <label className="field-label" htmlFor={`${id}e`}>{t("stripe.event")}</label>
        <select id={`${id}e`} className="input" value={value.event} onChange={(e) => onChange({ ...value, event: e.target.value as StripeEvent })}>
          {EVENTS.map((ev) => <option key={ev} value={ev}>{t(`stripe.event.${ev}` as Key)}</option>)}
        </select>
      </div>
      {money && (
        <div className="field">
          <label className="field-label" htmlFor={`${id}a`}>{t("stripe.minAmount")}</label>
          <span className="stripe-amount">
            <input id={`${id}a`} className="input" type="number" inputMode="decimal" min={0} step="any" value={value.minAmount ?? ""} placeholder="1000"
              onChange={(e) => onChange({ ...value, minAmount: e.target.value === "" ? null : Number(e.target.value) })} />
            <select className="input" aria-label={t("stripe.currency")} value={value.currency || "eur"} onChange={(e) => onChange({ ...value, currency: e.target.value })}>
              {CURRENCIES.map((c) => <option key={c} value={c}>{c.toUpperCase()}</option>)}
            </select>
          </span>
          <p className="field-hint">{t("stripe.minAmountHint")}</p>
        </div>
      )}
    </div>
  );
}

export function NewStripeTrigger({ bot, onDone }: { bot: Bot; onDone: (msg: string) => void }) {
  const t = useT();
  const id = useId();
  const [preset, setPreset] = useState<StripePreset>({ event: "payment", minAmount: 1000, currency: "eur" });
  const [name, setName] = useState("");
  const [prompt, setPrompt] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const valid = !!name.trim() && !!prompt.trim();
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!valid || busy) return;
    setBusy(true); setError(null);
    try {
      await api("POST", `/bots/${enc(bot.id)}/routines/stripe`, { ...preset, currency: preset.event === "subscription_canceled" ? "" : preset.currency, name: name.trim(), prompt: prompt.trim() });
      await useStore.getState().loadBundle(bot.id);
      onDone(t("stripe.created"));
    } catch (err) { setError(errText(err)); } finally { setBusy(false); }
  };
  return (
    <form className="native-trigger-form" onSubmit={submit}>
      <p className="muted small">{t("stripe.intro")}</p>
      <StripeFields value={preset} onChange={setPreset} />
      <div className="field">
        <label className="field-label" htmlFor={`${id}n`}>{t("common.name")}</label>
        <input id={`${id}n`} className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder={t(`stripe.namePh.${preset.event}` as Key)} />
      </div>
      <div className="field">
        <label className="field-label" htmlFor={`${id}p`}>{t("stripe.prompt")}</label>
        <textarea id={`${id}p`} className="input" rows={3} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder={t(`stripe.promptPh.${preset.event}` as Key)} />
        <p className="field-hint">{t("stripe.after")}</p>
      </div>
      <ErrorNote>{error}</ErrorNote>
      <div className="row-end">
        <button type="submit" className="btn btn-primary btn-small" disabled={!valid || busy}>{busy ? <><Spinner size={13} /> {t("common.creating")}</> : t("stripe.create")}</button>
      </div>
    </form>
  );
}

/** Inside a Stripe webhook's protection: the step to do in Stripe, the state of the signature, the event and amount. */
export function StripeSetup({ routineId, preset, signed, onPaste, onSaved }: { routineId: string; preset: StripePreset; signed: boolean; onPaste: () => void; onSaved: (p: StripePreset) => void }) {
  const t = useT();
  const [value, setValue] = useState<StripePreset>(preset);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dirty = JSON.stringify(value) !== JSON.stringify(preset);
  const save = async () => {
    setBusy(true); setError(null); setSaved(false);
    try { const p = await api<StripePreset>("PUT", `/routines/${enc(routineId)}/hook/stripe`, value); setValue(p); onSaved(p); setSaved(true); } catch (e) { setError(errText(e)); } finally { setBusy(false); }
  };
  return (
    <section className="stripe-setup" aria-label={t("stripe.setupTitle")}>
      <p className="action-title"><Icon name="bolt" size={14} /> {t("stripe.setupTitle")}</p>
      {!signed && <p className="callout is-warn"><Icon name="alert" size={15} /> <span>{t("stripe.waitingSecret")}</span></p>}
      <ol className="stripe-steps small">
        <li>{t("stripe.step1")}</li>
        <li>{t("stripe.step2")} <code>{STRIPE_EVENT_NAMES[value.event]}</code></li>
        <li>{t("stripe.step3")} <button type="button" className="btn btn-small" onClick={onPaste}><Icon name="clip" size={13} /> {t("hook.paste")}</button></li>
      </ol>
      <StripeFields value={value} onChange={(v) => { setValue(v); setSaved(false); }} />
      <ErrorNote onDismiss={() => setError(null)}>{error}</ErrorNote>
      <div className="hook-trust-actions">
        <button type="button" className="btn btn-small btn-primary" disabled={busy || !dirty} onClick={() => void save()}>{t("common.save")}</button>
        {saved && !dirty && <span className="muted small" role="status">{t("common.saved")}</span>}
        <a className="btn btn-small btn-ghost" href="https://docs.stripe.com/webhooks" target="_blank" rel="noopener noreferrer">{t("stripe.docs")} <Icon name="external" size={12} /></a>
      </div>
    </section>
  );
}
