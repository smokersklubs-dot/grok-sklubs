import { useMemo, useState } from "react";
import { tn, useT, type Key } from "../i18n";
import { useStore } from "../store";
import { openBoard } from "../lib/workboard";
import { activeFilters, deadlineState, filterMissions, groupCounts, MISSION_GROUPS, MISSION_ORIGINS, MISSION_STATE, NO_MISSION_FILTER, progressOf, type MissionFilter, type MissionOriginKind } from "../lib/missionView";
import { useMissionList } from "../lib/useWorkData";
import { openAgenda, openMission, useWorkRoute } from "../lib/workRoute";
import { AgendaView } from "./AgendaView";
import { money, relTime, shortDate } from "../lib/format";
import type { MissionSummary } from "../types";
import { Icon } from "./Icon";
import { MissionPage } from "./MissionPage";
import { NewMissionModal } from "./MissionFromMessage";
import { BotName, FilterSelect, MissionStateChip, SearchField } from "./WorkParts";
import { Empty, ErrorNote, IconButton, Loading, useTick } from "./ui";
import { XDate, XHeader, XPage, useEntered } from "./XField";
import { MissionsAside, MissionStats } from "./MissionsXField";
import { MissionCardMenu } from "./MissionCardMenu";
import "./Work.css";

/**
 * The « Missions » destination (docs/experience/MISSIONS-CREATIONS.md, dossier §4; drawn after the owner's mockup,
 * docs/experience/XFIELD-PAGES.md): every mission of the account and of the bots shared with the person — the board's
 * cards are missions too — in the order of what needs the person first. The four counts with the last week's curve, then
 * the filters (state group, agent — responsible or helper —, origin, words) and the cards; beside them the overview, the
 * load per agent and the next deadlines. A card opens the mission's page (`?view=missions&mission=<id>`, or the
 * resolver's `/missions/<id>`). The board (kanban) and the agenda (AgendaView.tsx) stay one click away.
 */
export function MissionsView() {
  const open = useWorkRoute((s) => s.mission);
  const agenda = useWorkRoute((s) => s.agenda);
  return open ? <MissionPage key={open} id={open} /> : agenda ? <AgendaView /> : <MissionList />;
}

function MissionList() {
  const t = useT();
  const bots = useStore((s) => s.bots);
  const online = useStore((s) => s.online);
  const list = useMissionList();
  const [filter, setFilter] = useState<MissionFilter>(NO_MISSION_FILTER);
  const [creating, setCreating] = useState(false);
  const now = useTick(30_000);
  const all = list.data ?? [];
  const shown = useMemo(() => filterMissions(all, filter), [all, filter]);
  const counts = useMemo(() => groupCounts(all), [all]);
  const agents = Object.values(bots).filter((b) => b.kind === "agent").sort((a, b) => a.name.localeCompare(b.name));
  const set = (p: Partial<MissionFilter>) => setFilter((f) => ({ ...f, ...p }));
  const status = list.data ? [tn("missions.lead.open", counts.open), counts.decision ? tn("missions.lead.decisions", counts.decision) : ""].filter(Boolean).join(" · ") : "";

  return (
    <XPage className="work-view missions-view" labelledBy="missions-title">
      <XHeader titleId="missions-title" title={t("dest.missions")} badge={t("dest.tab.home")} lead={t("xf.missions.lead")} aside={<XDate />}
        actions={<button type="button" className="btn xf-btn-soft" onClick={() => openAgenda()}><Icon name="calendar" size={16} />{t("agenda.title")}</button>} />
      <div className="dest-body">
        <p className="sr-only" role="status">{status}</p>
        {list.data && all.length > 0 && <MissionStats all={all} now={now} onGroup={(g) => set({ group: g })} />}
        <div className={list.data && all.length > 0 ? "xf-grid-main-aside" : ""}>
          <div className="xf-col">
            <div className="xf-mission-tools">
              <div className="xf-filter-pills" role="group" aria-label={t("missions.filter.state")}>
                {MISSION_GROUPS.map((g) => (
                  <button key={g} type="button" className={filter.group === g ? "is-active" : ""} aria-pressed={filter.group === g} onClick={() => set({ group: g })}>
                    {t(`missions.group.${g}` as Key)}{list.data && <span className="work-group-n">{counts[g]}</span>}
                  </button>
                ))}
              </div>
              <span className="xf-tools-end">
                <button type="button" className="btn xf-btn-soft" onClick={() => openBoard("board")}><Icon name="tasks" size={16} />{t("missions.board")}</button>
                {agents.length > 0 && <button type="button" className="btn btn-primary xf-btn-primary" onClick={() => setCreating(true)}><Icon name="plus" size={16} />{t("missions.new")}</button>}
              </span>
            </div>
            <div className="work-filters xf-mission-filters">
              <SearchField value={filter.q} onChange={(q) => set({ q })} label={t("missions.search")} />
              <FilterSelect label={t("missions.filter.agent")} value={filter.botId ?? ""} options={agents.map((b) => ({ value: b.id, label: b.name }))} onChange={(v) => set({ botId: v || null })} />
              <FilterSelect label={t("missions.filter.origin")} value={filter.origin ?? ""} options={MISSION_ORIGINS.map((o) => ({ value: o, label: t(`mission.origin.${o}` as Key) }))} onChange={(v) => set({ origin: (v || null) as MissionOriginKind | null })} />
              {activeFilters(filter) > 0 && <button type="button" className="btn btn-small btn-ghost" onClick={() => setFilter({ ...NO_MISSION_FILTER, group: "all" })}>{t("work.filter.clear")}</button>}
              <IconButton icon="refresh" label={t("missions.refresh")} onClick={list.reload} className="xf-icon-soft" />
            </div>

            {!online && <p className="home-offline" role="status"><Icon name="alert" size={16} /><span>{list.loadedAt ? t("home.offlineSince", { time: relTime(list.loadedAt, now) }) : t("home.offline")}</span></p>}
            {list.error && <div className="home-error"><ErrorNote>{list.error}</ErrorNote><button type="button" className="btn btn-small" onClick={list.reload}>{t("cap.action.retry")}</button></div>}
            {list.loading && !list.data && <Loading label={t("missions.loading")} />}

            {list.data && agents.length === 0 && all.length === 0 && (
              <div className="work-empty">
                <Empty icon="users" title={t("missions.setupTitle")}>{t("missions.setupText")}</Empty>
                <button type="button" className="btn btn-small btn-accent" onClick={() => useStore.getState().openModal({ kind: "createBot" })}><Icon name="plus" size={15} />{t("missions.setupAction")}</button>
              </div>
            )}
            {list.data && agents.length > 0 && all.length === 0 && (
              <div className="work-empty">
                <Empty icon="target" title={t("missions.emptyTitle")}>{t("missions.emptyText")}</Empty>
                <button type="button" className="btn btn-small" onClick={() => setCreating(true)}><Icon name="plus" size={15} />{t("missions.new")}</button>
              </div>
            )}
            {list.data && all.length > 0 && shown.length === 0 && (
              <div className="work-empty">
                <Empty icon="search" title={t("missions.noMatch")}>{t("work.noMatchText")}</Empty>
                <button type="button" className="btn btn-small btn-ghost" onClick={() => setFilter({ ...NO_MISSION_FILTER, group: "all" })}>{t("work.filter.clear")}</button>
              </div>
            )}
            {shown.length > 0 && (
              <ul className="work-list xf-mission-list" aria-label={t("dest.missions")}>
                {shown.map((m, i) => <li key={m.id}><MissionCard m={m} now={now} index={i} /></li>)}
              </ul>
            )}
          </div>
          {list.data && all.length > 0 && <MissionsAside all={all} now={now} />}
        </div>
      </div>
      {creating && <NewMissionModal onClose={() => setCreating(false)} onCreated={(m) => { setCreating(false); openMission(m.id); }} />}
    </XPage>
  );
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
    <button type="button" className={`work-card mission-card xf-mcard is-${m.state}${compact ? " is-compact" : ""}`} onClick={() => openMission(m.id)} data-mission={m.id} style={{ "--i": index } as React.CSSProperties}>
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
