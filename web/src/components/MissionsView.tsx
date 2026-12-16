import { useMemo, useState } from "react";
import { tn, useT, type Key } from "../i18n";
import { useStore } from "../store";
import { openBoard } from "../lib/workboard";
import { activeFilters, deadlineState, filterMissions, groupCounts, MISSION_STATE, MISSION_GROUPS, MISSION_ORIGINS, NO_MISSION_FILTER, progressOf, type MissionFilter, type MissionOriginKind } from "../lib/missionView";
import { useMissionList } from "../lib/useWorkData";
import { openAgenda, openMission, useWorkRoute } from "../lib/workRoute";
import { AgendaView } from "./AgendaView";
import { money, relTime, shortDate } from "../lib/format";
import type { MissionSummary } from "../types";
import { OwnerKpis, OwnerPanel, OwnerEmpty } from "./OwnerOverview";
import { BotAvatar } from "./Avatar";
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
  const lead=t("ownerUI.missionLead");
  const groups=["open","decision","done","ended"] as const;
  const known=!!list.data&&!list.error&&online;

  return (
    <section className="main dest-page work-view missions-view" aria-labelledby="missions-title">
      <DestinationHeader titleId="missions-title" title={t("dest.missions")} badge={t("ownerUI.summary")} lead={lead} actions={<IconButton icon="refresh" label={t("missions.refresh")} onClick={list.reload} />} />
      <div className="dest-body owner-missions-grid">
        <OwnerKpis page="missions" items={groups.map((g,i)=>({icon:(["bolt","layers","check","pause"] as const)[i],tone:(["violet","warn","ok","violet"] as const)[i],label:t(("missions.group."+g) as Key),value:known?counts[g]:null,onClick:()=>set({group:g})}))}/>
        <div className="owner-mission-list"><div className="work-toolbar">
          <div className="owner-mission-tabs">
            <div className="segmented work-groups" role="group" aria-label={t("missions.filter.state")}>
              {MISSION_GROUPS.map((g) => (
                <button key={g} type="button" className={filter.group === g ? "is-active" : ""} aria-pressed={filter.group === g} onClick={() => set({ group: g })}>
                  {t(`missions.group.${g}` as Key)}{list.data && <span className="work-group-n">{counts[g]}</span>}
                </button>
              ))}
            </div>
            <span className="owner-mission-actions">
              <button type="button" className="btn btn-small" onClick={() => openBoard("board")}><Icon name="tasks" size={15} />{t("missions.board")}</button>
              {agents.length > 0 && <button type="button" className="btn btn-small btn-accent" onClick={() => setCreating(true)}><Icon name="plus" size={15} />{t("missions.new")}</button>}
            </span>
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
        </div><MissionOverview all={all} known={known}/>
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
      {!compact&&<span className="owner-mission-icon"><Icon name={MISSION_STATE[m.state].icon} size={22}/></span>}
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
          {m.progressNote && compact && <span className="work-card-note">{m.progressNote}</span>}
        </span>
      )}
      {!compact && <span className="work-card-when">{m.progressNote && <><span className="work-card-note">{m.progressNote}</span>{" · "}</>}{t("missions.updated", { time: relTime(m.updatedAt, now) })}</span>}
    </button>
  );
}

function MissionOverview({all,known}:{all:MissionSummary[];known:boolean}){
 const t=useT();const bots=useStore(s=>s.bots);
 const counts=groupCounts(all);const values=[Math.max(0,counts.open-counts.decision),counts.decision,counts.done,counts.ended];const total=values.reduce((a,b)=>a+b,0);
 const colors=["var(--bot-violet)","var(--bot-jaune)","var(--bot-menthe)","var(--surface-3)"];
 let cursor=0;const segments=values.map((n,i)=>{const from=cursor;cursor+=total?100*n/total:0;return colors[i]+" "+from+"% "+cursor+"%";});
 const grouped=new Map<string,number>();for(const m of all)if(m.botId&&["draft","waiting","running","decision","paused","blocked"].includes(m.status))grouped.set(m.botId,(grouped.get(m.botId)??0)+1);
 const load=[...grouped].sort((a,b)=>b[1]-a[1]);const max=Math.max(1,...load.map(x=>x[1]));const deadlines=all.filter(m=>m.constraints.deadline!=null&&["draft","waiting","running","decision","paused","blocked"].includes(m.status)).sort((a,b)=>a.constraints.deadline!-b.constraints.deadline!).slice(0,3);
 return <aside className="owner-mission-side">
 <OwnerPanel title={t("ownerUI.overview")} icon="layers">{known?<div className="owner-donut-wrap"><div className="owner-donut" style={{background:total?"conic-gradient("+segments.join(",")+")":"var(--surface-3)"}}><div><strong>{all.length}</strong><small>{t("dest.missions")}</small></div></div><div className="owner-donut-legend">{(["open","decision","done","ended"] as const).map((g,i)=><div key={g}><span className="owner-dot" style={{background:colors[i]}}/>{t(("missions.group."+g) as Key)}<strong>{values[i]}</strong><small>{total?Math.round(values[i]*100/total)+"%":"—"}</small></div>)}</div></div>:<OwnerEmpty unknown/>}</OwnerPanel>
 <OwnerPanel title={t("ownerUI.agentLoad")} icon="info">{known?load.length?<ul className="owner-load">{load.map(([id,n])=><li key={id}>{bots[id]?<BotAvatar bot={bots[id]} size={23}/>:<Icon name="user" size={18}/>}<span>{bots[id]?.name??t("common.removedBot")}</span><i><b style={{width:100*n/max+"%"}}/></i><strong>{n}</strong></li>)}</ul>:<OwnerEmpty/>:<OwnerEmpty unknown/>}</OwnerPanel>
 <OwnerPanel title={t("ownerUI.deadlines")} icon="calendar" action={<button type="button" className="link owner-more" onClick={()=>openAgenda()}>{t("ownerUI.more")}<Icon name="arrowLeft" size={14} className="agenda-flip"/></button>}>{known?deadlines.length?<ul className="owner-deadlines">{deadlines.map(m=><li key={m.id}><button type="button" className="owner-note-row" onClick={()=>openMission(m.id)}><strong className="owner-deadline-date">{shortDate(m.constraints.deadline!)}</strong><span><strong>{m.title}</strong><small>{m.botId?bots[m.botId]?.name:""}{progressOf(m)!==null?" · "+progressOf(m)+"%":""}</small></span></button></li>)}</ul>:<OwnerEmpty/>:<OwnerEmpty unknown/>}</OwnerPanel></aside>;
}
