import { useT, type Key } from "../i18n";
import { useStore } from "../store";
import type { MissionSummary } from "../types";
import { groupCounts, inGroup, progressOf } from "../lib/missionView";
import { openAgenda, openMission } from "../lib/workRoute";
import { BotAvatar } from "./Avatar";
import { Icon } from "./Icon";
import { Donut, XCard, XMeter, XPill, XStat, type XTone } from "./XField";

/**
 * The pieces of « Missions » drawn after the owner's mockup (MissionsView.tsx holds the list and its filters): the four
 * stat cards with the last week's curve, and the column beside the list — « Vue d'ensemble » (a ring of the groups),
 * « Charge par agent » (open missions per agent) and « Échéances à venir » (the next deadlines). All from the missions
 * list the page already loads (GET /api/missions); a curve is drawn only from dates the missions carry.
 */
const DAY = 86_400_000;

/** How many of `list` fall on each of the last `days` days (oldest first), by the date `at` gives. */
export function perDay<T>(list: readonly T[], at: (x: T) => number | null, now: number, days = 7): number[] {
  const end = new Date(now).setHours(24, 0, 0, 0);
  return Array.from({ length: days }, (_, i) => {
    const from = end - (days - i) * DAY, to = from + DAY;
    return list.filter((x) => { const a = at(x); return a !== null && a >= from && a < to; }).length;
  });
}

/** The open missions on each of the last 7 days (created before the day's end, not ended by its start). */
export function openPerDay(list: readonly MissionSummary[], now: number): number[] {
  const end = new Date(now).setHours(24, 0, 0, 0);
  return Array.from({ length: 7 }, (_, i) => {
    const dayEnd = end - (6 - i) * DAY;
    return list.filter((m) => m.createdAt < dayEnd && (m.endedAt === null || m.endedAt >= dayEnd - DAY) && inGroup(m, "open")).length;
  });
}

export function MissionStats({ all, now, onGroup }: { all: readonly MissionSummary[]; now: number; onGroup: (g: "open" | "decision" | "done" | "ended") => void }) {
  const t = useT();
  const c = groupCounts(all);
  const open = openPerDay(all, now);
  const weekAgo = open[0];
  const change = weekAgo > 0 ? Math.round(((c.open - weekAgo) / weekAgo) * 100) : null;
  const ended = all.filter((m) => inGroup(m, "ended"));
  const done = all.filter((m) => inGroup(m, "done"));
  const decisions = all.filter((m) => inGroup(m, "decision"));
  return (
    <div className="xf-stats" role="list">
      <div role="listitem"><XStat index={0} layout="value-first" compact icon="bolt" tone="violet" label={t("missions.group.open")} value={c.open} spark={open} onClick={() => onGroup("open")}
        pill={change ? <XPill tone={change > 0 ? "mint" : "neutral"} icon={change > 0 ? "arrowUp" : "arrowDown"}><span aria-hidden="true">{change > 0 ? "+" : ""}{change} %</span><span className="sr-only">{t("xf.missions.weekChange", { pct: change })}</span></XPill> : undefined} /></div>
      <div role="listitem"><XStat index={1} layout="value-first" compact icon="layers" tone="sun" label={t("missions.group.decision")} value={c.decision} spark={perDay(decisions, (m) => m.updatedAt, now)} onClick={() => onGroup("decision")} /></div>
      <div role="listitem"><XStat index={2} layout="value-first" compact icon="check" tone="mint" label={t("missions.group.done")} value={c.done} spark={perDay(done, (m) => m.endedAt ?? m.updatedAt, now)} onClick={() => onGroup("done")} /></div>
      <div role="listitem"><XStat index={3} layout="value-first" compact icon="pause" tone="violet" label={t("missions.group.ended")} value={c.ended} spark={perDay(ended, (m) => m.endedAt ?? m.updatedAt, now)} onClick={() => onGroup("ended")} /></div>
    </div>
  );
}

const GROUP_TONE: Record<"open" | "decision" | "done" | "ended", XTone> = { open: "violet", decision: "sun", done: "mint", ended: "neutral" };

export function MissionsAside({ all, now }: { all: readonly MissionSummary[]; now: number }) {
  const t = useT();
  const bots = useStore((s) => s.bots);
  const c = groupCounts(all);
  // The ring's parts do not overlap: « en cours » here are the open ones that wait for no decision.
  const parts = { open: c.open - c.decision, decision: c.decision, done: c.done, ended: c.ended };
  const total = parts.open + parts.decision + parts.done + parts.ended;
  const pct = (n: number) => (total ? `${Math.round((n / total) * 100)} %` : "—");

  const open = all.filter((m) => inGroup(m, "open"));
  const load = new Map<string, number>();
  for (const m of open) if (m.botId) load.set(m.botId, (load.get(m.botId) ?? 0) + 1);
  const ranked = [...load.entries()].sort((a, b) => b[1] - a[1]);
  const top = ranked.slice(0, 3);
  const others = ranked.slice(3).reduce((a, [, n]) => a + n, 0);
  const maxLoad = Math.max(1, ...ranked.map(([, n]) => n), others);

  const deadlines = open.filter((m) => m.constraints.deadline != null).sort((a, b) => a.constraints.deadline! - b.constraints.deadline!).slice(0, 3);
  return (
    <aside className="xf-col xf-missions-aside" aria-label={t("xf.missions.aside")}>
      <XCard id="overview" icon="layers" title={t("xf.missions.overview")} index={4}>
        <div className="xf-overview">
          <Donut size={124} total={total} label={t("dest.missions")} parts={(Object.keys(parts) as (keyof typeof parts)[]).map((g) => ({ value: parts[g], tone: GROUP_TONE[g] }))} />
          <ul className="xf-overview-legend">
            {(Object.keys(parts) as (keyof typeof parts)[]).map((g) => (
              <li key={g}><span className={`xf-dot is-${GROUP_TONE[g] === "violet" ? "violet-strong" : GROUP_TONE[g]}`} /><span className="xf-ov-name">{t(`missions.group.${g}` as Key)}</span><span className="xf-ov-n">{parts[g]}</span><span className="xf-ov-pct">{parts[g] ? pct(parts[g]) : "—"}</span></li>
            ))}
          </ul>
        </div>
      </XCard>
      {ranked.length > 0 && (
        <XCard id="load" icon="info" title={t("xf.missions.load")} index={5}>
          <ul className="xf-load">
            {top.map(([id, n]) => {
              const b = bots[id];
              return (
                <li key={id}>
                  <span className="xf-load-who">{b && <BotAvatar bot={b} size={24} named />}<span className="truncate">{b?.name ?? t("common.removedBot")}</span></span>
                  <XMeter value={n} max={maxLoad} label={t("xf.missions.loadOf", { name: b?.name ?? "", n })} />
                  <span className="xf-load-n">{n}</span>
                </li>
              );
            })}
            {others > 0 && (
              <li><span className="xf-load-who"><span className="xf-load-more" aria-hidden="true"><Icon name="more" size={18} /></span><span>{t("xf.missions.others")}</span></span>
                <XMeter value={others} max={maxLoad} tone="neutral" label={t("xf.missions.loadOf", { name: t("xf.missions.others"), n: others })} /><span className="xf-load-n">{others}</span></li>
            )}
          </ul>
        </XCard>
      )}
      <XCard id="deadlines" icon="calendar" title={t("xf.missions.deadlines")} index={6} more={{ label: t("agenda.title"), run: () => openAgenda() }}>
        {deadlines.length ? (
          <ul className="xf-deadlines">
            {deadlines.map((m, i) => {
              const d = new Date(m.constraints.deadline!);
              const late = m.constraints.deadline! < now;
              const b = m.botId ? bots[m.botId] : undefined;
              const p = progressOf(m);
              return (
                <li key={m.id}>
                  <button type="button" className={`xf-deadline ${i === 0 ? "is-next" : ""} ${late ? "is-late" : ""}`} onClick={() => openMission(m.id)}>
                    <span className="xf-deadline-date" aria-hidden="true"><b>{d.getDate()}</b>{d.toLocaleDateString(document.documentElement.lang || undefined, { month: "short" })}</span>
                    <span className="xf-deadline-text">
                      <span className="xf-deadline-title truncate">{m.title}</span>
                      <span className="xf-deadline-meta">{b && <BotAvatar bot={b} size={18} named />}{b?.name}{p !== null && <> · {p} %</>}{late && <> · {t("xf.missions.late")}</>}</span>
                      <span className="sr-only">{t("missions.due", { date: d.toLocaleDateString() })}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : <p className="muted small">{t("xf.missions.noDeadline")}</p>}
      </XCard>
    </aside>
  );
}
