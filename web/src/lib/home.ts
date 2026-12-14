/**
 * Accueil (docs/experience/ARCHITECTURE-ET-PARCOURS.md §3 and §5, MISE-EN-OEUVRE.md « Accueil »): what the page shows,
 * in its order — first the decisions only the person can take (each with the exact message it is about), then the
 * incidents (errors, unavailable bots, a cap or a plan that stops work, a subscription at its limit, something to set
 * up), then the missions in progress, the recent results, and the team at a glance. Built only from what the server
 * already computes: GET /api/today (server/src/today.ts: needs, done, limits) and GET /api/command
 * (server/src/command.ts: each bot's state, mission, last result). Nothing is invented: no data is an empty section.
 *
 * Pure (types only): tested by web/scripts/home.test.mjs.
 */
import type { CommandCard, CreationSummary, Engine, MissionSummary, TodayLink, TodayNeed, TodayNeedKind, TodayReport } from "../types";

/** The order of the page. Decisions always come first. */
export const HOME_SECTIONS = ["decisions", "incidents", "missions", "results", "team"] as const;
export type HomeSection = (typeof HOME_SECTIONS)[number];

/**
 * Each « need » of the day is either a decision (a choice only the person makes: allow, answer, look at, take over)
 * or an incident (something broke or stops the work: a failure, a cap, an app to sign in again). Every kind is listed,
 * so a new kind on the server fails the type check here until it is placed.
 */
export const NEED_GROUP: Record<TodayNeedKind, "decision" | "incident"> = {
  approval: "decision", question: "decision", goal: "decision", review: "decision", secret: "decision", takeover: "decision", uncertain: "decision", continue: "decision", spend: "decision",
  incident: "incident", failure: "incident", routine: "incident", connector: "incident", disk: "incident", cap: "incident", plan: "incident", stalled: "incident", silent: "incident", paused: "incident",
};

/** Within decisions: what blocks an action now first (approvals, questions), then the rest; oldest waiting first. */
const DECISION_RANK: Partial<Record<TodayNeedKind, number>> = { approval: 0, takeover: 1, question: 2, secret: 3, uncertain: 4, spend: 5, continue: 6, review: 7, goal: 8 };
/** Within incidents: what stops everything first (plan, cap, incident), then what stops one bot. */
const INCIDENT_RANK: Partial<Record<TodayNeedKind, number>> = { plan: 0, incident: 1, cap: 2, failure: 3, connector: 4, routine: 5, disk: 6, stalled: 7, silent: 8, paused: 9 };

/** A line of the « Incidents » section: a need of the day, a bot whose state is error, or a subscription at its limit. */
export type HomeIncident =
  | { kind: "need"; need: TodayNeed }
  | { kind: "bot"; botId: string; botName: string; incidents: number }
  | { kind: "limit"; engine: Engine; until: number; bots: number };

export interface HomeMission { botId: string; botName: string; title: string; since: number; kind: string; link: TodayLink; count: number }
export interface HomeResult { botId: string; botName: string; title: string; detail: string; at: number; link: TodayLink | null }

export interface HomeModel {
  decisions: TodayNeed[];
  incidents: HomeIncident[];
  missions: HomeMission[];
  results: HomeResult[];
  team: CommandCard[];
  /** What the day cost so far (a detail, not on every card), when the report is loaded. */
  cost: { usd: number; estimatedUsd: number; turns: number } | null;
}

const RESULTS_SHOWN = 6;

/** The page from the two answers (either may be missing while it loads or after an error). */
export function buildHome(report: TodayReport | null, cards: CommandCard[] | null): HomeModel {
  const needs = report?.needs ?? [];
  const decisions = needs.filter((n) => NEED_GROUP[n.kind] === "decision")
    .sort((a, b) => (DECISION_RANK[a.kind] ?? 99) - (DECISION_RANK[b.kind] ?? 99) || a.at - b.at);
  const needIncidents = needs.filter((n) => NEED_GROUP[n.kind] === "incident")
    .sort((a, b) => (INCIDENT_RANK[a.kind] ?? 99) - (INCIDENT_RANK[b.kind] ?? 99) || b.at - a.at);
  // A bot in error that no need of the day already names (its failure card, its incident) gets its own line.
  const named = new Set(needIncidents.map((n) => n.botId).filter(Boolean));
  const botIncidents: HomeIncident[] = (cards ?? [])
    .filter((c) => c.state === "error" && !named.has(c.botId))
    .map((c) => ({ kind: "bot", botId: c.botId, botName: c.name, incidents: c.incidentsWaiting ?? c.incidents ?? 0 }));
  const limits: HomeIncident[] = (report?.limits ?? []).map((l) => ({ kind: "limit", engine: l.engine, until: l.until, bots: l.bots }));
  const incidents: HomeIncident[] = [...limits, ...needIncidents.map((need) => ({ kind: "need" as const, need })), ...botIncidents];

  const missions: HomeMission[] = (cards ?? [])
    .filter((c) => c.mission)
    .map((c) => ({ botId: c.botId, botName: c.name, title: c.mission!.title, since: c.mission!.since, kind: c.mission!.kind, link: c.mission!.link, count: c.missions }))
    .sort((a, b) => b.since - a.since);

  const done: HomeResult[] = (report?.done ?? []).flatMap((g) => g.items.map((i) => ({ botId: g.botId, botName: g.botName, title: i.title, detail: i.detail, at: i.at, link: i.link })));
  // Without today's report (or nothing finished today), each bot's last result of the week stands in.
  const fallback: HomeResult[] = done.length ? [] : (cards ?? []).filter((c) => c.lastResult).map((c) => ({ botId: c.botId, botName: c.name, title: c.lastResult!.title, detail: c.lastResult!.detail, at: c.lastResult!.at, link: c.lastResult!.link }));
  const results = [...done, ...fallback].sort((a, b) => b.at - a.at).slice(0, RESULTS_SHOWN);

  const STATE_RANK: Record<CommandCard["state"], number> = { waiting: 0, error: 1, working: 2, paused: 3, idle: 4 };
  const team = [...(cards ?? [])].sort((a, b) => STATE_RANK[a.state] - STATE_RANK[b.state] || Number(b.primary) - Number(a.primary) || b.lastActivityAt - a.lastActivityAt);

  const cost = report ? { usd: report.cost.usd, estimatedUsd: report.cost.estimatedUsd, turns: report.cost.turns } : null;
  return { decisions, incidents, missions, results, team, cost };
}

/** Which sections have something to show, in the page's order (decisions first). */
export function filledSections(m: HomeModel): HomeSection[] {
  return HOME_SECTIONS.filter((s) => m[s].length > 0);
}

/**
 * Lot B: « Missions en cours » and « Résultats récents » from the real objects (GET /api/missions?open=1, GET
 * /api/creations): the open missions in the list's order (a decision waiting first), the créations changed last. Null
 * while a list is not read (the section then keeps lot A's lines from /api/command and /api/today).
 */
const MISSION_STATE_RANK: Record<MissionSummary["state"], number> = { decision: 0, blocked: 1, uncertain: 2, running: 3, waiting: 4, paused: 5, draft: 6, failed: 7, stopped: 8, done: 9, cancelled: 10 };
const OPEN_MISSION_STATUSES: readonly MissionSummary["status"][] = ["draft", "waiting", "running", "decision", "paused", "blocked"];

export interface HomeWork { missions: MissionSummary[] | null; results: CreationSummary[] | null }
export const HOME_WORK_SHOWN = 6;
/** How many missions are still under way (the « Missions actives » figure); null while the list is unknown. */
export const openMissionCount = (missions: MissionSummary[] | null): number | null =>
  missions ? missions.filter((m) => OPEN_MISSION_STATUSES.includes(m.status)).length : null;

export function homeWork(missions: MissionSummary[] | null, creations: CreationSummary[] | null): HomeWork {
  return {
    missions: missions ? missions.filter((m) => OPEN_MISSION_STATUSES.includes(m.status)).sort((a, b) => MISSION_STATE_RANK[a.state] - MISSION_STATE_RANK[b.state] || b.updatedAt - a.updatedAt).slice(0, HOME_WORK_SHOWN) : null,
    results: creations ? [...creations].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, HOME_WORK_SHOWN) : null,
  };
}

