import { useEffect, useMemo, useState, type ReactNode } from "react";
import { errText } from "../api";
import { intlLocale, tn, useT, type Key } from "../i18n";
import { useStore } from "../store";
import { useAnnouncements } from "../lib/announcements";
import { buildHome, HOME_WORK_SHOWN, homeWork, openMissionCount, type HomeIncident } from "../lib/home";
import { useCreationList, useMissionList } from "../lib/useWorkData";
import { openCreation, openMission, openSource } from "../lib/workRoute";
import { relTime } from "../lib/format";
import { kpiTrend, useKpiHistory } from "../lib/kpiHistory";
import type { TodayLink } from "../types";
import { useCommand } from "./CommandView";
import { NeedRow, openLink } from "./TodayView";
import { NewMissionModal } from "./MissionFromMessage";
import { BotAvatar } from "./Avatar";
import { Icon, type IconName } from "./Icon";
import { ErrorNote, IconButton, useTick } from "./ui";
import type { NativeView } from "../lib/nativeDestinations";
import "./HomeView.css";

/** FIN03 owner overview, using Claude's original home projection. The older day and command screens remain reachable.
 * Reads the day report, the command view, the open missions and the latest créations (useWorkData); on opening, the
 * only write is the indicator history (useKpiHistory → POST /kpi-history). No sample values are used here.
 * Quick actions go where they say: a real mission (the same NewMissionModal as Missions), Connaissances, Design Studio.
 */
export function HomeView() {
  const t = useT();
  const report = useStore(s => s.today);
  const online = useStore(s => s.online);
  const bots = useStore(s => s.bots);
  const name = useStore(s => s.user?.name ?? "");
  const sentinel = useStore(s => s.sentinel);
  const { loadToday, setView, openModal, setMobileNav } = useStore.getState();
  const { view, error: commandError, load: loadCommand } = useCommand();
  const [todayError, setTodayError] = useState<string|null>(null);
  const [creatingMission, setCreatingMission] = useState(false);
  const now = useTick(30_000);
  const loadDay = () => loadToday().then(() => setTodayError(null), (e: unknown) => setTodayError(errText(e)));
  useEffect(() => {
    void loadDay();
    const refresh = () => { if (document.visibilityState === "visible") void loadDay(); };
    const timer = window.setInterval(refresh, 60_000);
    document.addEventListener("visibilitychange", refresh);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", refresh); };
  }, [loadToday]);
  const model = useMemo(() => buildHome(report, view?.cards ?? null), [report, view]);
  const openMissions = useMissionList({ open: true });
  const recent = useCreationList({ limit: HOME_WORK_SHOWN });
  const work = useMemo(() => homeWork(openMissions.data, recent.data), [openMissions.data, recent.data]);
  const knownDay = online && !!report && !todayError;
  const knownTeam = online && !!view && !commandError;
  const total = model.team.length;
  const working = model.team.filter(c => c.state === "working").length;
  const paused = model.team.filter(c => c.state === "paused").length;
  const idle = model.team.filter(c => c.state === "idle").length;
  const other = total - working - paused - idle;
  // « Missions actives » counts the same missions as the Missions screen; the team's board tasks only while that list is unknown.
  const listed = openMissionCount(openMissions.data);
  const missionCount = listed ?? model.team.reduce((n, c) => n + c.missions, 0);
  const capacity = knownTeam && total > 0 ? Math.round(100 * working / total) : null;
  const dateTitle = report ? new Intl.DateTimeFormat(intlLocale(), { weekday: "short", day: "numeric", month: "short", timeZone: report.timezone }).format(new Date(report.start + 3600000)) : "—";
  // The day's numbers go to the indicator history (lib/kpiHistory.ts); « +1 » beside « Missions actives » as in the mockup.
  const history = useKpiHistory("home", { active: listed!==null||knownTeam ? missionCount : null, decisions: knownDay ? model.decisions.length : null, incidents: knownDay&&knownTeam ? model.incidents.length : null, working: knownTeam ? working : null });
  const activeTrend = kpiTrend(history.active) || null;
  const retry = () => { void loadDay(); void loadCommand(); };
  const display = (known: boolean, n: number|string) => known ? String(n) : "—";
  const empty = (known: boolean) => <p className="final-home-empty">{t(known ? "finalHome.noItems" : "finalHome.unknown")}</p>;
  const quick: { icon:IconName; label:string; run:()=>void }[] = [
    {icon:"plus",label:t("finalHome.newMission"),run:()=>setCreatingMission(true)},
    {icon:"users",label:t("finalHome.createAgent"),run:()=>openModal({kind:"createBot"})},
    {icon:"layers",label:t("finalHome.addKnowledge"),run:()=>openSource(null)},
    {icon:"edit",label:t("finalHome.openDesignStudio"),run:()=>setView("design")},
  ];
  return <section className="main final-home" aria-labelledby="final-home-title">
    <div className="final-home-scroll">
      <header className="final-home-header">
        <HomeTabs current="home" />
        <div className="final-home-heading">
          <div><h1 id="final-home-title">{t("finalHome.title")} <span>{t("finalHome.summary")}</span></h1><p>{name && t("finalHome.greeting",{name})} {t("finalHome.lead")}</p></div>
          <div className="final-home-date"><button className="btn btn-small" type="button" onClick={()=>setView("today")} aria-label={t("finalHome.day")}><Icon name="calendar" size={15}/>{dateTitle}<Icon name="chevronDown" size={14}/></button><IconButton icon="refresh" label={t("finalHome.refresh")} onClick={retry}/></div>
        </div>
      </header>
      {(todayError || commandError) && <ErrorNote>{todayError ?? commandError}</ErrorNote>}
      {!online && <p role="status" className="final-home-empty">{t("finalHome.unknown")}</p>}
      <div className="final-home-kpis">
        <Kpi icon="bolt" tone="violet" label={t("finalHome.active")} value={display(listed!==null||knownTeam,missionCount)} pill={activeTrend?{tone:activeTrend>0?"ok":"neutral",icon:activeTrend>0?"arrowUp":"arrowDown",text:(activeTrend>0?"+":"−")+Math.abs(activeTrend)}:undefined} run={()=>setView("tasks")}/>
        <Kpi icon="layers" tone="warn" label={t("finalHome.needed")} value={display(knownDay,model.decisions.length)} pill={knownDay&&model.decisions.length?{tone:"warn",icon:"hand",text:t("finalHome.kpiRequired")}:undefined} run={()=>setView("inbox")}/>
        <Kpi icon="alert" tone="ok" label={t("finalHome.incidents")} value={display(knownDay&&knownTeam,model.incidents.length)} pill={knownDay&&knownTeam&&model.incidents.length?{tone:"danger",icon:"alert",text:t("finalHome.kpiToHandle")}:undefined} run={()=>sentinel?setView("surveillance"):setView("today")}/>
        <Kpi icon="users" tone="violet" label={t("finalHome.operating")} value={display(knownTeam,working+" / "+total)} pill={knownTeam&&total&&!model.team.some(c=>c.state==="error")?{tone:"ok",icon:"check",text:t("finalHome.kpiOperational")}:undefined} run={()=>setView("command")}/>
      </div>
      <div className="final-home-grid">
        <div className="final-home-column">
          <Panel icon="hand" title={t("finalHome.needed")} count={knownDay?model.decisions.length:undefined} className="is-decisions">
            {knownDay && model.decisions.length ? <ul className="today-list">{model.decisions.map((n,i)=><NeedRow key={n.kind+":"+n.at+":"+i} need={n} now={now} hasBot={!n.botId||!!bots[n.botId]}/>)}</ul>:empty(knownDay)}
          </Panel>
          <Panel icon="alert" title={t("finalHome.incidents")} count={knownDay&&knownTeam?model.incidents.length:undefined} className="is-incidents">
            {knownDay && knownTeam && model.incidents.length ? <ul className="today-list">{model.incidents.map((i,n)=><Incident key={n} incident={i} now={now}/>)}</ul>:empty(knownDay&&knownTeam)}
          </Panel>
          {/* The open missions are the Missions screen (« Missions actives » opens it): the reference shows no list here. */}
          {/* « Tout voir » goes where the rows come from: Créations, or the day's report when only its results are shown. */}
          <Panel icon="chart" title={t("finalHome.recent")} more={!work.results?.length && knownDay && model.results.length ? ()=>setView("today") : ()=>openCreation(null)}>
            {work.results?.length ? <ul className="final-home-results">{work.results.map((c)=><li key={c.id}><button className="final-home-linkrow" type="button" onClick={()=>openCreation(c.id)}><Icon name="check" size={15}/><span>{c.title}</span><small>{relTime(c.updatedAt,now)}</small><Icon name="chevronRight" size={14}/></button></li>)}</ul>
            : knownDay && model.results.length ? <ul className="final-home-results">{model.results.map((r,i)=><li key={r.botId+":"+r.at+":"+i}><LinkRow link={r.link} title={r.title} meta={relTime(r.at,now)}/></li>)}</ul>:empty(knownDay)}
          </Panel>
        </div>
        <div className="final-home-column">
          <Panel icon="users" title={t("finalHome.team")} aside={knownTeam?<span className="final-home-pill">{tn("finalHome.agents",total)}</span>:undefined}>
            {knownTeam && total ? <div className="final-home-team">{model.team.slice(0,8).map(c=><button key={c.botId} type="button" disabled={!bots[c.botId]||!c.can.chat} onClick={()=>useStore.getState().selectBot(c.botId)} title={t(("command.state."+c.state) as Key)}><BotAvatar bot={{id:c.botId,shape:c.shape,color:c.color,name:c.name,primary:c.primary,character:c.character}} size={44} missionState={c.state} named/><span>{c.name}</span></button>)}</div>:empty(knownTeam)}
            {knownTeam&&total>8&&<button className="btn btn-small" type="button" onClick={()=>setView("command")}>{t("finalHome.viewAgents")}</button>}
          </Panel>
          <Panel icon="layers" title={t("finalHome.capacity")} aside={capacity===null?undefined:<span className="final-home-pill tone-violet final-home-capacity-value">{capacity} %</span>}>
            {capacity===null?empty(knownTeam):<div title={t("finalHome.capacityHelp")}>
              <div className="final-home-capacity" aria-label={t("finalHome.capacityHelp")}>
                {[working,idle,paused,other].map((n,i)=><span key={i} className={"capacity-"+i} style={{width:100*n/total+"%"}}/>)}
              </div>
              <div className="final-home-legend">{(["working","idle","paused","waiting","error"] as const).map((state,i)=><span key={state}>{t(("command.state."+state) as Key)} ({i===0?working:i===1?idle:i===2?paused:model.team.filter(c=>c.state===state).length})</span>)}</div>
            </div>}
          </Panel>
          <Panel icon="bolt" title={t("finalHome.quick")}><div className="final-home-actions">{quick.map(q=><button key={q.label} className="btn" type="button" onClick={q.run}><Icon name={q.icon} size={18}/><span>{q.label}</span><Icon name="chevronRight" size={14}/></button>)}</div></Panel>
        </div>
      </div>
    </div>
    {creatingMission && <NewMissionModal onClose={()=>setCreatingMission(false)} onCreated={(m)=>{ setCreatingMission(false); openMission(m.id); }} />}
  </section>;
}
function Kpi({icon,tone,label,value,pill,run}:{icon:IconName;tone:string;label:string;value:string;pill?:{tone:string;icon:IconName;text:string};run:()=>void}) {
  return <button type="button" className={"final-home-kpi tone-"+tone} onClick={run}><span className="final-home-kpi-icon"><Icon name={icon} size={24}/></span><span><span className="final-home-kpi-label">{label}</span><span className="final-home-kpi-value"><strong>{value}</strong>{pill&&<span className={"final-home-pill tone-"+pill.tone}><Icon name={pill.icon} size={12}/>{pill.text}</span>}</span></span></button>;
}
function Panel({icon,title,count,aside,more,children,className=""}:{icon:IconName;title:string;count?:number;aside?:ReactNode;more?:()=>void;children:ReactNode;className?:string}) {
  const t=useT();
  return <section className={"final-home-panel "+className}><header><Icon name={icon} size={20}/><h2>{title}</h2>{count!==undefined&&<span className="count-badge">{count}</span>}{aside}{more&&<button className="link" type="button" onClick={more}>{t("finalHome.all")}<Icon name="chevronRight" size={14}/></button>}</header>{children}</section>;
}
function LinkRow({link,title,meta}:{link:TodayLink|null;title:string;meta:string}) {
  return <button className="final-home-linkrow" type="button" onClick={()=>openLink(link)} disabled={!link}><Icon name="check" size={15}/><span>{title}</span><small>{meta}</small>{link&&<Icon name="chevronRight" size={14}/>}</button>;
}
function Incident({incident:i,now}:{incident:HomeIncident;now:number}) {
  const t=useT();const bots=useStore(s=>s.bots);
  if(i.kind==="need")return <NeedRow need={i.need} now={now} hasBot={!i.need.botId||!!bots[i.need.botId]}/>;
  if(i.kind==="limit")return <li><LinkRow link={null} title={t("finalHome.limit")+" · "+i.engine} meta={new Date(i.until).toLocaleTimeString(intlLocale(),{hour:"2-digit",minute:"2-digit"})}/></li>;
  return <li><LinkRow link={bots[i.botId]?{kind:"bot",botId:i.botId}:null} title={i.botName} meta={t("command.state.error")}/></li>;
}

/** The Accueil tab row (Synthèse, Décisions, Pilotage, Journée…). Also shown above the Décisions page, which is one of
 *  these tabs in the Pixel Close mockups (docs/product/mockups-claude-design/08-decisions.png). */
export function HomeTabs({ current, menu = true }: { current: NativeView; menu?: boolean }) {
  const t = useT();
  const sentinel = useStore(s => s.sentinel);
  const author = useAnnouncements(s => !!s.state?.canAuthor);
  const { setView, setMobileNav } = useStore.getState();
  const tabs: { view: NativeView; label: string; icon: IconName }[] = [
    {view:"home",label:t("finalHome.summary"),icon:"star"},
    {view:"inbox",label:t("finalHome.decisions"),icon:"hand"},
    {view:"command",label:t("finalHome.steering"),icon:"chart"},
    {view:"today",label:t("finalHome.day"),icon:"calendar"},
    ...(sentinel ? [{view:"surveillance" as const,label:t("sidebar.surveillance"),icon:"shield" as const}] : []),
    ...(author ? [{view:"announcements" as const,label:t("sidebar.announcements"),icon:"send" as const}] : []),
  ];
  return <nav className="final-home-tabs" aria-label={t("finalHome.title")}>
    {menu && <IconButton icon="menu" className="only-mobile" label={t("common.openMenu")} onClick={()=>setMobileNav(true)}/>}
    {tabs.map(a=><button type="button" key={a.view} className={a.view===current?"is-active":""} aria-current={a.view===current?"page":undefined} onClick={()=>setView(a.view)}><Icon name={a.icon} size={15}/>{a.label}</button>)}
  </nav>;
}
