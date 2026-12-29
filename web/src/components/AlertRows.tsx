/**
 * Notices et événements du fil (extrait de Transcript.tsx, alertes épurées 28/12/2026).
 *
 * En Mode Simple (défaut épuré, lib/cleanchat.ts) : plus de gros bandeaux qui écrasent
 * la conversation. Une alerte = une ligne discrète (point de couleur selon le ton,
 * texte sur une ligne, action compacte en petit lien, détail dépliant à la demande).
 * La déduplication (une seule occurrence par alerte, mise à jour, réapparition après
 * résolution, appel commencé/terminé regroupé) vit dans
 * server/src/clientshared/alerts.ts et s'applique dans RowItems (Transcript.tsx).
 * Aucune information de sécurité perdue : une erreur reste visible en entier
 * (dépliée par défaut, point rouge), juste sans bandeau. En mode complet,
 * l'affichage d'avant (pilule + boutons) est inchangé.
 */
import { useState } from "react";
import { api, errText } from "../api";
import { useT } from "../i18n";
import { useStore, type AppSection } from "../store";
import type { RowBody } from "../types";
import { isHumanSummary } from "../lib/callSummary";
import { callClock } from "../lib/format";
import { eventFolds, noticeFolds, watchActionsShown } from "../lib/cleanchat";
import { useSimpleMode } from "../lib/simplemode";
import { botStatusOf, type BotStatusHistoryEntry } from "../../../server/src/clientshared/botstatus"; // statut du bot épuré : une ligne par tour
import { useTick } from "./ui";
import { Icon } from "./Icon";
import { PlanNoticeActions } from "./Hosted";
import { SubLimitNoticeActions } from "./SubLimit";
import { RouteNoticeActions } from "./RoomRouting";
import { RelayEventRow } from "./RelayEventRow";
import { TurnNoticeActions } from "./TurnCards";
import { ENGINE_BRAND } from "../lib/engines";

type NoticeBody = Extract<RowBody, { kind: "notice" }>;
type EventBody = Extract<RowBody, { kind: "event" }>;

/** A server notice. One that says the bot stopped at its step limit carries a "Continue" button. */
export function NoticeRow({ body, botId, seq, readOnly, botName, createdAt, statusHistory }: { body: NoticeBody; botId: string; seq: number; readOnly: boolean; botName?: string; createdAt?: number; statusHistory?: BotStatusHistoryEntry[] }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  // Détail à la demande : le texte long se déplie ; une erreur critique reste dépliée par défaut.
  const [open, setOpen] = useState(body.tone === "error");
  const guest = useStore((s) => !!s.bots[botId]?.access);
  const simple = useSimpleMode((s) => s.simple);
  const action = body.action;
  const actions = (
    <>
      {action?.kind === "continue" && (action.status === "pending" && !readOnly ? (
        <button type="button" className="btn btn-small notice-action" disabled={busy} onClick={async () => {
          setBusy(true);
          setFailed(null);
          try { await api("POST", `/bots/${botId}/rows/${seq}/continue`); } catch (e) { setFailed(errText(e)); setBusy(false); }
        }}>
          <Icon name="play" size={13} /> {t(busy ? "notice.continuing" : "notice.continue")}
        </button>
      ) : action.status === "done" ? <em className="notice-done">{t("notice.continued")}</em> : null)}
      {action?.kind === "settings" && !readOnly && (
        <button type="button" className="btn btn-small notice-action" onClick={() => useStore.getState().openAppSettings(action.section as AppSection)}>
          {action.section === "usage" ? <><Icon name="chart" size={13} /> {t("caps.openUsage")}</> : action.section === "team" ? <>{t("care.openTeam")}</> : action.section === "pages" ? <><Icon name="shield" size={13} /> {t("claims.open")}</> : <><Icon name="key" size={13} /> {t("health.openKeys")}</>}
        </button>
      )}
      {action?.kind === "plan" && !readOnly && <PlanNoticeActions action={action} guest={guest} />}
      {action?.kind === "watch" && <WatchNoticeActions action={action} botId={botId} seq={seq} readOnly={readOnly} createdAt={createdAt} />}
      {action?.kind === "sublimit" && <SubLimitNoticeActions action={action} botId={botId} seq={seq} readOnly={readOnly} />}
      {action?.kind === "route" && <RouteNoticeActions action={action} botId={botId} seq={seq} readOnly={readOnly} />}{action && <TurnNoticeActions action={action} botId={botId} seq={seq} readOnly={readOnly} />}
      {failed && <span className="notice-error" role="alert">{failed}</span>}
    </>
  );
  // Statut du bot épuré : silence, blocage, bascule de secours du même tour =
  // UNE ligne discrète qui se met à jour sur place (regroupement botstatus.ts,
  // appliqué dans RowItems), mention courte pour le secours, historique des
  // bascules et texte complet dans le détail dépliant. Plus d'empilement de
  // pastilles turquoise au nom du bot.
  const status = simple ? botStatusOf(body) : null;
  if (status) {
    const short = (status.kind === "switch" || status.kind === "limit") && botName ? t("status.backup", { name: botName }) : null;
    const detail = [...(short ? [body.text] : []), ...(statusHistory ?? []).map((h) => h.text)];
    return (
      <div className={`notice is-line is-status is-${body.tone} ${status.open ? "is-live" : ""} ${action ? "has-action" : ""}`} data-seq={seq} role={status.open ? "status" : undefined} aria-live={status.open ? "polite" : undefined}>
        <span className="notice-dot" aria-hidden="true" />
        <span className="notice-text" title={short ? body.text : undefined}>{short ?? body.text}</span>
        {actions}
        {detail.length > 0 && (
          <button type="button" className="link notice-detail" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
            {statusHistory?.length ? t("status.history", { n: statusHistory.length }) : t(open ? "notice.hideDetails" : "notice.details")} <Icon name={open ? "chevronDown" : "chevronRight"} size={12} />
          </button>
        )}
        {open && detail.length > 0 && (
          <span className="status-history">
            {detail.map((line, i) => <span key={i} className="status-history-line">{line}</span>)}
          </span>
        )}
      </div>
    );
  }
  // Épuré : notice résolue/info = ligne discrète ; alerte/actionnable = une ligne
  // discrète aussi (point de ton + action compacte + détail dépliant), plus de bandeau.
  if (simple && noticeFolds(body.tone, action)) {
    return <div className="notice is-folded" data-seq={seq}><span>{body.text}</span></div>;
  }
  if (simple) {
    const long = body.text.length > 90;
    return (
      <div className={`notice is-line is-${body.tone} ${action ? "has-action" : ""}`} data-seq={seq} role={body.tone === "error" ? "alert" : undefined}>
        <span className="notice-dot" aria-hidden="true" />
        <span className={`notice-text ${open ? "is-open" : ""}`} title={open ? undefined : body.text}>{body.text}</span>
        {actions}
        {long && (
          <button type="button" className="link notice-detail" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
            {t(open ? "notice.hideDetails" : "notice.details")} <Icon name={open ? "chevronDown" : "chevronRight"} size={12} />
          </button>
        )}
      </div>
    );
  }
  return (
    <div className={`notice is-${body.tone} ${action ? "has-action" : ""}`} data-seq={seq}>
      <span>{body.text}</span>
      {actions}
    </div>
  );
}

type WatchAction = Extract<NonNullable<NoticeBody["action"]>, { kind: "watch" }>;

/**
 * The turn watch's notices (server agent/watch.ts). "Not answering yet": Wait, Switch AI for this message (when the bot has
 * a next model), Check the Claude / ChatGPT connection (a subscription bot: its settings, where the engine's sign-in is).
 * "Seems stuck": Keep waiting, Stop and resume. Once answered, or once the turn moved on, the notice only tells.
 */
function WatchNoticeActions({ action, botId, seq, readOnly, createdAt }: { action: WatchAction; botId: string; seq: number; readOnly: boolean; createdAt?: number }) {
  const t = useT();
  const [busy, setBusy] = useState<"wait" | "switch" | "stop" | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const simple = useSimpleMode((s) => s.simple);
  const open = action.status === "pending" || action.status === "waiting";
  // Épuré : pas de boutons tant que le silence n'est pas prolongé (cleanchat.ts) ;
  // le temps qui passe les fait apparaître sur la ligne de statut, sans rechargement.
  const now = useTick(5000, simple && open && action.watch === "silent");
  if (!open || readOnly) return null;
  const choices = watchActionsShown(action.watch, createdAt ? now - createdAt : null, simple);
  const choose = async (choice: "wait" | "switch" | "stop") => {
    setBusy(choice);
    setFailed(null);
    try { await api("POST", `/bots/${botId}/rows/${seq}/watch`, { choice }); } catch (e) { setFailed(errText(e)); }
    setBusy(null);
  };
  const checkEngine = () => {
    useStore.getState().openBotSettings(botId, "general");
    // The engine's box (sign-in state, Restart) sits under the brain picker: brought into view once the panel is open.
    window.setTimeout(() => document.querySelector(".engine-box")?.scrollIntoView({ block: "center", behavior: "smooth" }), 250);
  };
  return (
    <div className="notice-actions" role="group" aria-label={action.watch === "silent" ? t("watch.silentGroup") : t("watch.stalledGroup")}>
      {/* Épuré : « Attendre » ne fait rien (c'est le défaut), il disparaît ;
          les vrais choix n'arrivent que si le blocage dure (choices). */}
      {!simple && action.status === "pending" && (
        <button type="button" className="btn btn-small" disabled={busy !== null} onClick={() => void choose("wait")}>
          <Icon name="clock" size={13} /> {t(action.watch === "silent" ? "watch.wait" : "watch.keepWaiting")}
        </button>
      )}
      {!simple && action.status === "waiting" && <em className="notice-done">{t("watch.waiting")}</em>}
      {choices && action.watch === "silent" && action.next && (
        <button type="button" className="btn btn-small" disabled={busy !== null} title={t("watch.switchTitle", { next: action.next })} onClick={() => void choose("switch")}>
          <Icon name="refresh" size={13} /> {t(busy === "switch" ? "common.working" : "watch.switch")}
        </button>
      )}
      {choices && action.watch === "silent" && action.engine && (
        <button type="button" className="btn btn-small btn-ghost" disabled={busy !== null} onClick={checkEngine}>
          <Icon name="key" size={13} /> {t("watch.checkEngine", { brand: ENGINE_BRAND[action.engine] })}
        </button>
      )}
      {action.watch === "stalled" && (
        <button type="button" className="btn btn-small" disabled={busy !== null} onClick={() => void choose("stop")}>
          <Icon name="play" size={13} /> {t(busy === "stop" ? "common.working" : "watch.stopResume")}
        </button>
      )}
      {failed && <span className="notice-error" role="alert">{failed}</span>}
    </div>
  );
}

export function EventRow({ body, botName, botId, seq, canUndo }: { body: EventBody; botName: string; botId: string; seq: number; canUndo: boolean }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const t = useT();
  const call = body.call;
  const lines = call?.transcript ?? [];
  const simple = useSimpleMode((s) => s.simple);
  // Épuré : événement système = ligne discrète, sans score ; appel/self-update/relais gardent leur ligne.
  if (simple && eventFolds(body.event)) {
    return <div className="event is-folded" data-seq={seq}><span>{body.text}</span></div>;
  }
  if (body.event === "progress") {
    // An interim update the bot posted during long work: a light line, not its reply.
    return (
      <div className="event is-progress" data-seq={seq}>
        <span className="event-line"><Icon name="clock" size={12} /> <span>{body.text}</span></span>
      </div>
    );
  }
  if (body.event === "selfupdate") {
    // Only the owner can undo a self-update or an edit to SOUL.md.
    return (
      <div className={`event is-selfupdate ${simple ? "is-line" : ""}`} data-seq={seq}>
        <span className="event-line">
          <Icon name="wrench" size={13} /> <span>{body.text}</span>
          {canUndo && body.undo?.status === "available" && (
            <button type="button" className="link" disabled={busy} onClick={async () => {
              setBusy(true);
              try { await api("POST", `/bots/${botId}/rows/${seq}/undo`); }
              catch (e) { setBusy(false); useStore.getState().showToast(errText(e)); }
            }}>{t("event.undoSelf")}</button>
          )}
          {body.undo?.status === "undone" && <em className="muted">{t("event.undoneSelf")}</em>}
        </span>
      </div>
    );
  }
  if (body.event === "cheer") {
    // The bot celebrated a gem it found (its character went wild at the same moment).
    return (
      <div className="event is-cheer" data-seq={seq}>
        <span className="event-line">
          <span className="cheer-spark" aria-hidden="true">
            <Icon name="star" size={13} />
          </span>
          <span className="cheer-text">{t("event.cheer", { reason: body.text })}</span>
          {body.gem && <span className="cheer-score">{t(`gem.kind.${body.gem.kind}`)} · {body.gem.score}/100</span>}
        </span>
        {body.gem && (body.gem.why || body.gem.value) && (
          <span className="cheer-why">
            {body.gem.why}
            {body.gem.value ? <b> · {body.gem.value}</b> : null}
          </span>
        )}
      </div>
    );
  }
  // Something happened on the user's own computer (Sklubot Relais): control, Stop, a refusal, a command and its output.
  if (body.event === "relay") return <RelayEventRow text={body.text} warn={body.tone === "warn"} seq={seq} botId={botId} cmd={body.cmd} />;
  if (body.event !== "call") {
    return (
      <div className="event" data-seq={seq}>
        <span>{body.text}</span>
      </div>
    );
  }
  const ended = call?.phase === "ended" && typeof call.durationMs === "number";
  const summary = call?.summary && isHumanSummary(call.summary) ? call.summary : null;
  // Épuré : l'appel (commencé puis terminé regroupés par la déduplication) tient en
  // une ligne discrète ; résumé et transcription vivent dans le détail dépliant.
  if (simple) {
    const detail = !!summary || lines.length > 0;
    return (
      <div className="event is-call is-line" data-seq={seq}>
        <span className="event-line">
          <Icon name="phone" size={13} />
          <span>{ended ? callLine(body.text) : body.text}</span>
          {ended && (
            <span className="event-duration" title={t("event.callDuration")}>
              <span className="sr-only">{t("event.callDuration")} </span>
              {callClock(Math.round((call?.durationMs ?? 0) / 1000) * 1000)}
            </span>
          )}
          {detail && (
            <button type="button" className="link notice-detail" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
              {t(open ? "notice.hideDetails" : "notice.details")} <Icon name={open ? "chevronDown" : "chevronRight"} size={12} />
            </button>
          )}
        </span>
        {open && summary && <span className="event-summary">{summary}</span>}
        {open && lines.length > 0 && (
          <div className="event-transcript">
            {lines.map((l, i) => (
              <p key={i}>
                <b>{l.role === "user" ? t("common.you") : botName}</b> {l.text}
              </p>
            ))}
          </div>
        )}
      </div>
    );
  }
  return (
    <div className="event is-call" data-seq={seq}>
      <span className="event-line">
        <Icon name="phone" size={13} />
        <span>{ended ? callLine(body.text) : body.text}</span>
        {ended && (
          <span className="event-duration" title={t("event.callDuration")}>
            <span className="sr-only">{t("event.callDuration")} </span>
            {callClock(Math.round((call?.durationMs ?? 0) / 1000) * 1000)}
          </span>
        )}
      </span>
      {summary && <span className="event-summary">{summary}</span>}
      {lines.length > 0 && (
        <>
          <button type="button" className="link" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
            {t(open ? "event.hideTranscript" : "event.showTranscript")}
          </button>
          {open && (
            <div className="event-transcript">
              {lines.map((l, i) => (
                <p key={i}>
                  <b>{l.role === "user" ? t("common.you") : botName}</b> {l.text}
                </p>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** Audit 7: the ended line carries its duration once (the clock beside it), not « … · 35 s 0:34 ». */
const callLine = (text: string) => text.replace(/ · (\d+ s|\d+:\d\d)(?= |$)/, "");
