import { useEffect, useMemo, useState } from "react";
import { errText } from "../api";
import { tn, useT } from "../i18n";
import { useStore } from "../store";
import { buildHome, HOME_WORK_SHOWN, homeWork } from "../lib/home";
import { useCreationList, useMissionList } from "../lib/useWorkData";
import { MissionCard } from "./MissionsView";
import { CreationCard } from "./CreationsView";
import { useCapabilities } from "../lib/capabilities";
import { money, relTime } from "../lib/format";
import { openMission } from "../lib/workRoute";
import type { TodayLink } from "../types";
import { useCommand } from "./CommandView";
import { openLink } from "./TodayView";
import { CapabilityRow, StatusChip } from "./Capability";
import { Icon, type IconName } from "./Icon";
import { Empty, ErrorNote, IconButton, Loading, useTick } from "./ui";
import { openDestination } from "./DestinationNav";
import { NewMissionModal } from "./MissionFromMessage";
import { XCard, XDate, XHeader, XPage, XPill } from "./XField";
import { ActivityList, capacityPct, CapacityBlock, DecisionRow, HomeStats, IncidentLine, missionTrend, QuickActions, TeamRow } from "./HomeXField";

/**
 * Accueil, « Synthèse » (docs/experience/MISE-EN-OEUVRE.md, drawn after the owner's mockup: docs/experience/XFIELD-PAGES.md):
 * the four counts first (missions, decisions, incidents, agents in operation), then what waits for the person — the
 * decisions, each opening its exact message, and the incidents — and what the agents finished lately; beside them the
 * team's live mascots, its capacity and the quick actions; then the missions in progress and the recent créations.
 * Costs and computers are a detail at the bottom. Data: GET /api/today and GET /api/command (lib/home.ts) and the missions
 * list; nothing is shown that the server did not say.
 */
const MISSION_ICON: Record<string, IconName> = { goal: "target", bgTask: "bolt", task: "tasks", job: "terminal" };
const TEAM_SHOWN = 8;
const DECISIONS_SHOWN = 4;

export function HomeView() {
  const t = useT();
  const report = useStore((s) => s.today);
  const online = useStore((s) => s.online);
  const bots = useStore((s) => s.bots);
  const { loadToday, setView } = useStore.getState();
  const { view, error: commandError, load: loadCommand } = useCommand();
  const [todayError, setTodayError] = useState<string | null>(null);
  const [loadedAt, setLoadedAt] = useState<number | null>(null);
  const caps = useCapabilities();
  const now = useTick(30_000);
  const [creating, setCreating] = useState(false);

  const loadDay = () => loadToday().then(() => { setTodayError(null); setLoadedAt(Date.now()); }, (e: unknown) => setTodayError(errText(e)));
  useEffect(() => {
    void loadDay();
    const again = () => { if (document.visibilityState === "visible") void loadDay(); };
    const timer = window.setInterval(again, 60_000);
    document.addEventListener("visibilitychange", again);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", again); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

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
  const agents = Object.values(bots).filter((b) => b.kind === "agent");
  const openCount = work.missions ? work.missions.length : view ? model.missions.length : null;
  const trend = missionTrend(openMissions.data ?? null, now);

  return (
    <XPage className="home-view" labelledBy="home-title">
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

        {!loading && <HomeStats missions={openCount} newToday={trend.today} decisions={waiting} incidents={troubles} team={view?.cards ?? null} onMissions={() => openDestination("missions")} />}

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
              {/* 3. What the agents finished lately (the créations changed last are below). */}
              {model.results.length > 0 && (
                <XCard id="activity" icon="chart" title={t("xf.home.activity")} index={6}
                  more={{ label: t("xf.seeAll"), run: () => setView("today") }}>
                  <ActivityList results={model.results} now={now} />
                </XCard>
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
              <QuickActions canMission={agents.length > 0} onMission={() => setCreating(true)} index={9} />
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

        {/* 6. Recent results: the créations changed last (lot B). */}
        {!loading && !!work.results?.length && (
          <XCard id="results" icon="layers" title={t("home.results")} count={work.results.length} index={11} className="is-quiet"
            more={{ label: t("home.allResults"), run: () => openDestination("creations") }}>
            <ul className="creation-grid is-compact">{work.results.map((c) => <li key={c.id}><CreationCard c={c} now={now} /></li>)}</ul>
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
      {creating && <NewMissionModal onClose={() => setCreating(false)} onCreated={(m) => { setCreating(false); openMission(m.id); }} />}
    </XPage>
  );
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
