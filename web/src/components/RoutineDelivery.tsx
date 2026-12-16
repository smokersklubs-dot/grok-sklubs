import { useEffect, useId, useState } from "react";
import { api, enc, errText } from "../api";
import { useT, type Key } from "../i18n";
import type { Routine } from "../types";
import { Icon, Spinner } from "./Icon";
import { ErrorNote } from "./ui";
import "./RoutineDelivery.css";

/**
 * Where a routine's result goes and « lire et préparer seulement » (server routinedelivery.ts), and the last run's
 * checklist Done / Blocked / Skipped (server agent/routinechecklist.ts). Shown under a routine in Settings → Routines.
 */
const DESTS = ["thread", "chat", "telegram", "slack", "discord", "matrix", "signal", "whatsapp", "imessage", "group", "file", "webhook", "none"] as const;
type Dest = (typeof DESTS)[number];
interface Choices { telegram: boolean; slack: boolean; discord: boolean; matrix: boolean; signal: boolean; whatsapp: boolean; imessage: boolean; groups: { id: string; label: string }[]; webhooks: { id: string; label: string }[] }
interface Delivery { dest: Dest; target: string; readOnly: boolean; choices: Choices }

const available = (d: Dest, c: Choices) => (d === "telegram" || d === "slack" || d === "discord" || d === "matrix" || d === "signal" || d === "whatsapp" || d === "imessage" ? c[d] : d === "group" ? c.groups.length > 0 : d === "webhook" ? c.webhooks.length > 0 : true);

export function RoutineDelivery({ r, startOpen }: { r: Routine; startOpen?: boolean }) {
  const t = useT();
  const ids = { dest: useId(), target: useId(), ro: useId() };
  const [open, setOpen] = useState(!!startOpen);
  const [saved, setSaved] = useState<Delivery | null>(null);
  const [form, setForm] = useState<Delivery | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    let dead = false;
    api<Delivery>("GET", `/routines/${enc(r.id)}/delivery`).then((d) => { if (!dead) { setSaved(d); setForm(d); } }, (e: unknown) => { if (!dead) setError(errText(e)); });
    return () => { dead = true; };
  }, [open, r.id]);
  const dirty = !!form && !!saved && (form.dest !== saved.dest || form.target !== saved.target || form.readOnly !== saved.readOnly);
  const needsTarget = form?.dest === "group" || form?.dest === "webhook";
  const targets = form?.dest === "group" ? form.choices.groups : form?.dest === "webhook" ? form.choices.webhooks : [];
  const save = async () => {
    if (!form) return;
    setBusy(true); setError(null);
    try { const d = await api<Delivery>("PUT", `/routines/${enc(r.id)}/delivery`, { dest: form.dest, target: form.target, readOnly: form.readOnly }); setSaved(d); setForm(d); }
    catch (e) { setError(errText(e)); }
    finally { setBusy(false); }
  };
  return (
    <div className="routine-edit">
      <button type="button" className="link small" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <Icon name="send" size={12} /> {t("routineDel.open")}
      </button>
      {open && (
        <form className="routine-edit-form" onSubmit={(e) => { e.preventDefault(); if (dirty && !busy && (!needsTarget || form?.target)) void save(); }}>
          {!form ? <p className="small muted"><Spinner size={11} /> {t("common.loading")}</p> : (
            <>
              <div className="field">
                <label className="field-label" htmlFor={ids.dest}>{t("routineDel.dest")}</label>
                <select id={ids.dest} className="input" value={form.dest} onChange={(e) => setForm({ ...form, dest: e.target.value as Dest, target: "" })}>
                  {DESTS.map((d) => <option key={d} value={d} disabled={!available(d, form.choices) && d !== saved?.dest}>{t(`routineDel.${d}` as Key)}</option>)}
                </select>
                <p className="field-hint">{t(`routineDel.${form.dest}Hint` as Key)}</p>
              </div>
              {needsTarget && (
                <div className="field">
                  <label className="field-label" htmlFor={ids.target}>{t(form.dest === "group" ? "routineDel.pickGroup" : "routineDel.pickWebhook")}</label>
                  <select id={ids.target} className="input" value={form.target} onChange={(e) => setForm({ ...form, target: e.target.value })}>
                    <option value="">—</option>
                    {targets.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
                  </select>
                </div>
              )}
              <label className="check-row" htmlFor={ids.ro}>
                <input id={ids.ro} type="checkbox" checked={form.readOnly} onChange={(e) => setForm({ ...form, readOnly: e.target.checked })} />
                <span><strong>{t("routineDel.readOnly")}</strong><br /><span className="small muted">{t("routineDel.readOnlyHint")}</span></span>
              </label>
            </>
          )}
          <ErrorNote>{error}</ErrorNote>
          <div className="row-end">
            <span className="spacer" />
            <button type="submit" className="btn btn-small btn-primary" disabled={!dirty || busy || (needsTarget && !form?.target)}>
              {busy ? <><Spinner size={12} /> {t("routineEdit.saving")}</> : t("routineEdit.save")}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

type PartStatus = "done" | "blocked" | "skipped" | "missing";
interface Checklist { parts: string[] | null; last: { runId: string; updatedAt: number; items: { part: string; status: PartStatus | null; note: string }[] } | null }

/** The last run's checklist, when the routine's instruction has several parts. */
export function RoutineChecklist({ r }: { r: Routine }) {
  const t = useT();
  const [view, setView] = useState<Checklist | null>(null);
  useEffect(() => {
    let dead = false;
    api<Checklist>("GET", `/routines/${enc(r.id)}/checklist`).then((v) => { if (!dead) setView(v); }, () => undefined);
    return () => { dead = true; };
  }, [r.id, r.lastRunAt]);
  if (!view?.last?.items.length) return null;
  const icon = (s: PartStatus | null) => (s === "done" ? "check" : s === "blocked" ? "alert" : s === "skipped" ? "chevronRight" : "clock");
  return (
    <div className="routine-checklist">
      <p className="small muted">{t("routineCheck.title")}</p>
      <ul className="routine-checklist-list">
        {view.last.items.map((it, i) => (
          <li key={i} className={`routine-check is-${it.status ?? "open"}`}>
            <Icon name={icon(it.status)} size={12} />
            <span className="routine-check-part">{it.part}</span>
            <span className="routine-check-state">{t(`routineCheck.${it.status ?? "open"}` as Key)}</span>
            {it.note && <span className="routine-check-note small muted">{it.note}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}
