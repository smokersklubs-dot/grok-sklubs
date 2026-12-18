import { useContext, useState } from "react";
import { errText } from "../api";
import { useT } from "../i18n";
import { useStore } from "../store";
import { createMission } from "../lib/workApi";
import { openMission } from "../lib/workRoute";
import type { MissionDetail, Row } from "../types";
import { Icon } from "./Icon";
import { RowContext } from "./Transcript";
import { ErrorNote, Field, Modal } from "./ui";

/**
 * « Créer une mission depuis ce message » (dossier §4, docs/experience/MISSIONS-CREATIONS.md): an action of a message of
 * the main conversation with an agent; the window is pre-filled from the message (its first line as the title, the text
 * as the goal) and the mission keeps the exact message as its origin (POST /api/missions with `origin`). Also the plain
 * « Nouvelle mission » window of the Missions destination.
 */
export function MissionFromMessageAction({ row }: { row: Row }) {
  const t = useT();
  const { mode } = useContext(RowContext);
  const allowed = useStore((s) => { const b = s.bots[row.botId]; return !!b && b.kind === "agent" && (!b.access || b.access.canTalk); });
  const [open, setOpen] = useState(false);
  if (mode !== "main" || !allowed || row.body.kind !== "message" || row.body.streaming || !row.body.text.trim()) return null;
  const text = row.body.text.trim();
  const title = (text.split("\n").find((l) => l.trim()) ?? text).replace(/^[#>*\-\s]+/, "").slice(0, 120);
  return (
    <>
      <button type="button" className="msg-action" aria-label={t("mission.fromMessage")} title={t("mission.fromMessage")} onClick={() => setOpen(true)} data-action="mission-from-message">
        <Icon name="target" size={15} />
      </button>
      {open && (
        <NewMissionModal onClose={() => setOpen(false)} prefill={{ title, goal: text.slice(0, 4000), botId: row.botId, origin: { botId: row.botId, seq: row.seq, generation: row.generation } }}
          onCreated={(m) => {
            setOpen(false);
            useStore.getState().showToast(t("mission.created", { title: m.title }), { label: t("mission.openIt"), run: () => openMission(m.id) });
          }} />
      )}
    </>
  );
}

interface Prefill { title: string; goal: string; botId: string; origin?: { botId: string; seq: number; generation?: number } }

export function NewMissionModal({ onClose, onCreated, prefill }: { onClose: () => void; onCreated: (m: MissionDetail) => void; prefill?: Prefill }) {
  const t = useT();
  const bots = useStore((s) => s.bots);
  const agents = Object.values(bots).filter((b) => b.kind === "agent" && (!b.access || b.access.canTalk)).sort((a, b) => Number(b.primary) - Number(a.primary) || a.name.localeCompare(b.name));
  const [title, setTitle] = useState(prefill?.title ?? "");
  const [goal, setGoal] = useState(prefill?.goal ?? "");
  const [botId, setBotId] = useState(prefill?.botId ?? agents[0]?.id ?? "");
  const [startNow, setStartNow] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    if (!title.trim()) { setError(t("mission.edit.needTitle")); return; }
    setBusy(true); setError(null);
    try { onCreated(await createMission({ title: title.trim(), goal, botId, status: startNow ? "running" : "draft", ...(prefill?.origin && prefill.origin.botId === botId ? { origin: prefill.origin } : {}) })); }
    catch (e) { setError(errText(e)); } finally { setBusy(false); }
  };
  return (
    <Modal title={prefill?.origin ? t("mission.fromMessage") : t("missions.new")} onClose={onClose} size="md">
      <form className="modal-body mission-new" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        {prefill?.origin && <p className="muted">{t("mission.fromMessageHint")}</p>}
        <Field label={t("mission.field.title")} htmlFor="mission-new-title">
          <input id="mission-new-title" className="input" value={title} maxLength={160} onChange={(e) => setTitle(e.target.value)} autoFocus required />
        </Field>
        <Field label={t("mission.field.goal")} htmlFor="mission-new-goal">
          <textarea id="mission-new-goal" className="input" rows={5} value={goal} maxLength={4000} onChange={(e) => setGoal(e.target.value)} />
        </Field>
        <Field label={t("mission.responsible")} htmlFor="mission-new-bot">
          <select id="mission-new-bot" className="input" value={botId} onChange={(e) => setBotId(e.target.value)}>
            {agents.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </Field>
        <label className="check-row"><input type="checkbox" checked={startNow} onChange={(e) => setStartNow(e.target.checked)} /><span>{t("mission.startNow")}</span></label>
        {!agents.length && <p className="dest-note"><Icon name="info" size={14} />{t("mission.launch.noAgent")}</p>}
        <ErrorNote onDismiss={() => setError(null)}>{error}</ErrorNote>
        <div className="modal-foot">
          <button type="button" className="btn btn-ghost" onClick={onClose}>{t("common.cancel")}</button>
          <button type="submit" className="btn btn-accent" disabled={busy || !title.trim() || !botId}>{t("mission.create")}</button>
        </div>
      </form>
    </Modal>
  );
}
