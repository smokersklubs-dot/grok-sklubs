/**
 * MCP elicitation (server mcpelicit.ts): a connected app asks the owner a question in the chat. The app's name is shown;
 * the owner fills the small form and sends it, refuses, or leaves it for later (« Plus tard » = cancel). The bot never
 * answers it. A question that asks for a password or a secret can only be refused.
 */
import { useId, useState } from "react";
import { api, errText } from "../api";
import { useT, type Key } from "../i18n";
import type { Card } from "../types";
import { Icon } from "./Icon";

type ElicitCard = Extract<Card, { type: "elicit" }>;
type Value = string | number | boolean;

export function ElicitCardView({ card, botId }: { card: ElicitCard; botId: string }) {
  const t = useT();
  const uid = useId();
  const [values, setValues] = useState<Record<string, Value>>(() => Object.fromEntries(card.fields.filter((f) => f.default !== undefined).map((f) => [f.name, f.default!])));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pending = card.status === "pending";
  const send = async (action: "accept" | "decline" | "cancel") => {
    setBusy(true); setError(null);
    try { await api("POST", `/bots/${encodeURIComponent(botId)}/elicitations/${encodeURIComponent(card.elicitId)}`, action === "accept" ? { action, content: values } : { action }); }
    catch (e) { setError(errText(e)); } finally { setBusy(false); }
  };
  const set = (name: string, v: Value | undefined) => setValues((x) => { const n = { ...x }; if (v === undefined || v === "") delete n[name]; else n[name] = v; return n; });
  return (
    <div className="card elicit-card">
      <div className="card-head">
        <span className={`logo-tile ${pending ? "is-warn" : "is-ok"}`} aria-hidden="true"><Icon name="plug" size={18} /></span>
        <div className="card-head-text">
          <p className="card-title">{t("elicit.title", { app: card.app })}</p>
          <p className="card-sub">{t(`elicit.status.${card.status}` as Key)}</p>
        </div>
      </div>
      <p className="card-reason">{card.message}</p>
      {card.sensitive && <p className="card-error" role="alert"><Icon name="alert" size={13} /> {t("elicit.sensitive")}</p>}
      {pending && !card.sensitive && card.fields.length > 0 && (
        <form className="editor elicit-form" onSubmit={(e) => { e.preventDefault(); void send("accept"); }}>
          {card.fields.map((f) => (
            <div className="field" key={f.name}>
              {f.kind === "boolean" ? (
                <label className="checkbox-row"><input type="checkbox" checked={values[f.name] === true} onChange={(e) => set(f.name, e.target.checked)} /> {f.title}</label>
              ) : (<>
                <label className="field-label" htmlFor={`${uid}${f.name}`}>{f.title}{f.required && " *"}</label>
                {f.kind === "enum" ? (
                  <select id={`${uid}${f.name}`} className="input" value={String(values[f.name] ?? "")} onChange={(e) => set(f.name, e.target.value)}>
                    <option value="">—</option>
                    {f.options!.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                ) : (
                  <input id={`${uid}${f.name}`} className="input" required={f.required} value={String(values[f.name] ?? "")}
                    type={f.kind === "number" || f.kind === "integer" ? "number" : f.format === "email" ? "email" : f.format === "date" ? "date" : f.format === "uri" ? "url" : "text"}
                    step={f.kind === "integer" ? 1 : undefined} min={f.min} max={f.max} minLength={f.minLength} maxLength={f.maxLength ?? 2000}
                    onChange={(e) => set(f.name, f.kind === "number" || f.kind === "integer" ? (e.target.value === "" ? undefined : Number(e.target.value)) : e.target.value)} />
                )}
              </>)}
              {f.description && <p className="field-hint">{f.description}</p>}
            </div>
          ))}
        </form>
      )}
      {pending && (
        <div className="card-actions">
          <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => void send("cancel")}>{t("elicit.later")}</button>
          <span className="spacer" />
          <button type="button" className="btn" disabled={busy} onClick={() => void send("decline")}>{t("elicit.decline")}</button>
          {!card.sensitive && <button type="button" className="btn btn-accent" disabled={busy} onClick={() => void send("accept")}><Icon name="check" size={14} /> {t("elicit.send")}</button>}
        </div>
      )}
      <p className="card-note"><Icon name="shield" size={13} /> {t("elicit.note", { app: card.app })}</p>
      {error && <p className="card-error" role="alert">{error}</p>}
    </div>
  );
}
