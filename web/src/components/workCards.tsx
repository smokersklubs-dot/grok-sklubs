/**
 * The mission and creation cards shown on the entry screens (Home, a conversation, an agent's page) as well as in
 * their own lists: apart from MissionsView/CreationsView so showing a card does not pull both whole views (and the
 * creation page) into the first load.
 */
import { useState, type CSSProperties } from "react";
import { tn, useT } from "../i18n";
import { useStore } from "../store";
import { CREATION_KIND_ICON, deadlineState, fileSource, MISSION_STATE, progressOf } from "../lib/missionView";
import { openCreation, openMission } from "../lib/workRoute";
import { mayLeaveAllArtifacts } from "../lib/reactArtifact";
import { money, relTime, shortDate } from "../lib/format";
import type { CreationKind, CreationSummary, MissionSummary } from "../types";
import { Icon, type IconName } from "./Icon";
import { BotName, CreationStatusChip, KindLabel, MissionStateChip } from "./WorkParts";
import { useEntered } from "./XField";
import { MissionCardMenu } from "./MissionCardMenu";

/** Open a creation's workshop page in its bot's conversation (the card's click, when it has one). */
export function openWorkshop(item: { token: string; botId: string; title: string }, account: string | undefined): void {
  const s = useStore.getState();
  if (!account || s.user?.id !== account || !s.bots[item.botId]) return;
  if (s.selectedId !== item.botId && !mayLeaveAllArtifacts(() => openWorkshop(item, account))) return;
  s.selectBot(item.botId);
  if (useStore.getState().selectedId === item.botId) s.showArtifact({ token: item.token, botId: item.botId, title: item.title });
}

/**
 * A mission in the list: its state's icon in a pastel tile, the title, the state in a word and an icon, the companion
 * responsible and what waits (helpers, decisions, deadline, budget, results), the progress bar that fills in, the note
 * and when it moved.
 */
export function MissionCard({ m, now, compact = false, index = 0 }: { m: MissionSummary; now: number; compact?: boolean; index?: number }) {
  const t = useT();
  const on = useEntered();
  const progress = progressOf(m);
  const late = deadlineState(m, now) === "late";
  const st = MISSION_STATE[m.state];
  const card = (
    <button type="button" className={`work-card mission-card xf-mcard is-${m.state}${compact ? " is-compact" : ""}`} onClick={() => openMission(m.id)} data-mission={m.id} style={{ "--i": index } as CSSProperties}>
      {!compact && <span className={`xf-mcard-icon is-${st.tone}`} aria-hidden="true"><Icon name={st.icon} size={20} /></span>}
      <span className="xf-mcard-body">
        <span className="work-card-top">
          <span className="work-card-title">{m.title}</span>
          <MissionStateChip state={m.state} />
        </span>
        <span className="work-card-meta">
          <BotName botId={m.botId} size={22} />
          {m.helperIds.length > 0 && <span className="work-meta-item"><Icon name="users" size={14} />{tn("missions.helpers", m.helperIds.length)}</span>}
          {m.pendingDecisions > 0 && <span className="work-meta-item is-warn"><Icon name="hand" size={14} />{tn("missions.pending", m.pendingDecisions)}</span>}
          {m.constraints.deadline != null && <span className={`work-meta-item${late ? " is-danger" : ""}`}><Icon name="calendar" size={14} />{t(late ? "missions.late" : "missions.due", { date: shortDate(m.constraints.deadline) })}</span>}
          {m.constraints.budgetUsd != null && <span className="work-meta-item"><Icon name="chart" size={14} />{t("missions.budget", { amount: money(m.constraints.budgetUsd) })}</span>}
          {m.creationCount > 0 && <span className="work-meta-item"><Icon name="layers" size={14} />{tn("missions.results", m.creationCount)}</span>}
        </span>
        {progress !== null && (
          <span className="work-progress xf-mcard-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress} aria-label={t("missions.progress")}>
            <span className="work-progress-track"><span className="work-progress-fill" style={{ inlineSize: on ? `${progress}%` : "0%" }} /></span>
            <span className="work-progress-n">{progress} %</span>
          </span>
        )}
        {(m.progressNote || !compact) && (
          <span className="work-card-when">{[m.progressNote, compact ? "" : t("missions.updated", { time: relTime(m.updatedAt, now) })].filter(Boolean).join(" · ")}</span>
        )}
      </span>
    </button>
  );
  // The « … » menu sits beside the card's button (never inside it), in its top corner.
  return compact ? card : <div className="xf-mcard-wrap">{card}<MissionCardMenu m={m} /></div>;
}

/** A thumbnail of the current version when it has a picture (or a render of one); the kind's icon otherwise. */
export const CREATION_ART: Partial<Record<CreationKind, string>> = {
  code: "web", app: "apps", artifact: "layers", page: "web", image: "image", video: "video",
};

function CreationThumb({ c }: { c: CreationSummary }) {
  const [failed, setFailed] = useState(false);
  const [artFailed, setArtFailed] = useState(false);
  const art = c.cover?.media === "video" ? "video" : c.cover?.media === "page" ? "web" : CREATION_ART[c.kind];
  const src = c.cover && c.cover.media === "image" ? fileSource(c.botId, c.id, c.cover) : null;
  const icon: IconName = c.cover?.media === "video" ? "film" : c.cover?.media === "page" ? "globe" : (CREATION_KIND_ICON[c.kind] as IconName);
  return (
    <span className={`creation-thumb is-${c.kind}`} aria-hidden="true">
      {src && !failed ? <img src={src} alt="" loading="lazy" decoding="async" onError={() => setFailed(true)} /> : art && !artFailed ? <img className="xfield-thumb-art" src={`/xfield/icons/${art}-192.webp`} alt="" loading="lazy" decoding="async" onError={() => setArtFailed(true)} /> : <Icon name={icon} size={26} />}
    </span>
  );
}

export function CreationCard({ c, now, missionTitle }: { c: CreationSummary; now: number; missionTitle?: string }) {
  const t = useT();
  const account = useStore((s) => s.user?.id);
  const open = () => c.workshopToken ? openWorkshop({ token: c.workshopToken, botId: c.botId, title: c.title }, account) : openCreation(c.id);
  return (
    <button type="button" className="work-card creation-card" onClick={open} data-creation={c.id}>
      <CreationThumb c={c} />
      <span className="creation-card-body">
        <span className="work-card-title">{c.title}</span>
        <span className="work-card-meta">
          <KindLabel kind={c.kind} />
          <CreationStatusChip status={c.status} />
        </span>
        <span className="work-card-meta">
          <BotName botId={c.botId} size={18} />
          <span className="work-meta-item">{c.versionCount ? t("creations.version", { n: c.versionCount }) : t("creations.noVersion")}</span>
        </span>
        {missionTitle && <span className="work-meta-item creation-card-mission"><Icon name="target" size={13} /><span className="truncate">{missionTitle}</span></span>}
        <span className="work-card-when">{t("missions.updated", { time: relTime(c.updatedAt, now) })}</span>
      </span>
    </button>
  );
}
