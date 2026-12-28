import { useEffect, useMemo, useState } from "react";
import { api, errText } from "../api";
import { intlLocale, useT } from "../i18n";
import { accentStyle } from "../lib/colors";
import { useStore } from "../store";
import type { Bot, Routine } from "../types";
import { Avatar } from "./Avatar";
import { TriggerChip } from "./DetailsPanel";
import { Icon } from "./Icon";
import { ErrorNote, Loading } from "./ui";
import "./RoutineWeek.css";

/**
 * « Semaine » (Réglages du bot → Routines → Semaine; server routineweek.ts): every bot's scheduled and one-off routines
 * on one week, days × hours, each run with its bot's face, name and colour; a click opens the routine in its bot's
 * settings. Routines that wait for something (an e-mail, a Stripe payment, a page that changes…) are listed apart.
 * On a phone the grid becomes one list per day. Times are each routine's own timezone (named when it differs).
 */
export interface WeekSlot { routineId: string; botId: string; name: string; at: number; night: boolean; timezone?: string }
export interface WeekEvent { routineId: string; botId: string; name: string; trigger: Routine["trigger"]; describe: string }
export interface WeekView { from: number; end: number; slots: WeekSlot[]; events: WeekEvent[]; cut: boolean }

const DAY = 86_400_000;
/** Monday 00:00 (browser time) of the week holding `t`. */
export function weekStart(t: number): number {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.getTime();
}
const addDays = (t: number, n: number) => { const d = new Date(t); d.setDate(d.getDate() + n); return d.getTime(); };

/** The routine the week asked to open, picked up by the list once its bot's settings show (BotSettings Routines). */
let focusRoutine: string | null = null;
export const takeFocusRoutine = (): string | null => { const id = focusRoutine; focusRoutine = null; return id; };

export type RoutineMode = "list" | "week";
/** « Liste » or « Semaine » in a bot's Routines tab; back to the list when the week opened a routine of another bot. */
export function useRoutineMode(botId: string): [RoutineMode, (m: RoutineMode) => void] {
  const [mode, setMode] = useState<RoutineMode>("list");
  useEffect(() => { if (focusRoutine) setMode("list"); }, [botId]);
  return [mode, setMode];
}
/** Once the list shows, the routine the week asked for is scrolled to and focused (no smooth scroll under reduced motion). */
export function useFocusRoutine(botId: string, ready: boolean, mode: RoutineMode) {
  useEffect(() => {
    if (!ready || mode !== "list" || !focusRoutine) return;
    const id = takeFocusRoutine();
    const frame = requestAnimationFrame(() => {
      const el = document.getElementById(`routine-${id}`);
      if (!el) return;
      el.scrollIntoView({ block: "center", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
      el.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [botId, ready, mode]);
}
export function RoutineModeSwitch({ mode, onChange }: { mode: RoutineMode; onChange: (m: RoutineMode) => void }) {
  const t = useT();
  return (
    <div className="routine-mode" role="group" aria-label={t("week.modes")}>
      {(["list", "week"] as const).map((m) => (
        <button key={m} type="button" className={`btn btn-small ${mode === m ? "is-on" : "btn-ghost"}`} aria-pressed={mode === m} onClick={() => onChange(m)}>
          <Icon name={m === "list" ? "menu" : "calendar"} size={13} /> {t(m === "list" ? "week.list" : "week.week")}
        </button>
      ))}
    </div>
  );
}

export function RoutineWeek({ onOpen, initial, now: fixedNow }: { onOpen: (botId: string, routineId: string) => void; /** Gallery: a fixed week, no server call. */ initial?: WeekView; now?: number }) {
  const t = useT();
  const bots = useStore((s) => s.bots);
  const now = fixedNow ?? Date.now();
  const [from, setFrom] = useState(() => initial?.from ?? weekStart(now));
  const [view, setView] = useState<WeekView | null>(initial ?? null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (initial) return;
    let dead = false;
    setView(null); setError(null);
    api<WeekView>("GET", `/routines/week?from=${from}&days=7`).then((v) => { if (!dead) setView(v); }, (e) => { if (!dead) setError(errText(e)); });
    return () => { dead = true; };
  }, [from, initial]);

  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(from, i)), [from]);
  const loc = intlLocale();
  const dayName = (d: number) => new Date(d).toLocaleDateString(loc, { weekday: "short", day: "numeric", month: "short" });
  const dayLong = (d: number) => new Date(d).toLocaleDateString(loc, { weekday: "long", day: "numeric", month: "long" });
  // A routine's time is shown in the routine's timezone (9 h Europe/Paris stays 9 h), with the zone named when
  // it is not the browser's — the grid hour follows it too (hard test 3).
  const browserTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const time = (s: WeekSlot) => { try { return new Date(s.at).toLocaleTimeString(loc, { hour: "2-digit", minute: "2-digit", ...(s.timezone ? { timeZone: s.timezone } : {}) }); } catch { return new Date(s.at).toLocaleTimeString(loc, { hour: "2-digit", minute: "2-digit" }); } };
  const hourOf = (s: WeekSlot) => { try { return Number(new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hourCycle: "h23", ...(s.timezone ? { timeZone: s.timezone } : {}) }).format(new Date(s.at))) % 24; } catch { return new Date(s.at).getHours(); } };
  const zoneLabel = (s: WeekSlot) => (s.timezone && s.timezone !== browserTz ? ` (${s.timezone})` : "");
  const range = `${new Date(from).toLocaleDateString(loc, { day: "numeric", month: "short" })} – ${new Date(addDays(from, 6)).toLocaleDateString(loc, { day: "numeric", month: "short", year: "numeric" })}`;
  const slots = view?.slots ?? [];
  const byDay = days.map((d, i) => slots.filter((s) => s.at >= d && s.at < (days[i + 1] ?? addDays(from, 7))));
  const hours = slots.length ? [...new Set(slots.map(hourOf))].sort((a, b) => a - b) : [];
  const today = weekStart(now) === from ? Math.floor((new Date(now).setHours(0, 0, 0, 0) - from) / DAY + 0.5) : -1;

  const chip = (s: WeekSlot, withTime: boolean) => {
    const b = bots[s.botId] as Bot | undefined;
    const name = b?.name ?? "?";
    return (
      <button key={`${s.routineId}-${s.at}`} type="button" className="week-chip" style={accentStyle(b?.color ?? "slate", b?.character?.customColor)}
        onClick={() => { focusRoutine = s.routineId; onOpen(s.botId, s.routineId); }}
        aria-label={t("week.open", { name: s.name, bot: name, time: `${dayLong(s.at)} ${time(s)}${zoneLabel(s)}` })}>
        <Avatar shape={b?.shape ?? "circle"} color={b?.color ?? "slate"} character={b?.character} name={name} size={18} />
        <span className="week-chip-text">
          <span className="week-chip-name">{s.name}</span>
          <span className="week-chip-meta">{s.night && <><Icon name="moon" size={11} /><span className="sr-only">{t("week.night")}</span> </>}{withTime ? `${time(s)}${zoneLabel(s)} · ` : ""}{name}</span>
        </span>
      </button>
    );
  };

  return (
    <div className="routine-week">
      <div className="week-nav">
        <button type="button" className="btn btn-small" onClick={() => setFrom(addDays(from, -7))} aria-label={t("week.prev")}><Icon name="arrowLeft" size={14} /></button>
        <p className="week-range" aria-live="polite">{range}</p>
        <button type="button" className="btn btn-small" onClick={() => setFrom(addDays(from, 7))} aria-label={t("week.next")}><Icon name="chevronRight" size={14} /></button>
        {weekStart(now) !== from && <button type="button" className="btn btn-small btn-ghost" onClick={() => setFrom(weekStart(now))}>{t("week.thisWeek")}</button>}
      </div>
      <ErrorNote onDismiss={() => setError(null)}>{error}</ErrorNote>
      {!view && !error && <Loading />}
      {view && (
        <>
          {!slots.length ? <p className="muted small week-empty">{t("week.empty")}</p> : (
            <>
              <div className="week-grid-wrap" role="region" aria-label={t("week.title", { range })} tabIndex={0}>
                <table className="week-grid">
                  <caption className="sr-only">{t("week.caption")}</caption>
                  <thead>
                    <tr><th scope="col" className="week-hour-head"><span className="sr-only">{t("week.hour")}</span></th>{days.map((d, i) => <th key={d} scope="col" className={i === today ? "is-today" : ""}>{dayName(d)}</th>)}</tr>
                  </thead>
                  <tbody>
                    {hours.map((h) => (
                      <tr key={h}>
                        <th scope="row" className="week-hour">{`${String(h).padStart(2, "0")}:00`}</th>
                        {byDay.map((list, i) => <td key={i} className={i === today ? "is-today" : ""}>{list.filter((s) => hourOf(s) === h).map((s) => chip(s, true))}</td>)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <ol className="week-days">
                {days.map((d, i) => (
                  <li key={d} className={i === today ? "is-today" : ""}>
                    <p className="week-day-name">{dayLong(d)}</p>
                    {byDay[i].length ? <div className="week-day-list">{byDay[i].map((s) => chip(s, true))}</div> : <p className="muted small">{t("week.nothing")}</p>}
                  </li>
                ))}
              </ol>
              {view.cut && <p className="muted small">{t("week.cut")}</p>}
            </>
          )}
          <section className="week-events" aria-labelledby="week-events-title">
            <p className="action-title" id="week-events-title">{t("week.events")}</p>
            {!view.events.length ? <p className="muted small">{t("week.eventsNone")}</p> : (
              <ul className="week-event-list">
                {view.events.map((e) => {
                  const b = bots[e.botId] as Bot | undefined;
                  return (
                    <li key={e.routineId}>
                      <button type="button" className="week-event" style={accentStyle(b?.color ?? "slate", b?.character?.customColor)} onClick={() => { focusRoutine = e.routineId; onOpen(e.botId, e.routineId); }}>
                        <Avatar shape={b?.shape ?? "circle"} color={b?.color ?? "slate"} character={b?.character} name={b?.name ?? "?"} size={22} />
                        <span className="week-chip-text">
                          <span className="week-chip-name">{e.name} <TriggerChip trigger={e.trigger} /></span>
                          <span className="week-chip-meta">{e.describe} · {b?.name ?? "?"}</span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  );
}
