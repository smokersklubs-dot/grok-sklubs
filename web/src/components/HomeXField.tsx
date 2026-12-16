import { useT, tn, type Key } from "../i18n";
import { useStore } from "../store";
import type { CommandCard, TodayLink, TodayNeed } from "../types";
import type { HomeIncident, HomeResult } from "../lib/home";
import { ENGINE_BRAND } from "../lib/engines";
import { relTime } from "../lib/format";
import { openAgent } from "../lib/workRoute";
import { nowLine } from "./CommandView";
import { NEED_ICON, openLink } from "./TodayView";
import { openBoard } from "../lib/workboard";
import { LiveMascot } from "./LiveMascot";
import { Icon, type IconName } from "./Icon";
import { XCard, XMeter, XPill, XStat, type XTone } from "./XField";

/**
 * The pieces of Accueil drawn after the owner's mockup (HomeView.tsx holds the data): the four stat cards, the decision
 * and incident rows, « Activité récente », « Vue équipe » with the live mascots, « Capacité des agents » and « Actions
 * rapides ». Every number comes from GET /api/today, GET /api/command and the missions list; an action opens the real
 * screen or dialog.
 */

/** How the team splits: in operation (working or waiting for the person), asleep, paused, in error. */
export function teamSplit(team: CommandCard[]) {
  const by = (s: CommandCard["state"][]) => team.filter((c) => s.includes(c.state)).length;
  return { total: team.length, operating: by(["working", "waiting"]), idle: by(["idle"]), paused: by(["paused"]), error: by(["error"]) };
}

/**
 * The four stat cards. A count the page does not know (offline, an error) is « — »; the « +n » beside the missions is the
 * change since the last day recorded in the indicator history (lib/kpiHistory.ts), and its sparkline those days.
 */
export function HomeStats({ missions, trend, spark, decisions, incidents, team, onMissions, onDecisions, onIncidents, onTeam }: {
  missions: number | null; trend: number | null; spark?: number[]; decisions: number | null; incidents: number | null; team: CommandCard[] | null;
  onMissions: () => void; onDecisions: () => void; onIncidents: () => void; onTeam: () => void;
}) {
  const t = useT();
  const split = teamSplit(team ?? []);
  return (
    <div className="xf-stats" role="list">
      <div role="listitem" className="xf-stat-cell">
        <XStat index={0} icon="bolt" tone="violet" label={t("xf.home.missionsActive")} value={missions} onClick={onMissions} spark={spark}
          pill={trend ? <XPill tone={trend > 0 ? "mint" : "neutral"} icon={trend > 0 ? "arrowUp" : "arrowDown"}><span aria-hidden="true">{trend > 0 ? "+" : "−"}{Math.abs(trend)}</span><span className="sr-only">{trend > 0 ? t("xf.newToday", { n: trend }) : `−${Math.abs(trend)}`}</span></XPill> : undefined} />
      </div>
      <div role="listitem" className="xf-stat-cell">
        <XStat index={1} icon="layers" tone="sun" label={t("home.decisions")} value={decisions} onClick={onDecisions}
          pill={decisions === null ? undefined : decisions > 0 ? <XPill tone="sun" icon="target">{t("xf.pill.required")}</XPill> : <XPill tone="mint" icon="check">{t("xf.pill.clear")}</XPill>} />
      </div>
      <div role="listitem" className="xf-stat-cell">
        <XStat index={2} icon="check" tone="mint" label={t("home.incidents")} value={incidents} onClick={onIncidents}
          pill={incidents === null ? undefined : incidents > 0 ? <XPill tone="rose" icon="alert">{t("xf.pill.toHandle")}</XPill> : <XPill tone="mint" icon="check">{t("xf.pill.clear")}</XPill>} />
      </div>
      <div role="listitem" className="xf-stat-cell">
        <XStat index={3} icon="users" tone="violet" label={t("xf.home.agentsOn")} value={team ? split.operating : null} total={split.total} onClick={onTeam}
          pill={!team ? undefined : split.error ? <XPill tone="rose" icon="alert">{t("xf.pill.inError", { n: split.error })}</XPill> : <XPill tone="mint" icon="check">{t("xf.pill.operational")}</XPill>} />
      </div>
    </div>
  );
}

/** A decision: its icon, title, what and when, « À décider », and a chevron; opens its exact message. */
export function DecisionRow({ need, now }: { need: TodayNeed; now: number }) {
  const t = useT();
  const bot = useStore((s) => (need.botId ? s.bots[need.botId] : undefined));
  const title = need.title || t(`today.need.${need.kind}` as Key);
  const meta = [t("xf.askedAgo", { time: relTime(need.at, now) }), need.detail].filter(Boolean).join(" · ");
  const who = [t(`today.need.${need.kind}` as Key), bot?.name ?? need.botName].filter(Boolean).join(", ");
  return (
    <li>
      <button type="button" className="xf-row" onClick={() => openLink(need.link)} disabled={!!need.botId && !bot}>
        <span className="xf-row-icon" aria-hidden="true"><Icon name={NEED_ICON[need.kind]} size={18} /></span>
        <span className="xf-row-text"><span className="xf-row-title">{title}</span><span className="xf-row-meta">{meta}<span className="sr-only"> — {who}</span></span></span>
        <XPill tone="sun" icon="hand">{t("xf.pill.decide")}</XPill>
        <Icon name="chevronRight" size={18} className="xf-row-go" />
      </button>
    </li>
  );
}

/** An incident: a need of the day, a bot in error, or a subscription at its limit (which says when it resumes). */
export function IncidentLine({ incident: i, now }: { incident: HomeIncident; now: number }) {
  const t = useT();
  if (i.kind === "need") {
    const n = i.need;
    const title = n.kind === "paused" ? tn("today.need.pausedTitle", n.count ?? 0) : n.kind === "plan" ? t(`today.plan.${n.title === "budget" || n.title === "suspended" ? n.title : "past_due"}` as Key) : n.kind === "disk" ? t("today.need.diskTitle", { pct: n.title }) : n.title || t(`today.need.${n.kind}` as Key);
    const meta = [n.detail && n.kind !== "cap" ? n.detail : t(`today.need.${n.kind}` as Key), n.botName, relTime(n.at, now)].filter(Boolean).join(" · ");
    return <Line link={n.link} icon={NEED_ICON[n.kind]} tone="danger" title={title} meta={meta} pill={<XPill tone="rose">{t("xf.pill.toHandle")}</XPill>} />;
  }
  if (i.kind === "limit") {
    const until = new Date(i.until).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    return <Line link={null} icon="clock" tone="sky" title={t("home.limit", { brand: ENGINE_BRAND[i.engine] })} meta={`${tn("home.limitBots", i.bots)} · ${t("home.limitUntil", { time: until })}`} pill={<XPill tone="sky" icon="play">{t("xf.pill.resumes")}</XPill>} />;
  }
  return <Line link={{ kind: "bot", botId: i.botId }} icon="alert" tone="danger" title={t("home.botError", { name: i.botName })} meta={i.incidents ? tn("home.botIncidents", i.incidents) : t("command.state.error")} pill={<XPill tone="rose">{t("xf.pill.toHandle")}</XPill>} />;
}

function Line({ link, icon, tone, title, meta, pill }: { link: TodayLink | null; icon: IconName; tone: XTone; title: string; meta: string; pill?: React.ReactNode }) {
  const inner = (
    <>
      <span className={`xf-row-icon is-${tone}`} aria-hidden="true"><Icon name={icon} size={18} /></span>
      <span className="xf-row-text"><span className="xf-row-title">{title}</span><span className="xf-row-meta">{meta}</span></span>
      {pill}
      {link && <Icon name="chevronRight" size={18} className="xf-row-go" />}
    </>
  );
  return <li>{link ? <button type="button" className="xf-row" onClick={() => openLink(link)}>{inner}</button> : <div className="xf-row">{inner}</div>}</li>;
}

/** « Activité récente »: what the agents finished, newest first; each opens where it happened. */
export function ActivityList({ results, now }: { results: HomeResult[]; now: number }) {
  return (
    <ul className="xf-activity">
      {results.map((r, i) => (
        <li key={`${r.botId}:${r.at}:${i}`}>
          <button type="button" className="xf-activity-row" onClick={() => openLink(r.link)} disabled={!r.link}>
            <span className="xf-row-icon is-mint" aria-hidden="true"><Icon name="check" size={16} /></span>
            <span className="xf-activity-title">{r.title}<span className="sr-only"> — {r.botName}</span></span>
            <span className="xf-activity-when">{relTime(r.at, now)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** « Vue équipe »: every agent's live mascot in a row (its state dot, its bubble with what it does now). */
export function TeamRow({ team, now }: { team: CommandCard[]; now: number }) {
  const t = useT();
  return (
    <div className="xf-team-row" role="list">
      {team.map((c, i) => (
        <span role="listitem" key={c.botId}><LiveMascot card={c} size={54} index={i} now={nowLine(c, now, t).text} onOpen={() => { const s = useStore.getState(); if (s.bots[c.botId] && c.can.chat) s.selectBot(c.botId); else openAgent(c.botId); }} /></span>
      ))}
    </div>
  );
}

/** « Capacité des agents »: the share of the team in operation, then the split in words (a colour is never alone). */
export function CapacityBlock({ team }: { team: CommandCard[] }) {
  const t = useT();
  const s = teamSplit(team);
  const pct = s.total ? Math.round((s.operating / s.total) * 100) : 0;
  return (
    <>
      <XMeter label={t("xf.home.capacityLabel", { pct })} max={s.total} segments={[{ value: s.operating, tone: "violet" }, { value: s.idle, tone: "sky" }, { value: s.error, tone: "rose" }]} />
      <ul className="xf-legend">
        <li><span className="xf-dot" />{t("xf.cap.operating", { n: s.operating })}</li>
        <li><span className="xf-dot is-sky" />{t("xf.cap.idle", { n: s.idle })}</li>
        <li><span className="xf-dot is-neutral" />{t("xf.cap.paused", { n: s.paused })}</li>
        {s.error > 0 && <li><span className="xf-dot is-rose" />{t("xf.cap.error", { n: s.error })}</li>}
      </ul>
    </>
  );
}

export function capacityPct(team: CommandCard[]): number {
  const s = teamSplit(team);
  return s.total ? Math.round((s.operating / s.total) * 100) : 0;
}

/** « Actions rapides »: four real entries (a dialog or a page), never a decorative button. */
export function QuickActions({ onMission, index }: { onMission: () => void; index: number }) {
  const t = useT();
  const { openModal, setView } = useStore.getState();
  const items: { icon: IconName; label: string; run: () => void; primary?: boolean }[] = [
    { icon: "plus", label: t("missions.new"), run: onMission, primary: true },
    { icon: "user", label: t("xf.quick.agent"), run: () => openModal({ kind: "createBot" }) },
    { icon: "layers", label: t("xf.quick.knowledge"), run: () => openBoard("team") },
    { icon: "edit", label: t("xf.quick.atelier"), run: () => setView("design") },
  ];
  return (
    <XCard id="quick" icon="bolt" title={t("xf.home.quick")} index={index} className="xf-quick">
      <div className="xf-quick-grid">
        {items.map((a) => (
          <button key={a.label} type="button" className={`xf-quick-btn xf-lift ${a.primary ? "is-primary" : ""}`} onClick={a.run}>
            <Icon name={a.icon} size={22} /><span>{a.label}</span><Icon name="chevronRight" size={18} className="xf-quick-go" />
          </button>
        ))}
      </div>
    </XCard>
  );
}
