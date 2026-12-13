import { useState } from "react";
import { errText } from "../api";
import { useT, type Key } from "../i18n";
import { changedFields, draftOf, patchOf, reapply, type MissionDraft } from "../lib/missionView";
import { conflictOf, updateMission } from "../lib/workApi";
import { money, shortDate } from "../lib/format";
import type { MissionDetail } from "../types";
import { MISSION_STATUSES } from "../../../server/src/missiontypes";
import { Icon } from "./Icon";
import { ErrorNote, Field } from "./ui";

/**
 * Editing a mission (title, goal, state, constraints) with its revision: the save names the revision the form started
 * on; when someone — a bot, another member — changed the mission meanwhile, the server refuses (409) and sends the
 * latest. The form then shows the latest with the person's changes put back on top, says which fields were changed by
 * both (with the other value), and the person saves again or drops their changes. Nothing is overwritten silently.
 */
const pad = (n: number) => String(n).padStart(2, "0");
/** ms → the value of an <input type="datetime-local"> in the person's time zone. */
export function localInput(ms: number | null): string {
  if (ms == null) return "";
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function MissionEdit({ mission, onSaved, onCancel }: { mission: MissionDetail; onSaved: (m: MissionDetail) => void; onCancel: () => void }) {
  const t = useT();
  const [base, setBase] = useState<{ draft: MissionDraft; rev: number }>(() => ({ draft: draftOf(mission), rev: mission.rev }));
  const [draft, setDraft] = useState<MissionDraft>(() => draftOf(mission));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<{ clashes: (keyof MissionDraft)[]; theirs: MissionDraft } | null>(null);
  const set = (p: Partial<MissionDraft>) => setDraft((d) => ({ ...d, ...p }));
  const changed = changedFields(base.draft, draft);

  const save = async () => {
    if (!draft.title.trim()) { setError(t("mission.edit.needTitle")); return; }
    setBusy(true); setError(null);
    try {
      onSaved(await updateMission(mission.id, patchOf(base.draft, draft, base.rev)));
    } catch (e) {
      const c = conflictOf(e);
      if (c?.code === "revision_conflict" && c.mission) {
        const theirs = draftOf(c.mission);
        const next = reapply(base.draft, draft, theirs);
        setBase({ draft: theirs, rev: c.mission.rev });
        setDraft(next.draft);
        setConflict({ clashes: next.clashes, theirs });
      } else setError(errText(e));
    } finally { setBusy(false); }
  };
  const dropMine = () => { setDraft(base.draft); setConflict(null); };
  const shown = (k: keyof MissionDraft, d: MissionDraft): string => {
    if (k === "status") return t(`mission.status.${d.status}` as Key);
    if (k === "budgetUsd") return d.budgetUsd == null ? t("mission.none") : money(d.budgetUsd);
    if (k === "deadline") return d.deadline == null ? t("mission.none") : shortDate(d.deadline);
    if (k === "approvals") return t(`mission.approvals.${d.approvals}` as Key);
    return String(d[k]) || t("mission.none");
  };

  return (
    <form className="mission-edit" onSubmit={(e) => { e.preventDefault(); void save(); }} aria-labelledby="mission-edit-title">
      <h3 id="mission-edit-title" className="sr-only">{t("mission.edit.title")}</h3>
      {conflict && (
        <div className="work-conflict" role="alert">
          <p className="work-conflict-head"><Icon name="alert" size={16} />{t("mission.conflict.text")}</p>
          {conflict.clashes.length > 0 && (
            <ul className="work-conflict-list">
              {conflict.clashes.map((k) => <li key={k}>{t("mission.conflict.field", { field: t(`mission.field.${k}` as Key), theirs: shown(k, conflict.theirs), mine: shown(k, draft) })}</li>)}
            </ul>
          )}
          <div className="row-gap">
            <button type="submit" className="btn btn-small btn-accent" disabled={busy || !changed.length}>{t("mission.conflict.reapply")}</button>
            <button type="button" className="btn btn-small btn-ghost" onClick={dropMine}>{t("mission.conflict.drop")}</button>
          </div>
        </div>
      )}
      <Field label={t("mission.field.title")} htmlFor="mission-edit-name">
        <input id="mission-edit-name" className="input" value={draft.title} maxLength={160} onChange={(e) => set({ title: e.target.value })} required />
      </Field>
      <Field label={t("mission.field.goal")} htmlFor="mission-edit-goal">
        <textarea id="mission-edit-goal" className="input" rows={4} value={draft.goal} maxLength={4000} onChange={(e) => set({ goal: e.target.value })} />
      </Field>
      <div className="mission-edit-row">
        <Field label={t("mission.field.status")} htmlFor="mission-edit-status">
          <select id="mission-edit-status" className="input" value={draft.status} onChange={(e) => set({ status: e.target.value as MissionDraft["status"] })}>
            {MISSION_STATUSES.filter((s) => s !== "decision" || base.draft.status === "decision").map((s) => <option key={s} value={s}>{t(`mission.status.${s}` as Key)}</option>)}
          </select>
        </Field>
        <Field label={t("mission.field.budgetUsd")} htmlFor="mission-edit-budget">
          <input id="mission-edit-budget" className="input" type="number" min={0} step={0.5} inputMode="decimal" value={draft.budgetUsd ?? ""} onChange={(e) => set({ budgetUsd: e.target.value === "" ? null : Math.max(0, Number(e.target.value)) })} />
        </Field>
        <Field label={t("mission.field.deadline")} htmlFor="mission-edit-deadline">
          <input id="mission-edit-deadline" className="input" type="datetime-local" value={localInput(draft.deadline)} onChange={(e) => set({ deadline: e.target.value ? new Date(e.target.value).getTime() : null })} />
        </Field>
        <Field label={t("mission.field.approvals")} htmlFor="mission-edit-approvals">
          <select id="mission-edit-approvals" className="input" value={draft.approvals} onChange={(e) => set({ approvals: e.target.value as MissionDraft["approvals"] })}>
            <option value="default">{t("mission.approvals.default")}</option>
            <option value="ask_first">{t("mission.approvals.ask_first")}</option>
          </select>
        </Field>
      </div>
      {mission.statusSource === "board" && <p className="dest-note"><Icon name="info" size={14} />{t("mission.edit.boardNote")}</p>}
      <ErrorNote onDismiss={() => setError(null)}>{error}</ErrorNote>
      {!conflict && (
        <div className="row-gap mission-edit-foot">
          <button type="button" className="btn btn-small btn-ghost" onClick={onCancel}>{t("common.cancel")}</button>
          <button type="submit" className="btn btn-small btn-accent" disabled={busy || !changed.length}>{t("mission.edit.save")}</button>
        </div>
      )}
      {conflict && <div className="row-gap mission-edit-foot"><button type="button" className="btn btn-small btn-ghost" onClick={onCancel}>{t("common.cancel")}</button></div>}
    </form>
  );
}
