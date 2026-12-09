import { useEffect, useId, useState } from "react";
import { api, errText } from "../api";
import { useT } from "../i18n";
import { useStore } from "../store";
import type { Bot } from "../types";
import { Icon, Spinner } from "./Icon";
import { ErrorNote, Toggle } from "./ui";
import "./NightShift.css";

/**
 * « Mode nuit » (Réglages → Points quotidiens; server nightshift.ts): the night window, which work waits for it (routines
 * marked « la nuit », heavy work of the chosen bots), and the morning summary (« Résumé de 7 h ») — who posts it, at
 * what time, with a push or not. « Voir un exemple » shows the summary as it would read now, without posting it.
 */
export interface NightShiftView {
  enabled: boolean; start: string; end: string; summaryAt: string; heavy: boolean; botIds: string[];
  who: "lead" | "each"; push: boolean; timezone: string; inNight: boolean; nextStart: number | null;
}

export function NightShift({ initial }: { /** Gallery: a fixed state, no server call. */ initial?: NightShiftView }) {
  const t = useT();
  const id = useId();
  const bots = useStore((s) => s.bots);
  const team = Object.values(bots).filter((b: Bot) => b.kind === "agent" && !b.access);
  const [cfg, setCfg] = useState<NightShiftView | null>(initial ?? null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (initial) return;
    let dead = false;
    api<NightShiftView>("GET", "/night-shift").then((c) => { if (!dead) setCfg(c); }, (e) => { if (!dead) setError(errText(e)); });
    return () => { dead = true; };
  }, [initial]);
  useEffect(() => { if (!note) return; const timer = window.setTimeout(() => setNote(null), 2200); return () => window.clearTimeout(timer); }, [note]);

  const put = async (patch: Partial<NightShiftView>) => {
    if (!cfg) return;
    const before = cfg;
    setCfg({ ...cfg, ...patch }); setError(null);
    try { setCfg(await api<NightShiftView>("PUT", "/night-shift", patch)); setNote(t("common.saved")); } catch (e) { setCfg(before); setError(errText(e)); }
  };
  const time = (key: "start" | "end" | "summaryAt", value: string) => { if (/^\d{2}:\d{2}$/.test(value) && cfg && cfg[key] !== value) void put({ [key]: value }); };
  const showPreview = async () => {
    setBusy(true); setError(null);
    try { setPreview((await api<{ title: string; text: string }>("POST", "/night-shift/preview")).text); } catch (e) { setError(errText(e)); } finally { setBusy(false); }
  };
  const toggleBot = (botId: string, on: boolean) => cfg && void put({ botIds: on ? [...cfg.botIds, botId] : cfg.botIds.filter((x) => x !== botId) });

  return (
    <section className="night-shift" aria-labelledby={`${id}h`}>
      <h3 className="pane-heading" id={`${id}h`}><Icon name="moon" size={15} /> {t("night.title")}</h3>
      <p className="muted small">{t("night.intro")}</p>
      <ErrorNote onDismiss={() => setError(null)}>{error}</ErrorNote>
      {cfg && (
        <>
          <div className="action-row">
            <div>
              <p className="action-title">{t("night.toggle")}</p>
              <p className="muted small">{cfg.enabled ? t(cfg.inNight ? "night.nowNight" : "night.nowDay", { start: cfg.start, end: cfg.end }) : t("night.off")}</p>
            </div>
            <Toggle checked={cfg.enabled} label={t("night.toggle")} onChange={(v) => void put({ enabled: v })} />
          </div>
          <div className="night-times">
            <div className="field">
              <label className="field-label" htmlFor={`${id}s`}>{t("night.start")}</label>
              <input id={`${id}s`} className="input input-narrow" type="time" value={cfg.start} onChange={(e) => time("start", e.target.value)} />
            </div>
            <div className="field">
              <label className="field-label" htmlFor={`${id}e`}>{t("night.end")}</label>
              <input id={`${id}e`} className="input input-narrow" type="time" value={cfg.end} onChange={(e) => time("end", e.target.value)} />
            </div>
            <div className="field">
              <label className="field-label" htmlFor={`${id}m`}>{t("night.summaryAt")}</label>
              <input id={`${id}m`} className="input input-narrow" type="time" value={cfg.summaryAt} onChange={(e) => time("summaryAt", e.target.value)} />
            </div>
          </div>
          <p className="field-hint">{t("night.timezone", { tz: cfg.timezone })}</p>
          <fieldset className="night-fieldset">
            <legend className="field-label">{t("night.what")}</legend>
            <p className="muted small">{t("night.whatHint")}</p>
            <label className="check-row">
              <input type="checkbox" checked={cfg.heavy} onChange={(e) => void put({ heavy: e.target.checked })} />
              <span><strong>{t("night.heavy")}</strong><br /><span className="small muted">{t("night.heavyHint")}</span></span>
            </label>
            {cfg.heavy && team.length > 1 && (
              <div className="night-bots">
                <p className="small">{t(cfg.botIds.length ? "night.botsSome" : "night.botsAll")}</p>
                <ul>
                  {team.map((b) => (
                    <li key={b.id}><label className="check-row"><input type="checkbox" checked={cfg.botIds.includes(b.id)} onChange={(e) => toggleBot(b.id, e.target.checked)} /> {b.name}</label></li>
                  ))}
                </ul>
              </div>
            )}
          </fieldset>
          <fieldset className="night-fieldset">
            <legend className="field-label">{t("night.summary")}</legend>
            <div className="night-who" role="radiogroup" aria-label={t("night.summary")}>
              {(["lead", "each"] as const).map((w) => (
                <label key={w} className="check-row">
                  <input type="radio" name={`${id}who`} checked={cfg.who === w} onChange={() => void put({ who: w })} />
                  <span>{t(w === "lead" ? "night.whoLead" : "night.whoEach")}</span>
                </label>
              ))}
            </div>
            <label className="check-row">
              <input type="checkbox" checked={cfg.push} onChange={(e) => void put({ push: e.target.checked })} />
              <span>{t("night.push")}</span>
            </label>
          </fieldset>
          <div className="row-gap">
            <button type="button" className="btn btn-small" disabled={busy} onClick={() => void showPreview()}>{busy ? <Spinner size={12} /> : <Icon name="eye" size={13} />} {t("night.preview")}</button>
            {note && <span className="muted small" role="status">{note}</span>}
          </div>
          {preview && <pre className="night-preview" aria-live="polite">{preview.replace(/\*\*/g, "")}</pre>}
        </>
      )}
    </section>
  );
}
