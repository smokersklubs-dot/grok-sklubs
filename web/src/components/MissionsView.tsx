import { useMemo, useState } from "react";
import { tn, useT, type Key } from "../i18n";
import { useStore } from "../store";
import { openBoard } from "../lib/workboard";
import { activeFilters, deadlineState, filterMissions, groupCounts, MISSION_GROUPS, MISSION_ORIGINS, NO_MISSION_FILTER, progressOf, type MissionFilter, type MissionOriginKind } from "../lib/missionView";
import { useMissionList } from "../lib/useWorkData";
import { openMission, useWorkRoute } from "../lib/workRoute";
import { money, relTime, shortDate } from "../lib/format";
import type { MissionSummary } from "../types";
import { DestinationHeader } from "./DestinationNav";
import { Icon } from "./Icon";
import { MissionPage } from "./MissionPage";
import { NewMissionModal } from "./MissionFromMessage";
import { BotName, FilterSelect, MissionStateChip, ProgressBar, SearchField } from "./WorkParts";
import { Empty, ErrorNote, IconButton, Loading, useTick } from "./ui";
import "./Work.css";

/**
 * The « Missions » destination (docs/experience/MISSIONS-CREATIONS.md, dossier §4): every mission of the account and of
 * the bots shared with the person — the board's cards are missions too — in the order of what needs the person first.
 * Filters: state group, agent (responsible or helper), origin, words. A card opens the mission's page
 * (`?view=missions&mission=<id>`, or the resolver's `/missions/<id>`). The board (kanban) stays one click away.
 */
export function MissionsView() {
  const open = useWorkRoute((s) => s.mission);
  return open ? <MissionPage key={open} id={open} /> : <MissionList />;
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
  const lead = list.data ? [tn("missions.lead.open", counts.open), counts.decision ? tn("missions.lead.decisions", counts.decision) : ""].filter(Boolean).join(" · ") : t("missions.lead");

  return (
    <section className="main dest-page work-view missions-view" aria-labelledby="missions-title">
      <DestinationHeader titleId="missions-title" title={t("dest.missions")} lead={lead} actions={<>
        <button type="button" className="btn btn-small btn-ghost" onClick={() => openBoard("board")}><Icon name="tasks" size={15} />{t("missions.board")}</button>
        {agents.length > 0 && <button type="button" className="btn btn-small btn-accent" onClick={() => setCreating(true)}><Icon name="plus" size={15} />{t("missions.new")}</button>}
        <IconButton icon="refresh" label={t("missions.refresh")} onClick={list.reload} />
      </>} />
      <div className="dest-body">
        <div className="work-toolbar">
          <div className="segmented work-groups" role="group" aria-label={t("missions.filter.state")}>
            {MISSION_GROUPS.map((g) => (
              <button key={g} type="button" className={filter.group === g ? "is-active" : ""} aria-pressed={filter.group === g} onClick={() => set({ group: g })}>
                {t(`missions.group.${g}` as Key)}{list.data && <span className="work-group-n">{counts[g]}</span>}
              </button>
            ))}
          </div>
          <div className="work-filters">
            <SearchField value={filter.q} onChange={(q) => set({ q })} label={t("missions.search")} />
            <FilterSelect label={t("missions.filter.agent")} value={filter.botId ?? ""} options={agents.map((b) => ({ value: b.id, label: b.name }))} onChange={(v) => set({ botId: v || null })} />
            <FilterSelect label={t("missions.filter.origin")} value={filter.origin ?? ""} options={MISSION_ORIGINS.map((o) => ({ value: o, label: t(`mission.origin.${o}` as Key) }))} onChange={(v) => set({ origin: (v || null) as MissionOriginKind | null })} />
            {activeFilters(filter) > 0 && <button type="button" className="btn btn-small btn-ghost" onClick={() => setFilter({ ...NO_MISSION_FILTER, group: "all" })}>{t("work.filter.clear")}</button>}
          </div>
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
          <ul className="work-list" aria-label={t("dest.missions")}>
            {shown.map((m) => <li key={m.id}><MissionCard m={m} now={now} /></li>)}
          </ul>
        )}
      </div>
      {creating && <NewMissionModal onClose={() => setCreating(false)} onCreated={(m) => { setCreating(false); openMission(m.id); }} />}
    </section>
  );
}

/** A mission in the list: title, the companion responsible, its state in a word and an icon, progress, what waits. */
export function MissionCard({ m, now, compact = false }: { m: MissionSummary; now: number; compact?: boolean }) {
  const t = useT();
  const progress = progressOf(m);
  const late = deadlineState(m, now) === "late";
  return (
    <button type="button" className={`work-card mission-card is-${m.state}${compact ? " is-compact" : ""}`} onClick={() => openMission(m.id)} data-mission={m.id}>
      <span className="work-card-top">
        <span className="work-card-title">{m.title}</span>
        <MissionStateChip state={m.state} />
      </span>
      <span className="work-card-meta">
        <BotName botId={m.botId} />
        {m.helperIds.length > 0 && <span className="work-meta-item">{tn("missions.helpers", m.helperIds.length)}</span>}
        {m.pendingDecisions > 0 && <span className="work-meta-item is-warn"><Icon name="hand" size={13} />{tn("missions.pending", m.pendingDecisions)}</span>}
        {m.constraints.deadline != null && <span className={`work-meta-item${late ? " is-danger" : ""}`}><Icon name="calendar" size={13} />{t(late ? "missions.late" : "missions.due", { date: shortDate(m.constraints.deadline) })}</span>}
        {m.constraints.budgetUsd != null && <span className="work-meta-item"><Icon name="chart" size={13} />{t("missions.budget", { amount: money(m.constraints.budgetUsd) })}</span>}
        {m.creationCount > 0 && <span className="work-meta-item"><Icon name="layers" size={13} />{tn("missions.results", m.creationCount)}</span>}
      </span>
      {(progress !== null || m.progressNote) && (
        <span className="work-card-progress">
          <ProgressBar value={progress} label={t("missions.progress")} />
          {m.progressNote && <span className="work-card-note">{m.progressNote}</span>}
        </span>
      )}
      {!compact && <span className="work-card-when">{t("missions.updated", { time: relTime(m.updatedAt, now) })}</span>}
    </button>
  );
}
