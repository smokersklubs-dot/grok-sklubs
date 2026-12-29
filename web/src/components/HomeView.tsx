import { useEffect, useMemo, useState, type ReactNode } from "react";
import { errText } from "../api";
import { tn, useT } from "../i18n";
import { useStore } from "../store";
import { buildHome, HOME_WORK_SHOWN, homeWork } from "../lib/home";
import { useCreationList, useMissionList } from "../lib/useWorkData";
import { MissionCard } from "./workCards";
import { useCapabilities } from "../lib/capabilities";
import { money, relTime } from "../lib/format";
import { openCreation, openMission, openSource } from "../lib/workRoute";
import { NewMissionModal } from "./MissionFromMessage";
import { kpiTrend, useKpiHistory } from "../lib/kpiHistory";
import { useAnnouncements } from "../lib/announcements";
import type { NativeView } from "../lib/nativeDestinations";
import type { TodayLink } from "../types";
import { useCommand } from "./commandShared";
import { openLink } from "./todayShared";
import { CapabilityRow, StatusChip } from "./Capability";
import { Icon, type IconName } from "./Icon";
import { Empty, ErrorNote, IconButton, Loading, useTick } from "./ui";
import { openDestination } from "./DestinationNav";
import { XCard, XDate, XHeader, XPage, XPill } from "./XField";
import "./HomeView.css"; // the Accueil tab row (HomeTabs), also above Décisions
import { ActivityList, capacityPct, CapacityBlock, DecisionRow, HomeStats, IncidentLine, QuickActions, TeamRow, type QuickAction } from "./HomeXField";

/**
 * Accueil, « Synthèse » (docs/experience/MISE-EN-OEUVRE.md, drawn after the owner's mockup: docs/experience/XFIELD-PAGES.md):
 * the four counts first (missions, decisions, incidents, agents in operation), then what waits for the person — the
 * decisions, each opening its exact message, and the incidents — and what the agents finished lately; beside them the
 * team's live mascots, its capacity and the quick actions; then the missions in progress and the recent créations.
 * Costs and computers are a detail at the bottom. Data: GET /api/today and GET /api/command (lib/home.ts), the open
 * missions and the latest créations; on opening, the only write is the indicator history
 * (useKpiHistory → POST /kpi-history). Nothing is shown that the server did not say.
 */
const MISSION_ICON: Record<string, IconName> = { goal: "target", bgTask: "bolt", task: "tasks", job: "terminal" };
const TEAM_SHOWN = 8;
const DECISIONS_SHOWN = 4;

export function HomeView() {
  const t = useT();
  const owner = useStore((s) => s.user?.id);
  const report = useStore((s) => s.today);
  const online = useStore((s) => s.online);
  const sentinel = useStore((s) => s.sentinel);
  const { loadToday, setView } = useStore.getState();
  const { view, error: commandError, load: loadCommand } = useCommand();
  const [dayMeta, setDayMeta] = useState<{ owner: string; error: string | null; loadedAt: number | null } | null>(null);
  const todayError = dayMeta?.owner === owner ? dayMeta?.error ?? null : null;
  const loadedAt = dayMeta?.owner === owner ? dayMeta?.loadedAt ?? null : null;
  const caps = useCapabilities();
  const now = useTick(30_000);
  const [creatingMission, setCreatingMission] = useState(false);

  const loadDay = () => owner ? loadToday(undefined, owner).then(() => { if (useStore.getState().user?.id === owner) setDayMeta({ owner, error: null, loadedAt: Date.now() }); }, (e: unknown) => { if (useStore.getState().user?.id === owner && (e as Error).name !== "AbortError") setDayMeta({ owner, error: errText(e), loadedAt: null }); }) : Promise.resolve();
  useEffect(() => {
    void loadDay();
    const again = () => { if (document.visibilityState === "visible") void loadDay(); };
    const timer = window.setInterval(again, 60_000);
    document.addEventListener("visibilitychange", again);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", again); };
  }, [owner]); // eslint-disable-line react-hooks/exhaustive-deps

  const model = useMemo(() => buildHome(report, view?.cards ?? null), [report, view]);
  const openMissions = useMissionList({ open: true });
  const recent = useCreationList({ limit: HOME_WORK_SHOWN });
  const work = useMemo(() => homeWork(openMissions.data, recent.data), [openMissions.data, recent.data]);
  // The models are the one thing without which nothing works: « à configurer » is an incident of the page.
  const models = caps.byId("models");
  const setup = models && models.state !== "available" && caps.ready ? [models] : [];
  const loading = !report && !view && !todayError && !commandError;
  const waiting = model.decisions.length;
  const troubles = model.incidents.length + setup.length;
  const calm = !loading && !waiting && !troubles && !todayError;
  const retry = () => { void loadDay(); void loadCommand(); openMissions.reload(); recent.reload(); };
  const computersOn = (view?.cards ?? []).filter((c) => c.computer?.power === "on").length;

  const userName = useStore((s) => s.user?.name ?? "");
  const hello = t("xf.hello", { name: "\u0000" }).split("\u0000");
  const lead = loading ? t("home.lead.loading") : userName ? <>{hello[0]}<strong>{userName}</strong>{hello[1]}</> : t("xf.helloAnon");
  const status = calm ? t("home.lead.calm") : [waiting ? tn("home.lead.decisions", waiting) : "", troubles ? tn("home.lead.incidents", troubles) : ""].filter(Boolean).join(" · ");
  // What is known: the day (GET /api/today), the team (GET /api/command), the missions list. Unknown counts show « — ».
  const knownDay = online && !!report && !todayError;
  const knownTeam = online && !!view && !commandError;
  const openCount = work.missions ? work.missions.length : knownTeam ? model.missions.length : null;
  // The day's numbers go to the indicator history (lib/kpiHistory.ts): the « +n » and the sparkline beside « Missions actives ».
  const history = useKpiHistory("home", { active: openCount, decisions: knownDay ? waiting : null, incidents: knownDay && knownTeam ? troubles : null, working: knownTeam ? model.team.filter((c) => c.state === "working").length : null });
  const trend = kpiTrend(history.active) || null;
  const spark = (history.active ?? []).filter((v): v is number => v !== null);

  // Quick actions go where they say: a real mission (the same NewMissionModal as Missions), Connaissances, Design Studio.
  const quick: QuickAction[] = [
    {icon:"plus",label:t("finalHome.newMission"),run:()=>setCreatingMission(true)},
    {icon:"users",label:t("finalHome.createAgent"),run:()=>useStore.getState().openModal({kind:"createBot"})},
    {icon:"layers",label:t("finalHome.addKnowledge"),run:()=>openSource(null)},
    {icon:"edit",label:t("finalHome.openDesignStudio"),run:()=>setView("design")},
  ];

  return (
    <XPage className="home-view" labelledBy="home-title">
      <div className="xf-home-tabs"><HomeTabs current="home" menu={false} /></div>
      <XHeader titleId="home-title" title={t("home.title")} badge={t("dest.tab.home")} lead={lead}
        aside={<XDate />} actions={<IconButton icon="refresh" label={t("home.refresh")} onClick={retry} />} />
      <div className="dest-body">
        <p className="sr-only" role="status">{loading ? "" : status}</p>
        {!online && (
          <p className="home-offline" role="status"><Icon name="alert" size={16} /><span>{loadedAt ? t("home.offlineSince", { time: relTime(loadedAt, now) }) : t("home.offline")}</span></p>
        )}
        {(todayError || commandError) && (
          <div className="home-error">
            <ErrorNote>{todayError ?? commandError}</ErrorNote>
            <button type="button" className="btn btn-small" onClick={retry}>{t("cap.action.retry")}</button>
          </div>
        )}
        {loading && <Loading label={t("home.loading")} />}

        {!loading && <HomeStats missions={openCount} trend={trend} spark={spark.length > 1 ? spark : undefined} decisions={knownDay ? waiting : null} incidents={knownDay && knownTeam ? troubles : null} team={knownTeam ? view?.cards ?? null : null}
          onMissions={() => openDestination("missions")} onDecisions={() => setView("inbox")} onIncidents={() => setView(sentinel ? "surveillance" : "today")} onTeam={() => setView("command")} />}

        {!loading && (
          <div className="xf-grid-2 home-grid">
            <div className="xf-col">
              {/* 1. Decisions: each opens its exact message (seq, thread) — never only the bot. */}
              <XCard id="decisions" icon="hand" title={t("home.decisions")} count={waiting} index={4} className={waiting ? "is-glow-violet" : "is-quiet"}
                more={waiting > model.decisions.slice(0, DECISIONS_SHOWN).length ? { label: t("home.allDecisions"), run: () => setView("inbox") } : undefined}>
                {waiting ? (
                  <ul className="xf-rows">{model.decisions.slice(0, DECISIONS_SHOWN).map((n, i) => <DecisionRow key={`${n.kind}:${n.botId}:${n.at}:${i}`} need={n} now={now} />)}</ul>
                ) : <p className="home-calm"><StatusChip tone="ok" icon="check">{t("home.noDecision")}</StatusChip></p>}
              </XCard>
              {/* 2. Incidents: what broke or stops the work, and what must be set up first. */}
              {troubles > 0 && (
                <XCard id="incidents" icon="alert" tone="rose" title={t("home.incidents")} count={troubles} index={5} className="is-glow-rose is-danger">
                  {setup.length > 0 && <ul className="cap-list">{setup.map((c) => <CapabilityRow key={c.id} cap={c} reload={caps.reload} />)}</ul>}
                  <ul className="xf-rows">{model.incidents.map((i, n) => <IncidentLine key={n} incident={i} now={now} />)}</ul>
                </XCard>
              )}
              {/* 3. « Activité récente »: the créations changed last, else the day's results; « Tout voir » goes where the rows come from. */}
              {(!!work.results?.length || (knownDay && model.results.length > 0)) && (
                <RecentCard title={t("finalHome.recent")} more={!work.results?.length && knownDay && model.results.length ? ()=>setView("today") : ()=>openCreation(null)}>
                  <ActivityList now={now} items={work.results?.length
                    ? work.results.map((c) => ({ key: c.id, title: c.title, at: c.updatedAt, run: () => openCreation(c.id) }))
                    : model.results.map((r, i) => ({ key: `${r.botId}:${r.at}:${i}`, title: r.title, who: r.botName, at: r.at, run: r.link ? () => openLink(r.link) : null }))} />
                </RecentCard>
              )}
            </div>
            <div className="xf-col">
              {/* 4. The team at a glance: the live mascots. */}
              <XCard id="team" icon="users" title={t("xf.home.team")} index={7}
                extra={model.team.length ? <XPill tone="neutral">{tn("xf.agents", model.team.length)}</XPill> : undefined}>
                {model.team.length ? <TeamRow team={model.team.slice(0, TEAM_SHOWN)} now={now} /> : <Empty icon="users" title={t("home.noTeam")}>{t("home.noTeamHint")}</Empty>}
              </XCard>
              {model.team.length > 0 && (
                <XCard id="capacity" icon="layers" title={t("xf.home.capacity")} index={8} extra={<XPill tone="mint">{capacityPct(model.team)} %</XPill>}>
                  <CapacityBlock team={model.team} />
                </XCard>
              )}
              <QuickActions items={quick} index={9} />
            </div>
          </div>
        )}

        {/* 5. Missions in progress: the real missions (lot B), else lot A's lines from each bot's state. */}
        {!loading && work.missions && work.missions.length > 0 && (
          <XCard id="missions" icon="target" title={t("home.missions")} count={work.missions.length} index={10} className="is-quiet"
            more={{ label: t("home.allMissions"), run: () => openDestination("missions") }}>
            <ul className="work-list is-compact">{work.missions.map((m) => <li key={m.id}><MissionCard m={m} now={now} compact /></li>)}</ul>
          </XCard>
        )}
        {!loading && !work.missions && model.missions.length > 0 && (
          <XCard id="missions" icon="target" title={t("home.missions")} count={model.missions.length} index={10} className="is-quiet"
            more={{ label: t("home.allMissions"), run: () => openDestination("missions") }}>
            <ul className="home-rows">
              {model.missions.map((m) => (
                <li key={`${m.botId}:${m.since}`}>
                  <LinkRow link={m.link} icon={MISSION_ICON[m.kind] ?? "bolt"} title={m.title} meta={`${m.botName} · ${t("home.since", { time: relTime(m.since, now) })}${m.count > 1 ? ` · ${tn("home.moreMissions", m.count - 1)}` : ""}`} />
                </li>
              ))}
            </ul>
          </XCard>
        )}

        {/* Details, reachable but not on every card: the day's cost and the computers. */}
        {!loading && (model.cost || view) && (
          <details className="home-details">
            <summary><Icon name="chart" size={15} />{t("home.details")}</summary>
            <dl>
              {model.cost && <div><dt>{t("home.costToday")}</dt><dd>{money(model.cost.usd + model.cost.estimatedUsd)}{model.cost.estimatedUsd > 0 ? ` (${t("home.estimated")})` : ""} · {tn("home.turns", model.cost.turns)}</dd></div>}
              {view && <div><dt>{t("home.computers")}</dt><dd>{tn("home.computersOn", computersOn)}</dd></div>}
            </dl>
            <div className="row-gap">
              <button type="button" className="btn btn-small" onClick={() => setView("today")}>{t("home.openDay")}</button>
              <button type="button" className="btn btn-small btn-ghost" onClick={() => useStore.getState().openAppSettings("usage")}>{t("home.openUsage")}</button>
            </div>
          </details>
        )}
      </div>
      {creatingMission && <NewMissionModal onClose={()=>setCreatingMission(false)} onCreated={(m)=>{ setCreatingMission(false); openMission(m.id); }} />}
    </XPage>
  );
}

/** « Activité récente », an X-Field card whose « Tout voir » opens where its rows come from. */
function RecentCard({ title, more, children }: { title: string; more: () => void; children: ReactNode }) {
  const t = useT();
  return <XCard id="activity" icon="chart" title={title} index={6} more={{ label: t("xf.seeAll"), run: more }}>{children}</XCard>;
}

function LinkRow({ link, icon, title, meta }: { link: TodayLink | null; icon: IconName; title: string; meta: string }) {
  return (
    <button type="button" className="home-row" onClick={() => openLink(link)} disabled={!link}>
      <span className="home-row-icon" aria-hidden="true"><Icon name={icon} size={16} /></span>
      <span className="home-row-text"><span className="home-row-title">{title}</span><span className="home-row-meta">{meta}</span></span>
      {link && <Icon name="chevronRight" size={16} className="home-row-go" />}
    </button>
  );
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
