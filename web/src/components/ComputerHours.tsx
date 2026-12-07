import { useEffect, useId, useRef, useState } from "react";
import { api, errText } from "../api";
import { useT } from "../i18n";
import { useStore } from "../store";
import { ErrorNote, Loading } from "./ui";

/** Server computerhours.ts hoursView. */
export interface ComputerHoursView { month: string; usedHours: number; capHours: number | null; ownCapHours: number | null; operatorCapHours: number | null; reached: boolean }

/**
 * L95 — Settings → Usage: the computer hours of this month (the bots' Linux computers awake), and the account's own cap
 * on them, separate from money and tokens. Shown only when bots have Linux computers. `initial`: the gallery's state.
 */
export function ComputerHoursBlock({ initial }: { initial?: ComputerHoursView }) {
  const t = useT();
  const id = useId();
  const kind = useStore((s) => s.computer?.kind);
  const tick = useStore((s) => s.usageTick);
  const [view, setView] = useState<ComputerHoursView | null>(initial ?? null);
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [readError, setReadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(!initial);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (initial || kind !== "linux" || busy) return;
    const controller = new AbortController();
    setLoading(true);
    api<ComputerHoursView>("GET", "/usage/computer-hours", undefined, controller.signal).then((v) => {
      if (!controller.signal.aborted && !saving.current) { setView(v); setReadError(null); }
    }, (e: unknown) => { if (!controller.signal.aborted && !saving.current) setReadError(errText(e)); })
      .finally(() => { if (!controller.signal.aborted && !saving.current) setLoading(false); });
    return () => controller.abort();
  }, [tick, kind, initial, retry, busy]);
  if (!initial && kind !== "linux") return null;
  const recovery = <>
    <ErrorNote>{readError}</ErrorNote>
    {readError && <button type="button" className="btn btn-small" disabled={loading || busy} onClick={() => setRetry(n => n + 1)}>{t("common.tryAgain")}</button>}
  </>;
  if (!view) return <><h4 className="caps-subheading">{t("chours.heading")}</h4>{recovery}{loading && <Loading />}</>;
  // The text being edited is independent of the last server snapshot.
  const value = draft ?? (view.ownCapHours != null ? String(view.ownCapHours) : "");
  const pct = view.capHours ? Math.min(100, Math.round((view.usedHours / view.capHours) * 100)) : 0;
  const tone = view.reached ? "is-over" : pct >= 80 ? "is-warn" : "";
  const dirty = value !== (view.ownCapHours != null ? String(view.ownCapHours) : "");
  const parsed = value.trim() === "" ? null : Number(value);
  const valid = parsed === null || (Number.isFinite(parsed) && parsed >= 0 && parsed <= 744);
  const save = async () => {
    if (saving.current || !dirty || !valid) return;
    saving.current = true;
    setBusy(true); setError(null); setSaved(false);
    try {
      const v = await api<ComputerHoursView>("PUT", "/usage/computer-hours", { hours: parsed });
      setView(v); setDraft(null); setReadError(null);
      setSaved(true); window.setTimeout(() => setSaved(false), 1800);
    } catch (e) { setError(errText(e)); } finally { saving.current = false; setBusy(false); }
  };
  const hours = (n: number) => t("chours.hours", { n: String(n).replace(".", t("chours.decimal")) });
  return (
    <section className="chours" aria-labelledby={`${id}h`}>
      <h4 className="caps-subheading" id={`${id}h`}>{t("chours.heading")}</h4>
      {recovery}
      <div className="cap-meter">
        <div className="meter-head">
          <span>{t("chours.thisMonth")}</span>
          <span className={`cap-figure ${tone}`}>{view.capHours ? `${hours(view.usedHours)} / ${hours(view.capHours)}` : hours(view.usedHours)}</span>
        </div>
        {view.capHours !== null && <div className={`meter ${tone}`} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={t("chours.heading")}><span style={{ width: `${pct}%` }} /></div>}
        <p className="field-hint">{view.reached ? t("chours.reached") : t("chours.hint")}{view.operatorCapHours !== null ? ` ${t("chours.operator", { n: hours(view.operatorCapHours) })}` : ""}</p>
      </div>
      <div className="chours-line">
        <label className="caps-line-label" htmlFor={`${id}v`}>{t("chours.cap")}</label>
        <div className="caps-line-limit">
          <input id={`${id}v`} className="input input-small" type="number" min={0} max={744} step={1} inputMode="decimal" placeholder={t("caps.none")} value={value} disabled={busy} onChange={(e) => { setDraft(e.target.value); setSaved(false); }} />
          <span className="muted small">{t("chours.perMonth")}</span>
        </div>
        <div className="caps-line-save">
          <button type="button" className="btn btn-small" disabled={busy || !dirty || !valid} onClick={() => void save()}>{t(busy ? "common.saving" : "common.save")}</button>
          {saved && <span className="chip state-ready" role="status">{t("common.saved")}</span>}
        </div>
      </div>
      {error && <p className="card-error" role="alert">{error}</p>}
    </section>
  );
}
