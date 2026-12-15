import { useEffect, useState } from "react";
import { api, errText } from "../api";
import { useT } from "../i18n";
import { useStore } from "../store";
import { ErrorNote, Toggle } from "./ui";

/**
 * Night shift settings (Réglages → Points quotidiens, server nightshiftroutes.ts): heavy routines of the
 * chosen bots only start inside the night window. Extracted from AppSettings.tsx (size ratchet).
 */
export interface NightShiftState { enabled: boolean; heavy: boolean; botIds: string[]; start: string; end: string }

export function NightShiftSection() {
  const t = useT();
  const bots = useStore((s) => s.bots);
  const [night, setNight] = useState<NightShiftState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    api<NightShiftState>("GET", "/night-shift").then((n) => setNight(n), () => setNight(null));
  }, []);
  useEffect(() => {
    if (!note) return;
    const timer = window.setTimeout(() => setNote(null), 2200);
    return () => window.clearTimeout(timer);
  }, [note]);

  const putNight = async (patch: Partial<NightShiftState>) => {
    if (!night) return;
    const before = night;
    setNight({ ...night, ...patch });
    setError(null);
    try {
      setNight(await api<NightShiftState>("PUT", "/night-shift", patch));
      setNote(t("common.saved"));
    } catch (e) {
      setNight(before);
      setError(errText(e));
    }
  };

  if (!night) return <ErrorNote>{error}</ErrorNote>;
  return (
    <>
      <ErrorNote>{error}</ErrorNote>
      <h3 className="pane-heading">{t("settings.night.title")}</h3>
      <div className="action-row">
        <div>
          <p className="action-title">{t("settings.night.enable")}</p>
          <p className="muted small">{t("settings.night.enableHint")}</p>
        </div>
        <Toggle checked={night.enabled} label={t("settings.night.enable")} onChange={(v) => void putNight({ enabled: v })} />
      </div>
      {night.enabled && (
        <>
          <div className="action-row">
            <div>
              <p className="action-title">{t("settings.night.heavy")}</p>
              <p className="muted small">{t("settings.night.heavyHint")}</p>
            </div>
            <Toggle checked={night.heavy} label={t("settings.night.heavy")} onChange={(v) => void putNight({ heavy: v })} />
          </div>
          <div className="row-gap">
            <label className="field"><span className="field-label">{t("settings.night.start")}</span>
              <input className="input input-narrow" type="time" value={night.start} onChange={(e) => { if (/^\d{2}:\d{2}$/.test(e.target.value)) void putNight({ start: e.target.value }); }} />
            </label>
            <label className="field"><span className="field-label">{t("settings.night.end")}</span>
              <input className="input input-narrow" type="time" value={night.end} onChange={(e) => { if (/^\d{2}:\d{2}$/.test(e.target.value)) void putNight({ end: e.target.value }); }} />
            </label>
          </div>
          <p className="field-hint">{t("settings.night.windowHint")}</p>
          <div className="field">
            <span className="field-label">{t("settings.night.bots")}</span>
            {Object.values(bots).filter((b) => b.kind === "agent" && !b.access).map((b) => (
              <label key={b.id} className="check-row">
                <input type="checkbox" checked={night.botIds.includes(b.id)} onChange={(e) => void putNight({ botIds: e.target.checked ? [...night.botIds, b.id] : night.botIds.filter((x) => x !== b.id) })} />
                <span>{b.name}</span>
              </label>
            ))}
            <p className="field-hint">{t("settings.night.allBots")}</p>
          </div>
        </>
      )}
      {note && <span className="muted small" role="status">{note}</span>}
    </>
  );
}
