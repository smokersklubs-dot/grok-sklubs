import { useEffect, useMemo, useState } from "react";
import { errText } from "../api";
import { tn, useT, type Key } from "../i18n";
import { useStore } from "../store";
import { buildHome, HOME_WORK_SHOWN, homeWork, type HomeIncident } from "../lib/home";
import { useCreationList, useMissionList } from "../lib/useWorkData";
import { MissionCard } from "./MissionsView";
import { CreationCard } from "./CreationsView";
import { useCapabilities } from "../lib/capabilities";
import { ENGINE_BRAND } from "../lib/engines";
import { money, relTime } from "../lib/format";
import type { TodayLink } from "../types";
import { useCommand } from "./CommandView";
import { NeedRow, openLink } from "./TodayView";
import { CapabilityRow, StatusChip } from "./Capability";
import { TeamCard } from "./TeamCards";
import { Icon, type IconName } from "./Icon";
import { Empty, ErrorNote, IconButton, Loading, useTick } from "./ui";
import { DestinationHeader, openDestination } from "./DestinationNav";

/**
 * Accueil, « Synthèse » (docs/experience/MISE-EN-OEUVRE.md): what waits for the person first — the decisions, each
 * opening its exact message, and the incidents — then the missions in progress and the recent results, then the team
 * at a glance. Costs and computers are a detail at the bottom. Data: GET /api/today and GET /api/command (lib/home.ts);
 * nothing is shown that the server did not say.
 */
const MISSION_ICON: Record<string, IconName> = { goal: "target", bgTask: "bolt", task: "tasks", job: "terminal" };
const TEAM_SHOWN = 8;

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
  const decisionsKnown = online && !!report && !todayError;
  const teamKnown = online && !!view && !commandError;
  const calm = decisionsKnown && teamKnown && caps.ready && !waiting && !troubles;
  const incomplete = !decisionsKnown || !teamKnown || !caps.ready;
  const retry = () => { void loadDay(); void loadCommand(); openMissions.reload(); recent.reload(); };
  const computersOn = (view?.cards ?? []).filter((c) => c.computer?.power === "on").length;

  return (
    <section className="main dest-page home-view" aria-labelledby="home-title">
      <DestinationHeader titleId="home-title" title={t("home.title")} highlight={calm} lead={
        loading ? t("home.lead.loading") : calm ? t("home.lead.calm") : [waiting ? tn("home.lead.decisions", waiting) : "", troubles ? tn("home.lead.incidents", troubles) : "", incomplete ? t(!online ? "cap.reason.offline" : todayError || commandError ? "cap.reason.loadFailed" : "home.lead.loading") : ""].filter(Boolean).join(" · ")
      } actions={<IconButton icon="refresh" label={t("home.refresh")} onClick={retry} />} />
      <div className="dest-body">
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

        {/* 1. Decisions: each opens its exact message (seq, thread) — never only the bot. */}
        {!loading && (
          <HomeSectionBlock id="decisions" icon="hand" title={t("home.decisions")} count={waiting}
            more={waiting ? { label: t("home.allDecisions"), run: () => setView("inbox") } : undefined}>
            {waiting ? (
              <ul className="today-list">
                {model.decisions.map((n, i) => <NeedRow key={`${n.kind}:${n.botId}:${n.at}:${i}`} need={n} now={now} hasBot={!n.botId || !!bots[n.botId]} />)}
              </ul>
            ) : decisionsKnown ? <p className="home-calm"><StatusChip tone="ok" icon="check">{t("home.noDecision")}</StatusChip></p> : <p className="muted" role="status">{t(!online ? "cap.reason.offline" : todayError ? "cap.reason.loadFailed" : "home.lead.loading")}</p>}
          </HomeSectionBlock>
        )}

        {/* 2. Incidents: what broke or stops the work, and what must be set up first. */}
        {!loading && troubles > 0 && (
          <HomeSectionBlock id="incidents" icon="alert" title={t("home.incidents")} count={troubles}>
            {setup.length > 0 && <ul className="cap-list">{setup.map((c) => <CapabilityRow key={c.id} cap={c} reload={caps.reload} />)}</ul>}
            <ul className="today-list">
              {model.incidents.map((i, n) => <IncidentRow key={n} incident={i} now={now} />)}
            </ul>
          </HomeSectionBlock>
        )}

        {/* 3. Missions in progress: the real missions (lot B), else lot A's lines from each bot's state. */}
        {!loading && work.missions && (
          <HomeSectionBlock id="missions" icon="target" title={t("home.missions")} count={work.missions.length}
            more={{ label: t("home.allMissions"), run: () => openDestination("missions") }}>
            {work.missions.length ? (
              <ul className="work-list is-compact">{work.missions.map((m) => <li key={m.id}><MissionCard m={m} now={now} compact /></li>)}</ul>
            ) : openMissions.error || !online ? <p className="muted" role="status">{t(!online ? "cap.reason.offline" : "cap.reason.loadFailed")}</p> : <Empty icon="target" title={t("home.noMission")}>{t("home.noMissionHint")}</Empty>}
          </HomeSectionBlock>
        )}
        {!loading && !work.missions && !!view && (
          <HomeSectionBlock id="missions" icon="target" title={t("home.missions")} count={model.missions.length}
            more={{ label: t("home.allMissions"), run: () => openDestination("missions") }}>
            {model.missions.length ? (
              <ul className="home-rows">
                {model.missions.map((m) => (
                  <li key={`${m.botId}:${m.since}`}>
                    <LinkRow link={m.link} icon={MISSION_ICON[m.kind] ?? "bolt"} title={m.title} meta={`${m.botName} · ${t("home.since", { time: relTime(m.since, now) })}${m.count > 1 ? ` · ${tn("home.moreMissions", m.count - 1)}` : ""}`} />
                  </li>
                ))}
              </ul>
            ) : <Empty icon="target" title={t("home.noMission")}>{t("home.noMissionHint")}</Empty>}
          </HomeSectionBlock>
        )}

        {/* 4. Recent results: the créations changed last (lot B), else what the bots finished today. */}
        {!loading && !!work.results?.length && (
          <HomeSectionBlock id="results" icon="layers" title={t("home.results")} count={work.results.length}
            more={{ label: t("home.allResults"), run: () => openDestination("creations") }}>
            <ul className="creation-grid is-compact">{work.results.map((c) => <li key={c.id}><CreationCard c={c} now={now} /></li>)}</ul>
          </HomeSectionBlock>
        )}
        {!loading && !work.results?.length && model.results.length > 0 && (
          <HomeSectionBlock id="results" icon="check" title={t("home.results")} count={model.results.length}
            more={{ label: t("home.dayDetail"), run: () => setView("today") }}>
            <ul className="home-rows">
              {model.results.map((r, i) => (
                <li key={`${r.botId}:${r.at}:${i}`}>
                  <LinkRow link={r.link} icon="check" title={r.title} meta={`${r.botName} · ${relTime(r.at, now)}`} />
                </li>
              ))}
            </ul>
          </HomeSectionBlock>
        )}

        {/* 5. The team at a glance. */}
        {!loading && (
          <HomeSectionBlock id="team" icon="users" title={t("home.team")} count={model.team.length}
            more={{ label: t("home.allAgents"), run: () => setView("agents") }}>
            {model.team.length ? (
              <div className="team-grid is-compact">
                {model.team.slice(0, TEAM_SHOWN).map((c) => <TeamCard key={c.botId} card={c} now={now} compact />)}
              </div>
            ) : teamKnown ? <Empty icon="users" title={t("home.noTeam")}>{t("home.noTeamHint")}</Empty> : <p className="muted" role="status">{t(!online ? "cap.reason.offline" : commandError ? "cap.reason.loadFailed" : "home.lead.loading")}</p>}
          </HomeSectionBlock>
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
    </section>
  );
}

function HomeSectionBlock({ id, icon, title, count, more, children }: { id: string; icon: IconName; title: string; count: number; more?: { label: string; run: () => void }; children: React.ReactNode }) {
  return (
    <section className={`home-section is-${id}`} aria-labelledby={`home-${id}`} data-home-section={id}>
      <header className="home-section-head">
        <h2 id={`home-${id}`}><Icon name={icon} size={17} />{title}{count > 0 && <span className="home-count">{count}</span>}</h2>
        {more && <button type="button" className="link" onClick={more.run}>{more.label}</button>}
      </header>
      {children}
    </section>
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

function IncidentRow({ incident: i, now }: { incident: HomeIncident; now: number }) {
  const t = useT();
  const bots = useStore((s) => s.bots);
  if (i.kind === "need") return <NeedRow need={i.need} now={now} hasBot={!i.need.botId || !!bots[i.need.botId]} />;
  if (i.kind === "limit") {
    return (
      <li className="home-limit">
        <span className="home-row-icon" aria-hidden="true"><Icon name="clock" size={16} /></span>
        <span className="home-row-text">
          <span className="home-row-title">{t("home.limit", { brand: ENGINE_BRAND[i.engine] })}</span>
          <span className="home-row-meta">{tn("home.limitBots", i.bots)} · {t("home.limitUntil", { time: new Date(i.until).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) })}</span>
        </span>
      </li>
    );
  }
  return (
    <li>
      <LinkRow link={{ kind: "bot", botId: i.botId }} icon="alert" title={t("home.botError", { name: i.botName })} meta={i.incidents ? tn("home.botIncidents", i.incidents) : t(`command.state.error` as Key)} />
    </li>
  );
}
