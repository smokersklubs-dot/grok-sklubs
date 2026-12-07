import { useId, useState } from "react";
import { useT } from "../i18n";
import { Icon } from "./Icon";

/**
 * OBT-146 — what a webhook routine accepts (server: hookfilters.ts): one event type and « field equals value »
 * conditions. A call that does not fit is listed under the refused or ignored calls with its reason; nothing runs.
 */
export interface HookFilter { path: string; equals: string }
export interface HookFilterValue { eventType: string; filters: HookFilter[] }
export const MAX_HOOK_FILTERS = 128;

export function HookFilters({ value, busy, onSave }: { value: HookFilterValue; busy: boolean; onSave: (v: HookFilterValue) => Promise<boolean> }) {
  const t = useT();
  const uid = useId();
  const [eventType, setEventType] = useState(value.eventType);
  const [rows, setRows] = useState<HookFilter[]>(value.filters);
  const [saved, setSaved] = useState(false);
  const touch = () => setSaved(false);
  const edit = (i: number, patch: Partial<HookFilter>) => { touch(); setRows((list) => list.map((r, k) => (k === i ? { ...r, ...patch } : r))); };
  const dirty = eventType.trim() !== value.eventType || JSON.stringify(rows) !== JSON.stringify(value.filters);
  const incomplete = rows.some((r) => !r.path.trim());
  const save = async () => {
    const ok = await onSave({ eventType: eventType.trim(), filters: rows.map((r) => ({ path: r.path.trim(), equals: r.equals })) });
    setSaved(ok);
  };

  return (
    <details className="hook-filters" open={value.filters.length > 0 || !!value.eventType}>
      <summary>{t("hook.filters.title", { n: value.filters.length + (value.eventType ? 1 : 0) })}</summary>
      <p className="field-hint">{t("hook.filters.hint")}</p>
      <form onSubmit={(e) => { e.preventDefault(); if (!incomplete) void save(); }}>
        <div className="field">
          <label className="field-label" htmlFor={`${uid}e`}>{t("hook.filters.eventType")}</label>
          <input id={`${uid}e`} className="input input-small" maxLength={120} spellCheck={false} autoComplete="off" value={eventType} onChange={(e) => { touch(); setEventType(e.target.value); }} />
          <p className="field-hint">{t("hook.filters.eventTypeHint")}</p>
        </div>
        {rows.length === 0 ? <p className="muted small">{t("hook.filters.none")}</p> : (
          <ul className="hook-filter-rows">
            {rows.map((r, i) => (
              <li key={i}>
                <input className="input input-small" aria-label={t("hook.filters.path")} placeholder="data.object.status" maxLength={120} spellCheck={false} autoComplete="off" value={r.path} onChange={(e) => edit(i, { path: e.target.value })} />
                <input className="input input-small" aria-label={t("hook.filters.equals")} placeholder={t("hook.filters.equals")} maxLength={300} spellCheck={false} autoComplete="off" value={r.equals} onChange={(e) => edit(i, { equals: e.target.value })} />
                <button type="button" className="btn btn-small btn-ghost" aria-label={t("hook.filters.remove")} title={t("hook.filters.remove")} disabled={busy} onClick={() => { touch(); setRows((list) => list.filter((_, k) => k !== i)); }}><Icon name="trash" size={13} /></button>
              </li>
            ))}
          </ul>
        )}
        <div className="hook-trust-actions">
          <button type="button" className="btn btn-small" disabled={busy || rows.length >= MAX_HOOK_FILTERS} onClick={() => { touch(); setRows((list) => [...list, { path: "", equals: "" }]); }}><Icon name="plus" size={13} /> {t("hook.filters.add")}</button>
          <button type="submit" className="btn btn-small btn-primary" disabled={busy || !dirty || incomplete}>{t("hook.filters.save")}</button>
          {saved && !dirty && <span className="muted small" role="status">{t("hook.filters.saved")}</span>}
        </div>
      </form>
    </details>
  );
}
