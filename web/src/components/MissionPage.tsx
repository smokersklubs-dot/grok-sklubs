import { useState } from "react";
import { errText } from "../api";
import { useT, type Key } from "../i18n";
import { useStore } from "../store";
import { orderDecisions, progressOf } from "../lib/missionView";
import { missionActivity } from "../lib/workApi";
import { useMission } from "../lib/useWorkData";
import { openConversationTarget, openMission } from "../lib/workRoute";
import { dateTime, money, relTime } from "../lib/format";
import type { MissionDetail, WorkEvent, WorkLink } from "../types";
import { CreationCard } from "./CreationsView";
import { Icon, type IconName } from "./Icon";
import { MissionEdit } from "./MissionEdit";
import { MissionPromises } from "./MissionPromises";
import { BotName, MissionStateChip, ProgressBar, WorkPageHead, WorkSection } from "./WorkParts";
import { Empty, ErrorNote, Loading, useTick } from "./ui";
import { StatusChip } from "./Capability";

/**
 * A mission's page (`?view=missions&mission=<id>`, resolver path `/missions/<id>`): its goal and state, the companion
 * responsible and the helpers, the constraints, the decisions (each opens its exact message), the créations, the
 * executions and conversations linked to it, the activity (newest first, older pages on demand), and the editing with
 * its revision (MissionEdit.tsx). Live: a newer revision announced by the server reloads it (lib/useWorkData.ts).
 * `embedded`: inside a conversation on a phone (« Travail »), without the way back to the list.
 */
export function MissionPage({ id, embedded = false }: { id: string; embedded?: boolean }) {
  const t = useT();
  const m = useMission(id);
  const [editing, setEditing] = useState(false);
  const back = () => openMission(null);
  if (!m.data) {
    return (
      <section className={`main dest-page work-view mission-page${embedded ? " is-embedded" : ""}`} aria-labelledby="mission-title">
        {!embedded && <WorkPageHead backLabel={t("mission.back")} onBack={back} titleId="mission-title" title={t("dest.missions")} />}
        <div className="dest-body">
          {m.loading && <Loading label={t("mission.loading")} />}
          {m.error && (
            <div className="work-empty">
              <ErrorNote>{m.error}</ErrorNote>
              <div className="row-gap"><button type="button" className="btn btn-small" onClick={m.reload}>{t("cap.action.retry")}</button>{!embedded && <button type="button" className="btn btn-small btn-ghost" onClick={back}>{t("mission.back")}</button>}</div>
            </div>
          )}
        </div>
      </section>
    );
  }
  const mission = m.data;
  return (
    <section className={`main dest-page work-view mission-page${embedded ? " is-embedded" : ""}`} aria-labelledby="mission-title" data-mission={mission.id}>
      {embedded ? <h2 id="mission-title" className="mission-embedded-title">{mission.title}</h2> : (
        <WorkPageHead backLabel={t("mission.back")} onBack={back} titleId="mission-title" title={mission.title}
          actions={mission.access.canEdit && !editing ? <button type="button" className="btn btn-small" onClick={() => setEditing(true)}><Icon name="edit" size={15} />{t("mission.edit.open")}</button> : undefined}>
          <MissionStateChip state={mission.state} />
          <BotName botId={mission.botId} />
          {!mission.access.canEdit && <span className="work-meta-item"><Icon name="eye" size={13} />{t("mission.readOnly")}</span>}
        </WorkPageHead>
      )}
      <div className="dest-body">
        {embedded && <div className="work-page-meta"><MissionStateChip state={mission.state} /><BotName botId={mission.botId} /></div>}
        {editing ? (
          <WorkSection id="edit" icon="edit" title={t("mission.edit.title")}>
            <MissionEdit mission={mission} onSaved={(next) => { m.set(next); setEditing(false); }} onCancel={() => setEditing(false)} />
          </WorkSection>
        ) : <MissionSummaryBlock mission={mission} />}
        <MissionPromises mission={mission} onChange={m.set} />
        <MissionDecisions mission={mission} />
        <MissionCreations mission={mission} />
        <MissionLinks mission={mission} />
        <MissionActivity mission={mission} />
      </div>
    </section>
  );
}

function MissionSummaryBlock({ mission }: { mission: MissionDetail }) {
  const t = useT();
  const now = useTick(60_000);
  const progress = progressOf(mission);
  const c = mission.constraints;
  return (
    <WorkSection id="goal" icon="target" title={t("mission.goal")}>
      {mission.goal ? <p className="mission-goal">{mission.goal}</p> : <p className="muted">{t("mission.noGoal")}</p>}
      {(progress !== null || mission.progressNote) && (
        <div className="mission-progress">
          <ProgressBar value={progress} label={t("missions.progress")} />
          {mission.progressNote && <p className="work-card-note">{mission.progressNote}</p>}
        </div>
      )}
      <dl className="work-facts">
        <div><dt>{t("mission.responsible")}</dt><dd><BotName botId={mission.botId} /></dd></div>
        {mission.helperIds.length > 0 && <div><dt>{t("mission.helpers")}</dt><dd className="work-facts-bots">{mission.helperIds.map((h) => <BotName key={h} botId={h} />)}</dd></div>}
        <div><dt>{t("mission.field.deadline")}</dt><dd>{c.deadline != null ? dateTime(c.deadline) : t("mission.none")}</dd></div>
        <div><dt>{t("mission.field.budgetUsd")}</dt><dd>{c.budgetUsd != null ? money(c.budgetUsd) : t("mission.none")}</dd></div>
        <div><dt>{t("mission.field.approvals")}</dt><dd>{t(`mission.approvals.${c.approvals}` as Key)}</dd></div>
        <div><dt>{t("mission.origin")}</dt><dd>{t(`mission.origin.${mission.origin.kind}` as Key)}{mission.origin.target && <> · <button type="button" className="link" onClick={() => openConversationTarget(mission.origin.target!)}>{t("mission.openOrigin")}</button></>}</dd></div>
        <div><dt>{t("mission.created.at")}</dt><dd>{relTime(mission.createdAt, now)}</dd></div>
      </dl>
      {mission.statusSource === "board" ? <p className="dest-note"><Icon name="tasks" size={14} />{t("mission.fromBoard")}</p> : <MissionLaunchNote mission={mission} now={now} />}
    </WorkSection>
  );
}

/** Whether the mission was entrusted to its agent (the native engine, server/src/missionlaunch.ts), or why not yet. */
function MissionLaunchNote({ mission, now }: { mission: MissionDetail; now: number }) {
  const t = useT();
  const bots = useStore((s) => s.bots);
  if (mission.origin.kind === "board") return null;
  const l = mission.launch;
  if (l) {
    return (
      <p className="dest-note" data-launch="done"><Icon name="bolt" size={14} />
        {t("mission.launch.done", { bot: bots[l.botId]?.name ?? "?", time: relTime(l.at, now) })}{" · "}
        <button type="button" className="link" onClick={() => { if (!openConversationTarget(l.target)) useStore.getState().showToast(t("work.cannotOpen")); }}>{t("mission.launch.open")}</button>
      </p>
    );
  }
  const key: Key | null = !mission.botId || !bots[mission.botId] ? "mission.launch.noAgent"
    : mission.status === "draft" ? "mission.launch.draft"
    : mission.status === "running" ? (bots[mission.botId].access ? "mission.launch.notStarted" : "mission.launch.resave") : null;
  return key ? <p className="dest-note" data-launch="none"><Icon name="info" size={14} />{t(key)}</p> : null;
}

function activityText(e: WorkEvent, t: ReturnType<typeof useT>): string {
  const d = e.data as { reason?: string; status?: string };
  if (e.kind === "launched") return t("mission.activity.launched", { bot: e.text });
  if (e.kind === "launch_skipped") return t(`mission.activity.skipped.${d.reason === "not_owner" || d.reason === "error" ? d.reason : "no_agent"}` as Key, { bot: e.text });
  if (e.kind === "agent_goal") {
    const s = ["complete", "blocked", "limit", "stopped"].includes(String(d.status)) ? String(d.status) : "stopped";
    return t(`mission.activity.goal.${s}` as Key) + (e.text ? ` — ${e.text}` : "");
  }
  return e.text;
}

const DECISION_TONE: Record<string, { tone: "warn" | "ok" | "neutral"; icon: IconName; key: Key }> = {
  pending: { tone: "warn", icon: "hand", key: "mission.decision.pending" },
  allowed: { tone: "ok", icon: "check", key: "mission.decision.allowed" },
  always: { tone: "ok", icon: "check", key: "mission.decision.allowed" },
  denied: { tone: "neutral", icon: "close", key: "mission.decision.denied" },
};

function MissionDecisions({ mission }: { mission: MissionDetail }) {
  const t = useT();
  const now = useTick(60_000);
  const decisions = orderDecisions(mission.decisions);
  const open = (target: MissionDetail["decisions"][number]["target"]) => { if (!openConversationTarget(target)) useStore.getState().showToast(t("work.cannotOpen")); };
  return (
    <WorkSection id="decisions" icon="hand" title={t("mission.decisions")} count={mission.pendingDecisions}>
      {decisions.length ? (
        <ul className="home-rows">
          {decisions.map((d) => {
            const s = DECISION_TONE[d.status] ?? { tone: "neutral" as const, icon: "check" as IconName, key: "mission.decision.other" as Key };
            return (
              <li key={d.approvalId}>
                <button type="button" className="home-row" onClick={() => open(d.target)} data-decision={d.approvalId}>
                  <span className="home-row-icon" aria-hidden="true"><Icon name="hand" size={16} /></span>
                  <span className="home-row-text">
                    <span className="home-row-title">{d.title || d.tool}</span>
                    <span className="home-row-meta">{t("mission.decision.asked", { time: relTime(d.askedAt, now) })} · {t("mission.decision.open")}</span>
                  </span>
                  <StatusChip tone={s.tone} icon={s.icon}>{t(s.key)}</StatusChip>
                </button>
              </li>
            );
          })}
        </ul>
      ) : <p className="muted">{t("mission.noDecision")}</p>}
    </WorkSection>
  );
}

function MissionCreations({ mission }: { mission: MissionDetail }) {
  const t = useT();
  const now = useTick(60_000);
  return (
    <WorkSection id="creations" icon="layers" title={t("mission.creations")} count={mission.creations.length}>
      {mission.creations.length ? (
        <ul className="creation-grid is-compact">{mission.creations.map((c) => <li key={c.id}><CreationCard c={c} now={now} /></li>)}</ul>
      ) : <p className="muted">{t("mission.noCreation")}</p>}
    </WorkSection>
  );
}

const LINK_ICON: Record<WorkLink["kind"], IconName> = { conversation: "chat", message: "chat", decision: "hand", execution: "bolt", creation: "layers", page: "globe", file: "file", source: "external", routine: "clock" };

/** What the mission is linked to, except its decisions and créations (their own sections). */
function MissionLinks({ mission }: { mission: MissionDetail }) {
  const t = useT();
  const shown = mission.links.filter((l) => l.kind !== "decision" && l.kind !== "creation");
  const open = (l: WorkLink) => {
    const s = useStore.getState();
    if (l.target) { if (!openConversationTarget(l.target)) s.showToast(t("work.cannotOpen")); return; }
    if (l.kind === "page" && mission.botId && s.bots[mission.botId]) { s.selectBot(mission.botId); s.showArtifact({ token: l.ref, title: l.label || l.ref, botId: mission.botId }); return; }
    if (l.kind === "execution" && l.ref.startsWith("goal:") && mission.botId && s.bots[mission.botId]) { s.selectBot(mission.botId); return; }
    if (l.kind === "file" && mission.botId && s.bots[mission.botId]) { s.selectBot(mission.botId); s.toggleDetails(true); s.showToast(t("palette.fileAt", { path: l.ref })); }
  };
  return (
    <WorkSection id="links" icon="chat" title={t("mission.links")} count={shown.length}>
      {shown.length ? (
        <ul className="home-rows">
          {shown.map((l) => {
            const label = l.label || (l.kind === "execution" ? t(`mission.exec.${l.ref.split(":")[0]}` as Key) : l.ref);
            const meta = t(`mission.link.${l.kind}` as Key);
            return (
              <li key={l.id}>
                {l.kind === "source" ? (
                  <a className="home-row" href={l.ref} target="_blank" rel="noopener noreferrer">
                    <span className="home-row-icon" aria-hidden="true"><Icon name="external" size={16} /></span>
                    <span className="home-row-text"><span className="home-row-title">{label}</span><span className="home-row-meta">{t("mission.link.source")}</span></span>
                  </a>
                ) : (
                  <button type="button" className="home-row" onClick={() => open(l)} disabled={l.kind === "routine" || (l.kind === "execution" && !l.ref.startsWith("goal:")) || (!l.target && (l.kind === "conversation" || l.kind === "message"))}>
                    <span className="home-row-icon" aria-hidden="true"><Icon name={LINK_ICON[l.kind]} size={16} /></span>
                    <span className="home-row-text"><span className="home-row-title">{label}</span><span className="home-row-meta">{meta}</span></span>
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      ) : <p className="muted">{t("mission.noLink")}</p>}
    </WorkSection>
  );
}

const PAGE = 30;
function MissionActivity({ mission }: { mission: MissionDetail }) {
  const t = useT();
  const now = useTick(60_000);
  const [older, setOlder] = useState<WorkEvent[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ended, setEnded] = useState(false);
  const all = [...mission.activity, ...older.filter((e) => !mission.activity.some((x) => x.id === e.id))];
  const more = async () => {
    const last = all[all.length - 1];
    if (!last) return;
    setBusy(true); setError(null);
    try { const page = await missionActivity(mission.id, last.id, PAGE); setOlder((o) => [...o, ...page]); if (page.length < PAGE) setEnded(true); }
    catch (e) { setError(errText(e)); } finally { setBusy(false); }
  };
  return (
    <WorkSection id="activity" icon="history" title={t("mission.activity")}>
      {all.length ? (
        <ol className="work-activity">
          {all.map((e) => (
            <li key={e.id}>
              <span className={`work-activity-dot is-${e.actor.kind}`} aria-hidden="true" />
              <span className="work-activity-text"><b>{e.actor.kind === "system" ? t("mission.actor.system") : e.actor.name}</b> {activityText(e, t)}</span>
              <time className="work-activity-when" dateTime={new Date(e.at).toISOString()}>{relTime(e.at, now)}</time>
            </li>
          ))}
        </ol>
      ) : <Empty icon="history" title={t("mission.noActivity")} />}
      <ErrorNote onDismiss={() => setError(null)}>{error}</ErrorNote>
      {all.length >= mission.activity.length && mission.activity.length >= 50 && !ended && (
        <button type="button" className="btn btn-small btn-ghost" onClick={() => void more()} disabled={busy}>{busy ? t("common.loading") : t("mission.olderActivity")}</button>
      )}
    </WorkSection>
  );
}
