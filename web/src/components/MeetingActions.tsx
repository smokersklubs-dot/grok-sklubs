import { useEffect, useState } from "react";
import { api, enc, errText } from "../api";
import { useT } from "../i18n";
import { openBoard } from "../lib/workboard";
import type { MeetingActionsCard } from "../../../server/src/meetingbot/types";
import { Icon } from "./Icon";
import "./StepGuide.css";
import "./meetingbot.css";

/**
 * Spec 09 V1-024 « suivi après la réunion » (server meetingbot/live.ts): the meeting's actions on one card, each
 * « qui — quoi — quand » with who it maps to (one of the owner's bots, or a member). The owner edits the lines, unticks
 * what is not needed, chooses « lancer » for the bots' tasks or not, and presses « Créer les tâches » (nothing exists on
 * the work board before, and nothing is ever sent to anyone). Wrong-shaped answers leave the card as it was.
 */
const isCard = (x: unknown): x is MeetingActionsCard => !!x && typeof x === "object" && (x as MeetingActionsCard).type === "meetingactions" && Array.isArray((x as MeetingActionsCard).actions);
interface Line { keep: boolean; text: string; who: string; when: string }

export function MeetingActionsCardView({ card: initial, botId, seq }: { card: MeetingActionsCard; botId: string; seq: number }) {
  const t = useT();
  const [local, setLocal] = useState<MeetingActionsCard | null>(null);
  useEffect(() => setLocal(null), [initial]);
  const card = local ?? initial;
  const actions = Array.isArray(card.actions) ? card.actions : [];
  const [lines, setLines] = useState<Line[]>(() => actions.map((a) => ({ keep: true, text: a.text, who: a.who, when: a.when })));
  const [launch, setLaunch] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pending = card.status === "pending";
  const created = card.status === "created";
  const kept = lines.filter((l) => l.keep && l.text.trim()).length;
  const anyBot = actions.some((a, i) => a.botId && lines[i]?.keep && lines[i]?.who === a.who);
  const edit = (i: number, patch: Partial<Line>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const act = async (action: "create" | "dismiss") => {
    setBusy(true); setError(null);
    try {
      const r = await api<{ card?: unknown }>("POST", `/bots/${enc(botId)}/rows/${seq}/meetingactions`, action === "create" ? { action, items: lines, launch: launch && anyBot } : { action });
      if (isCard(r?.card)) setLocal(r.card);
    } catch (e) { setError(errText(e)); } finally { setBusy(false); }
  };
  const n = (card.taskIds ?? []).filter(Boolean).length;
  return (
    <div className={`card mactions-card ${pending ? "is-pending" : ""}`}>
      <div className="card-head">
        <span className="logo-tile" aria-hidden="true"><Icon name="tasks" size={18} /></span>
        <div className="card-head-text">
          <p className="card-title">{t("mactions.title", { meeting: card.meeting })}</p>
          <p className="card-sub">{t("mactions.sub", { n: actions.length })}</p>
        </div>
      </div>
      {card.decisions?.length > 0 && <div className="mactions-decisions">
        <p className="mactions-label">{t("mactions.decisions")}</p>
        <ul>{card.decisions.map((d, i) => <li key={i}>{d}</li>)}</ul>
      </div>}
      {pending && <p className="card-reason">{t("mactions.hint")}</p>}
      <ol className="mactions-list">
        {actions.map((a, i) => {
          const l = lines[i] ?? { keep: true, text: a.text, who: a.who, when: a.when };
          const mapped = !pending || l.who === a.who;
          const tag = mapped && a.botName ? t("mactions.bot", { name: a.botName }) : mapped && a.memberName ? t("mactions.member", { name: a.memberName }) : "";
          const done = created && !!card.taskIds?.[i];
          return (
            <li key={i} className={`mactions-item ${pending && !l.keep ? "is-off" : ""} ${created && !done ? "is-off" : ""}`}>
              {pending
                ? <input type="checkbox" className="mactions-check" checked={l.keep} aria-label={t("mactions.keep", { title: l.text || a.text })} onChange={(e) => edit(i, { keep: e.target.checked })} />
                : <span className={`stepguide-mark ${done ? "is-ok" : ""}`} aria-hidden="true">{done ? <Icon name="check" size={13} /> : i + 1}</span>}
              {pending ? (
                <div className="mactions-fields">
                  <label className="mactions-field mactions-what"><span>{t("mactions.what")}</span><input className="input" value={l.text} maxLength={160} disabled={!l.keep} onChange={(e) => edit(i, { text: e.target.value })} /></label>
                  <label className="mactions-field"><span>{t("mactions.who")}</span><input className="input" value={l.who} maxLength={60} disabled={!l.keep} onChange={(e) => edit(i, { who: e.target.value })} /></label>
                  <label className="mactions-field"><span>{t("mactions.when")}</span><input className="input" value={l.when} maxLength={60} disabled={!l.keep} onChange={(e) => edit(i, { when: e.target.value })} /></label>
                  {tag && <span className="chip mactions-tag">{tag}</span>}
                </div>
              ) : (
                <div className="mactions-fields is-read">
                  <p className="mactions-text">{a.text}</p>
                  <p className="muted small">{a.who} · {a.when}{tag ? <> · <span className="chip mactions-tag">{tag}</span></> : null}</p>
                </div>
              )}
            </li>
          );
        })}
      </ol>
      {pending ? (
        <>
          {anyBot && <label className="wb-check mactions-launch"><input type="checkbox" checked={launch} onChange={(e) => setLaunch(e.target.checked)} /> {t("mactions.launch")}</label>}
          <div className="card-actions">
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => void act("dismiss")}>{t("mactions.no")}</button>
            <span className="spacer" />
            <button type="button" className="btn btn-accent" disabled={busy || !kept} onClick={() => void act("create")}><Icon name="tasks" size={15} /> {busy ? t("common.working") : t("mactions.create", { n: kept })}</button>
          </div>
        </>
      ) : created ? (
        <>
          <p className="card-outcome is-allowed"><Icon name="check" size={14} /> {t(card.launched ? "mactions.launched" : "mactions.created", { n })}</p>
          <div className="card-actions"><button type="button" className="btn btn-small" onClick={() => openBoard("board")}><Icon name="tasks" size={13} /> {t("mactions.openBoard")}</button></div>
        </>
      ) : <p className="card-outcome is-denied"><Icon name="close" size={14} /> {t("mactions.dismissed")}</p>}
      {error && <p className="card-error" role="alert">{error}</p>}
    </div>
  );
}
