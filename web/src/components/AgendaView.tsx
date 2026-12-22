import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { api, errText } from "../api";
import { intlLocale, tn, useT, type Key } from "../i18n";
import { useStore } from "../store";
import { relTime } from "../lib/format";
import { useContinuity } from "./Continuity";
import { OwnerEmpty, OwnerKpis, OwnerPanel } from "./OwnerOverview";
import { BotAvatar } from "./Avatar";
import { DestinationHeader } from "./DestinationNav";
import { Icon } from "./Icon";
import { ErrorNote, Modal, useTick } from "./ui";
import "./Agenda.css";

/**
 * The agenda of Missions (owner's mockup « Agenda — semaine », Claude Design, after the Higgsfield composition of the
 * other screens): the week of the tracked tasks' slots and due dates (taskplan.ts), what the bots planned and what the
 * owner fixed, and « Mes disponibilités » (availability.ts) that the bots read before planning. Times are the
 * browser's local time; the availability is saved with the browser's time zone.
 */
type Planned = { id: string; bot: string; title: string; state: string; due: number | null; start: number | null; end: number | null; ownerPlanned: boolean; rev: number; updated: number };
type Day = null | "off" | [number, number];
type Avail = { days: Day[]; tz: string; updatedAt: number | null; recent: { task: string; title: string; bot: string; at: number; start: number | null }[] };

const DAY = 86_400_000, HOUR = 3_600_000, ROW = 34;
const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
const mondayOf = (t: number) => { const d = new Date(t); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.getTime(); };
const addDays = (t: number, n: number) => { const d = new Date(t); d.setDate(d.getDate() + n); return d.getTime(); };
const hm = (m: number) => `${Math.floor(m / 60)} h${m % 60 ? String(m % 60).padStart(2, "0") : ""}`;
const span = (a: number, b: number) => {
  const m = (t: number) => { const d = new Date(t); return d.getHours() * 60 + d.getMinutes(); };
  const x = m(a), y = m(b) || 1440;
  return x % 60 || y % 60 ? `${hm(x)}–${hm(y)}` : `${x / 60}–${y / 60} h`; // compact: « 18–20 h »
};
const browserZone = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"; } catch { return "UTC"; } };

export function AgendaView() {
  const t = useT();
  const bots = useStore((s) => s.bots);
  const tasks = useStore((s) => s.tasks);
  const ctx = useContinuity();
  const now = useTick(60_000);
  const [week, setWeek] = useState(() => mondayOf(Date.now()));
  const [avail, setAvail] = useState<Avail | null>(null);
  const [availError, setAvailError] = useState("");
  const [availTick, setAvailTick] = useState(0);
  const [editing, setEditing] = useState<Planned | "new" | null>(null);
  const [editDays, setEditDays] = useState(false);

  useEffect(() => {
    if (!ctx.account) return;
    const c = new AbortController();
    api<Avail>("GET", "/continuity/availability", undefined, c.signal, ctx.account).then((a) => { setAvail(a); setAvailError(""); }, (e) => { if (!c.signal.aborted) setAvailError(errText(e)); });
    return () => c.abort();
  }, [ctx.account, tasks, availTick]);

  const items = ((ctx.data?.items ?? []) as unknown as Planned[]).filter((i) => i.state !== "done");
  const end = addDays(week, 7);
  const days = Array.from({ length: 7 }, (_, i) => addDays(week, i));
  const slots = items.filter((i) => i.start !== null && i.end !== null && i.end > week && i.start < end);
  const dues = items.filter((i) => i.due !== null && i.due >= week && i.due < end);
  const off = avail?.days.map((d) => d === "off") ?? Array(7).fill(false);
  const { from, to } = useMemo(() => {
    let a = 8, b = 22;
    for (const s of slots) { const st = new Date(s.start!), en = new Date(s.end!); a = Math.min(a, st.getHours()); b = Math.max(b, en.getDate() !== st.getDate() ? 24 : en.getHours() + (en.getMinutes() ? 1 : 0)); }
    for (const d of dues) { const h = new Date(d.due!).getHours(); a = Math.min(a, h); b = Math.max(b, h + 1); }
    return { from: a, to: Math.min(24, Math.max(b, a + 1)) };
  }, [slots, dues]);
  const hours = Array.from({ length: to - from + 2 }, (_, i) => from + i); // one row past the last hour, as in the mockup
  const fmtDay = new Intl.DateTimeFormat(intlLocale(), { weekday: "short", day: "numeric" });
  const fmtRange = new Intl.DateTimeFormat(intlLocale(), { day: "numeric", month: "short" });
  const known = !!ctx.data;
  const offCount = off.filter(Boolean).length;
  const top = (t0: number, day: number) => ((t0 - addDays(week, day)) / HOUR - from) * ROW;
  const dayIndex = (t0: number) => days.findIndex((d, i) => t0 >= d && t0 < (days[i + 1] ?? end));

  return (
    <section className="main dest-page work-view agenda-view" aria-labelledby="agenda-title">
      <DestinationHeader titleId="agenda-title" title={t("agenda.title")} badge={t("agenda.week")} lead={t("agenda.lead")} actions={<>
        <div className="agenda-weeknav" role="group" aria-label={t("agenda.week")}>
          <button type="button" aria-label={t("agenda.prev")} onClick={() => setWeek(addDays(week, -7))}><Icon name="arrowLeft" size={16} /></button>
          <button type="button" className="agenda-weeknav-label" onClick={() => setWeek(mondayOf(Date.now()))} title={t("agenda.today")}>{fmtRange.format(week)} – {fmtRange.format(addDays(week, 6))}<Icon name="chevronDown" size={12} /></button>
          <button type="button" aria-label={t("agenda.next")} onClick={() => setWeek(addDays(week, 7))}><Icon name="arrowLeft" size={16} className="agenda-flip" /></button>
        </div>
        <button type="button" className="btn btn-small btn-accent" disabled={!items.length} onClick={() => setEditing("new")}><Icon name="plus" size={15} />{t("agenda.newSlot")}</button>
      </>} />
      <div className="dest-body agenda-grid">
        <OwnerKpis page="agenda" items={[
          { icon: "bolt", tone: "violet", label: t("agenda.kpi.slots"), value: known ? slots.length : null },
          { icon: "alert", tone: "warn", label: t("agenda.kpi.due"), value: known ? dues.length : null },
          { icon: "check", tone: "ok", label: t("agenda.kpi.mine"), value: known ? slots.filter((s) => s.ownerPlanned).length : null },
          { icon: "calendar", tone: "neutral", label: t("agenda.kpi.off"), value: avail ? offCount : null },
        ]} />
        <div className="agenda-main">
          {ctx.error && <ErrorNote>{ctx.error}</ErrorNote>}
          <div className="agenda-cal home-section" style={{ "--agenda-rows": hours.length - 1 } as CSSProperties}>
            <div className="agenda-days" aria-hidden="true"><span />{days.map((d, i) => <span key={i} className={mondayOf(now) === week && (new Date(now).getDay() + 6) % 7 === i ? "is-today" : undefined}>{fmtDay.format(d)}</span>)}</div>
            <div className="agenda-body">
              <div className="agenda-hours" aria-hidden="true">{hours.slice(0, -1).map((h) => <span key={h}>{h} h</span>)}</div>
              <div className="agenda-cols">
                {days.map((d, i) => (
                  <div key={i} className={"agenda-col" + (off[i] ? " is-off" : "")} role="group" aria-label={fmtDay.format(d)}>
                    {off[i] && <span className="agenda-off-tag" style={{ top: Math.max(0, (hours.length - 2) * ROW / 2) }}>{t("agenda.unavailable")}</span>}
                    {slots.filter((s) => dayIndex(s.start!) === i).map((s) => {
                      const y = Math.max(0, top(s.start!, i)), h = Math.max(ROW - 4, Math.min(top(s.end!, i), (hours.length - 1) * ROW) - y - 4);
                      const bot = bots[s.bot];
                      return (
                        <button key={s.id} type="button" className={"agenda-ev" + (s.ownerPlanned ? " is-mine" : "")} style={{ top: y + 2, height: h }} onClick={() => setEditing(s)} title={s.title}>
                          <span className="agenda-ev-row">{s.ownerPlanned ? <Icon name="lock" size={13} /> : bot && <BotAvatar bot={bot} size={18} />}<span className="agenda-ev-time">{span(s.start!, s.end!)}</span></span>
                          <strong className="agenda-ev-title">{s.title}</strong>
                          {s.ownerPlanned && <span className="agenda-ev-tag">{t("agenda.mine")}</span>}
                        </button>
                      );
                    })}
                    {dues.filter((x) => dayIndex(x.due!) === i).map((x) => (
                      <span key={"d" + x.id} className="agenda-due" style={{ top: Math.max(0, top(x.due!, i)) + 2 }} title={x.title}><Icon name="marker" size={12} /><span className="agenda-due-title">{x.title}</span></span>
                    ))}
                  </div>
                ))}
              </div>
            </div>
            {known && !slots.length && !dues.length && <p className="agenda-empty muted small">{t("agenda.empty")}</p>}
          </div>
        </div>
        <aside className="agenda-side">
          <OwnerPanel title={t("agenda.availability")} icon="calendar" action={<button type="button" className="link" onClick={() => setEditDays(true)}>{t("agenda.edit")}</button>}>
            {availError ? <ErrorNote>{availError}</ErrorNote> : avail ? <ul className="agenda-avail">{DAYS.map((d, i) => {
              const v = avail.days[i];
              return <li key={d}><span>{t(("agenda.day." + d) as Key)}</span><span className={"agenda-ck" + (v === "off" ? " is-off" : v ? " is-on" : "")}>{v === "off" ? <Icon name="close" size={11} /> : v ? <Icon name="check" size={11} /> : null}</span><span>{v === "off" ? t("agenda.unavailable") : v ? `${hm(v[0])} – ${hm(v[1])}` : t("agenda.notGiven")}</span></li>;
            })}</ul> : <OwnerEmpty unknown />}
          </OwnerPanel>
          <OwnerPanel title={t("agenda.lastReplan")} icon="refresh">
            {avail?.recent.length ? <Replan recent={avail.recent} now={now} /> : <p className="muted small">{t("agenda.noReplan")}</p>}
          </OwnerPanel>
          <OwnerPanel title={t("ownerUI.deadlines")} icon="calendar">
            {known ? items.filter((i) => i.due !== null && i.due >= now - DAY).sort((a, b) => a.due! - b.due!).slice(0, 3).map((i) => {
              const d = new Date(i.due!), bot = bots[i.bot];
              return <div key={i.id} className="owner-note-row agenda-due-row"><strong className="owner-deadline-date">{d.getDate()}<small>{new Intl.DateTimeFormat(intlLocale(), { month: "short" }).format(d)}</small></strong><span><strong>{i.title}</strong><small className="agenda-who">{bot && <BotAvatar bot={bot} size={16} />}{bot?.name ?? ""}</small></span></div>;
            }) : <OwnerEmpty unknown />}
            {known && !items.some((i) => i.due !== null && i.due >= now - DAY) && <OwnerEmpty />}
          </OwnerPanel>
        </aside>
      </div>
      {editing && <SlotDialog task={editing === "new" ? null : editing} items={items} week={week} save={ctx.save} onClose={() => setEditing(null)} />}
      {editDays && avail && <AvailabilityDialog avail={avail} account={ctx.account} onClose={(saved) => { setEditDays(false); if (saved) setAvailTick((v) => v + 1); }} />}
    </section>
  );
}

function Replan({ recent, now }: { recent: Avail["recent"]; now: number }) {
  const t = useT();
  const bots = useStore((s) => s.bots);
  const last = recent[0];
  const batch = recent.filter((r) => r.bot === last.bot && last.at - r.at < 15 * 60_000);
  const titles = [...new Set(batch.map((r) => r.title))];
  const bot = bots[last.bot];
  return (
    <div className="agenda-replan">
      {bot && <BotAvatar bot={bot} size={44} />}
      <div>
        <p>{tn("agenda.replanText", titles.length, { name: bot?.name ?? "" })}</p>
        <ul>{titles.slice(0, 3).map((x) => <li key={x}>{x}</li>)}</ul>
        <small className="muted">{relTime(last.at, now)}</small>
      </div>
    </div>
  );
}

const toLocalInput = (ms: number) => { const d = new Date(ms - new Date(ms).getTimezoneOffset() * 60_000); return d.toISOString().slice(0, 16); };

/** The owner places or moves a task's slot, or removes it: from then on the bots leave that plan as it is. */
function SlotDialog({ task, items, week, save, onClose }: { task: Planned | null; items: Planned[]; week: number; save: (path: string, b: object) => Promise<void>; onClose: () => void }) {
  const t = useT();
  const [id, setId] = useState(task?.id ?? items[0]?.id ?? "");
  const cur = items.find((i) => i.id === id);
  const base = task?.start ?? addDays(week, 0) + 18 * HOUR;
  const [start, setStart] = useState(toLocalInput(base));
  const [end, setEnd] = useState(toLocalInput(task?.end ?? base + 2 * HOUR));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function send(remove: boolean) {
    if (!cur) return;
    const s = remove ? null : new Date(start).getTime(), e = remove ? null : new Date(end).getTime();
    if (!remove && (!Number.isFinite(s) || !Number.isFinite(e) || e! <= s!)) return setError(t("agenda.slotInvalid"));
    setBusy(true); setError("");
    try { await save("tasks/" + cur.id, { action: "slot", rev: cur.rev, updated: cur.updated, start: s, end: e }); onClose(); }
    catch (err) { setError(errText(err)); } finally { setBusy(false); }
  }
  return (
    <Modal title={task ? t("agenda.moveSlot") : t("agenda.newSlot")} onClose={onClose} size="sm">
      <form className="modal-body agenda-form" onSubmit={(e) => { e.preventDefault(); void send(false); }}>
        {!task && <label>{t("agenda.task")}<select value={id} onChange={(e) => setId(e.target.value)}>{items.map((i) => <option key={i.id} value={i.id}>{i.title}</option>)}</select></label>}
        {task && <p className="agenda-form-title"><strong>{task.title}</strong></p>}
        <label>{t("agenda.start")}<input type="datetime-local" value={start} onChange={(e) => setStart(e.target.value)} required /></label>
        <label>{t("agenda.end")}<input type="datetime-local" value={end} onChange={(e) => setEnd(e.target.value)} required /></label>
        <p className="muted small">{t("agenda.lockNote")}</p>
        {error && <ErrorNote>{error}</ErrorNote>}
        <div className="agenda-form-actions">
          {task?.start != null && <button type="button" className="btn btn-small btn-ghost" disabled={busy} onClick={() => void send(true)}>{t("agenda.removeSlot")}</button>}
          <button type="submit" className="btn btn-small btn-accent" disabled={busy || !cur}>{t("common.save")}</button>
        </div>
      </form>
    </Modal>
  );
}

const toClock = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const fromClock = (v: string) => { const [h, m] = v.split(":").map(Number); return h * 60 + m; };

/** « Mes disponibilités »: for each day, available from … to …, unavailable, or not given. */
function AvailabilityDialog({ avail, account, onClose }: { avail: Avail; account: string | undefined; onClose: (saved: boolean) => void }) {
  const t = useT();
  const [days, setDays] = useState<Day[]>(avail.days);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (i: number, d: Day) => setDays((ds) => ds.map((x, j) => (j === i ? d : x)));
  async function submit() {
    for (const d of days) if (Array.isArray(d) && d[1] <= d[0]) return setError(t("agenda.slotInvalid"));
    setBusy(true); setError("");
    try { await api("PUT", "/continuity/availability", { days, tz: browserZone() }, undefined, account); onClose(true); }
    catch (e) { setError(errText(e)); } finally { setBusy(false); }
  }
  return (
    <Modal title={t("agenda.availability")} onClose={() => onClose(false)} size="md">
      <form className="modal-body agenda-form" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <p className="muted small">{t("agenda.availabilityLead")}</p>
        {DAYS.map((d, i) => {
          const v = days[i], mode = v === "off" ? "off" : v ? "on" : "unset";
          return (
            <div key={d} className="agenda-avail-edit">
              <span>{t(("agenda.day." + d) as Key)}</span>
              <select aria-label={t(("agenda.day." + d) as Key)} value={mode} onChange={(e) => set(i, e.target.value === "off" ? "off" : e.target.value === "on" ? [18 * 60, 22 * 60] : null)}>
                <option value="on">{t("agenda.available")}</option>
                <option value="off">{t("agenda.unavailable")}</option>
                <option value="unset">{t("agenda.notGiven")}</option>
              </select>
              {Array.isArray(v) && <>
                <input type="time" aria-label={t("agenda.start")} value={toClock(v[0])} onChange={(e) => e.target.value && set(i, [fromClock(e.target.value), v[1]])} />
                <input type="time" aria-label={t("agenda.end")} value={toClock(Math.min(v[1], 1439))} onChange={(e) => e.target.value && set(i, [v[0], fromClock(e.target.value)])} />
              </>}
            </div>
          );
        })}
        {error && <ErrorNote>{error}</ErrorNote>}
        <div className="agenda-form-actions"><button type="submit" className="btn btn-small btn-accent" disabled={busy}>{t("common.save")}</button></div>
      </form>
    </Modal>
  );
}
