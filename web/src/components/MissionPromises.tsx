import { useState } from "react";
import { errText } from "../api";
import { useT } from "../i18n";
import { addMissionPromise, removeMissionPromise } from "../lib/workApi";
import type { MissionDetail } from "../types";
import { StatusChip } from "./Capability";
import { Icon } from "./Icon";
import { WorkSection } from "./WorkParts";
import { ErrorNote } from "./ui";

/**
 * Promesses prouvées (server/src/missionpromises.ts): what must be true when the mission ends. The bot cannot mark it
 * done until each promise is backed by a proof that still exists; the owner sees which ones hold and adds or removes
 * the ones not kept yet. The proof's existence is checked, its quality is the owner's to judge.
 */
export function MissionPromises({ mission, onChange }: { mission: MissionDetail; onChange: (m: MissionDetail) => void }) {
  const t = useT();
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const promises = mission.promises ?? [];
  const kept = promises.filter((p) => p.kept).length;
  const run = async (f: () => Promise<MissionDetail>) => {
    setBusy(true); setError("");
    try { onChange(await f()); setDraft(""); } catch (e) { setError(errText(e)); } finally { setBusy(false); }
  };
  if (!promises.length && !mission.access.canEdit) return null;
  return (
    <WorkSection id="promises" icon="target" title={t("mission.promises")} count={promises.length - kept}>
      <p className="muted">{promises.length ? t("mission.promises.kept", { kept, total: promises.length }) : t("mission.promises.none")}</p>
      {!!promises.length && (
        <ul className="home-rows">
          {promises.map((p) => (
            <li key={p.id} className="home-row" data-promise={p.id}>
              <span className="home-row-icon" aria-hidden="true"><Icon name={p.kept ? "check" : "target"} size={16} /></span>
              <span className="home-row-text">
                <span className="home-row-title">{p.text}</span>
                <span className="home-row-meta">{p.proof && p.kept ? t("mission.promises.proof", { proof: p.proof.label || p.proof.ref }) : p.proof ? t("mission.promises.gone") : t("mission.promises.waiting")}</span>
              </span>
              <StatusChip tone={p.kept ? "ok" : "warn"} icon={p.kept ? "check" : "clock"}>{t(p.kept ? "mission.promises.isKept" : "mission.promises.toProve")}</StatusChip>
              {mission.access.canEdit && !p.kept && (
                <button type="button" className="btn btn-small btn-ghost" disabled={busy} aria-label={t("mission.promises.remove")} onClick={() => run(() => removeMissionPromise(mission.id, p.id))}><Icon name="trash" size={14} /></button>
              )}
            </li>
          ))}
        </ul>
      )}
      {mission.access.canEdit && (
        <form className="row-gap" onSubmit={(e) => { e.preventDefault(); if (draft.trim()) run(() => addMissionPromise(mission.id, draft.trim())); }}>
          <input className="input" value={draft} maxLength={300} placeholder={t("mission.promises.placeholder")} aria-label={t("mission.promises.add")} onChange={(e) => setDraft(e.target.value)} />
          <button type="submit" className="btn btn-small" disabled={busy || !draft.trim()}><Icon name="plus" size={14} />{t("mission.promises.add")}</button>
        </form>
      )}
      {error && <ErrorNote>{error}</ErrorNote>}
    </WorkSection>
  );
}
