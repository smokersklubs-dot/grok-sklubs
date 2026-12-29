/**
 * Social Studio — the calendar, at the centre of the studio: day, week (hour by hour) or month. A click on an empty slot
 * opens the composer at that time; a post or an undated draft can be dragged onto a slot (week/day: that hour; month:
 * same time of day, 10:00 for an undated draft). Moving is an edit like any other, so an approval it had is revoked and
 * the owner is told. Without a mouse: every slot has a « + » button, and a post opens in the composer to change its time.
 */
import { useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { intlLocale, useT } from "../../i18n";
import { Icon } from "../Icon";
import { postDisplay } from "./deliveryState";
import { deviceZone, zonedTimeToIso } from "./planningTime";
import { NetworkLogo, StatusPill } from "./SocialBits";
import { weekday, type BestSlots } from "./bestSlots";
import type { Account, Campaign, NetworkInfo, Post } from "./socialApi";

export const POST_DRAG = "text/x-social-post";
const HOURS = Array.from({ length: 24 }, (_, h) => h);
const startOfWeek = (d: Date) => { const x = new Date(d); x.setHours(0, 0, 0, 0); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; };
const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
const pad = (n: number) => String(n).padStart(2, "0");
const at = (day: Date, hour: number, minute = 0): Date | null => {
  const d = new Date(day); d.setHours(hour, minute, 0, 0);
  const start = new Date(day); start.setHours(0,0,0,0);
  const end = new Date(day); end.setHours(23,59,59,0);
  if(start.getTimezoneOffset() === end.getTimezoneOffset() && d.getHours() === hour && d.getMinutes() === minute)return d;
  const result=zonedTimeToIso(`${day.getFullYear()}-${pad(day.getMonth()+1)}-${pad(day.getDate())}T${pad(hour)}:${pad(minute)}`,deviceZone());
  return result.kind === "ok" && result.iso ? new Date(result.iso) : null;
};
type Mode = "day" | "week" | "month";

export function SocialCalendar({ posts: allPosts, campaigns, accounts, networks, best, onOpen, onMove, onNew }: {
  posts: Post[]; campaigns: Campaign[]; accounts: Account[]; networks: NetworkInfo[]; best: BestSlots;
  onOpen: (p: Post) => void; onMove: (p: Post, to: Date) => void; onNew: (when: Date) => void;
}) {
  const t = useT();
  const loc = intlLocale();
  const [mode, setMode] = useState<Mode>(() => (typeof window !== "undefined" && window.matchMedia?.("(max-width: 720px)").matches ? "day" : "week"));
  const [anchor, setAnchor] = useState(() => new Date());
  const [over, setOver] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  // Channel filter: the accounts shown; a post stays visible while one of its accounts is shown (or it has none yet).
  const [hidden, setHidden] = useState<string[]>([]);
  const channels = accounts.filter((a) => a.status !== "revoked");
  const posts = hidden.length ? allPosts.filter((p) => !p.deliveries.length || p.deliveries.some((d) => !hidden.includes(d.accountId))) : allPosts;
  const isBest = (d: Date, h: number) => best.slots.some((s) => s.day === weekday(d) && s.hour === h);
  const days = useMemo(() => {
    if (mode === "day") { const d = new Date(anchor); d.setHours(0, 0, 0, 0); return [d]; }
    if (mode === "week") { const s = startOfWeek(anchor); return Array.from({ length: 7 }, (_, i) => { const d = new Date(s); d.setDate(s.getDate() + i); return d; }); }
    const s = startOfWeek(new Date(anchor.getFullYear(), anchor.getMonth(), 1));
    return Array.from({ length: 42 }, (_, i) => { const d = new Date(s); d.setDate(s.getDate() + i); return d; });
  }, [mode, anchor]);
  // Open the hour grid on the working day (08:00), not at midnight.
  useEffect(() => { if (mode !== "month" && scroller.current) scroller.current.scrollTop = 8 * 56; }, [mode]);
  const planned = posts.filter((p) => p.scheduledAt);
  const now = new Date();
  const move = (dir: number) => { const d = new Date(anchor); if (mode === "day") d.setDate(d.getDate() + dir); else if (mode === "week") d.setDate(d.getDate() + 7 * dir); else d.setMonth(d.getMonth() + dir); setAnchor(d); };
  const title = mode === "day" ? anchor.toLocaleDateString(loc, { weekday: "long", day: "numeric", month: "long", year: "numeric" })
    : mode === "week" ? `${days[0].toLocaleDateString(loc, { day: "numeric", month: "short" })} – ${days[6].toLocaleDateString(loc, { day: "numeric", month: "short", year: "numeric" })}`
    : anchor.toLocaleDateString(loc, { month: "long", year: "numeric" });
  const colorOf = (p: Post) => campaigns.find((c) => c.id === p.campaignId)?.color;
  const dropOn = (e: DragEvent, to: (p: Post) => Date | null) => {
    e.preventDefault(); setOver(null);
    const p = allPosts.find((x) => x.id === e.dataTransfer.getData(POST_DRAG));
    if (!p) return;
    const target = to(p);
    if (target && (!p.scheduledAt || new Date(p.scheduledAt).getTime() !== target.getTime())) onMove(p, target);
  };
  const dragProps = (key: string, to: (p: Post) => Date | null) => ({
    onDragOver: (e: DragEvent) => { e.preventDefault(); e.dataTransfer.dropEffect = "move"; setOver(key); },
    onDragLeave: () => setOver((o) => (o === key ? null : o)),
    onDrop: (e: DragEvent) => dropOn(e, to),
  });
  const chip = (p: Post, compact: boolean) => (
    <button key={p.id} type="button" draggable={p.status !== "published" && p.status !== "publishing"}
      className={`sx-cal-post is-${postDisplay(p)}${colorOf(p) ? ` sx-camp-${colorOf(p)}` : ""}`}
      onDragStart={(e) => { e.stopPropagation(); e.dataTransfer.setData(POST_DRAG, p.id); e.dataTransfer.effectAllowed = "move"; }}
      onClick={(e) => { e.stopPropagation(); onOpen(p); }}>
      <span className="sx-cal-time">{new Date(p.scheduledAt!).toLocaleTimeString(loc, { hour: "2-digit", minute: "2-digit" })}</span>
      <span className="sx-cal-logos">{[...new Set(p.deliveries.map((x) => x.network))].slice(0, 4).map((n) => n && <NetworkLogo key={n} id={n} size={16} />)}</span>
      <span className="sx-cal-title">{p.title || p.text || t("social.drafts.untitled")}</span>
      {!compact && <StatusPill status={postDisplay(p)} />}
    </button>
  );
  const dayLabel = (d: Date) => d.toLocaleDateString(loc, { weekday: "long", day: "numeric", month: "long" });

  return (
    <section className="home-section sx-cal" aria-labelledby="sx-cal-title">
      <div className="sx-cal-head">
        <div className="sx-cal-nav">
          <button type="button" className="btn btn-small" onClick={() => setAnchor(new Date())}>{t("social.cal.today")}</button>
          <button type="button" className="btn btn-small btn-ghost sx-icon-btn" onClick={() => move(-1)} aria-label={t("social.cal.prev")}><Icon name="arrowLeft" size={15} /></button>
          <button type="button" className="btn btn-small btn-ghost sx-icon-btn" onClick={() => move(1)} aria-label={t("social.cal.next")}><Icon name="chevronRight" size={15} /></button>
          <h2 id="sx-cal-title" className="sx-cal-heading">{title}</h2>
        </div>
        <div className="sx-cal-tools">
        {channels.length > 0 && (
          <div className="sx-cal-channels" role="group" aria-label={t("social.cal.channels")}>
            {channels.map((a) => {
              const on = !hidden.includes(a.id);
              const label = `${networks.find((n) => n.id === a.network)?.label ?? a.network} · ${a.displayName || a.handle}`;
              return (
                <button key={a.id} type="button" className={`sx-cal-channel${on ? " is-on" : ""}`} aria-pressed={on} title={label} aria-label={label}
                  onClick={() => setHidden((l) => on ? [...l, a.id] : l.filter((x) => x !== a.id))}>
                  <NetworkLogo id={a.network} size={30} />
                </button>
              );
            })}
            {hidden.length > 0 && <button type="button" className="btn btn-small btn-ghost" onClick={() => setHidden([])}>{t("social.cal.allChannels")}</button>}
          </div>
        )}
        <div className="segmented" role="group" aria-label={t("social.cal.view")}>
          {(["day", "week", "month"] as const).map((m) => (
            <button key={m} type="button" className={mode === m ? "is-active" : ""} aria-pressed={mode === m} onClick={() => setMode(m)}>{t(`social.cal.${m}`)}</button>
          ))}
        </div>
        </div>
      </div>
      <p className="dest-note sx-cal-hint"><Icon name="info" size={14} />{t("social.cal.slotHint")} · {t("social.cal.deviceZone", {zone:deviceZone()})}</p>
      <p className="dest-note sx-cal-best">
        <span className="sx-best-swatch" aria-hidden="true" />
        {best.enough ? (best.slots.length ? t("social.cal.bestOn", { n: best.measured }) : t("social.cal.bestFlat", { n: best.measured }))
          : t("social.cal.bestNotYet", { n: best.measured, min: 5 })}
      </p>
      {mode === "day" && (
        <div className="sx-cal-strip" role="group" aria-label={t("social.cal.week")}>
          {Array.from({ length: 7 }, (_, i) => { const s = startOfWeek(anchor); const d = new Date(s); d.setDate(s.getDate() + i); return d; }).map((d) => {
            const n = planned.filter((p) => sameDay(new Date(p.scheduledAt!), d)).length;
            const cur = sameDay(d, anchor);
            return (
              <button key={d.toDateString()} type="button" className={`sx-cal-strip-day${cur ? " is-current" : ""}${sameDay(d, now) ? " is-today" : ""}`} aria-pressed={cur}
                aria-label={`${dayLabel(d)}${n ? ` · ${t("social.cal.postsCount", { n })}` : ""}`} onClick={() => setAnchor(d)}>
                <span className="sx-cal-wd">{d.toLocaleDateString(loc, { weekday: "narrow" })}</span>
                <span className="sx-cal-strip-n">{d.getDate()}</span>
                <span className={`sx-cal-strip-dot${n ? " is-on" : ""}`} aria-hidden="true" />
              </button>
            );
          })}
        </div>
      )}

      {mode === "month" ? (
        <div className="sx-cal-grid is-month">
          {days.slice(0, 7).map((d) => <div key={"h" + d.getDay()} className="sx-cal-dow" aria-hidden="true">{d.toLocaleDateString(loc, { weekday: "short" })}</div>)}
          {days.map((d) => {
            const key = d.toDateString();
            const items = planned.filter((p) => sameDay(new Date(p.scheduledAt!), d)).sort((a, b) => a.scheduledAt!.localeCompare(b.scheduledAt!));
            const out = d.getMonth() !== anchor.getMonth();
            return (
              <div key={key} role="group" aria-label={dayLabel(d)} className={`sx-cal-day${sameDay(d, now) ? " is-today" : ""}${out ? " is-out" : ""}${over === key ? " is-over" : ""}`}
                {...dragProps(key, (p) => { const f = p.scheduledAt ? new Date(p.scheduledAt) : null; return at(d, f ? f.getHours() : 10, f ? f.getMinutes() : 0); })}>
                <div className="sx-cal-date">
                  <span>{d.getDate()}</span>
                  <button type="button" className="sx-cal-add" onClick={() => {const target=at(d,10);if(target)onNew(target);}} aria-label={t("social.cal.addOn", { date: d.toLocaleDateString(loc, { day: "numeric", month: "long" }) })}><Icon name="plus" size={13} /></button>
                </div>
                {items.slice(0, 4).map((p) => chip(p, true))}
                {items.length > 4 && <button type="button" className="sx-cal-more" onClick={() => { setAnchor(d); setMode("day"); }}>{t("social.cal.more", { n: items.length - 4 })}</button>}
              </div>
            );
          })}
        </div>
      ) : (
        <div className={`sx-cal-hours is-${mode}`} style={{ ["--sx-cols" as string]: days.length }}>
          <div className="sx-cal-hours-head">
            <span className="sx-cal-gutter" aria-hidden="true" />
            {days.map((d) => (
              <button key={d.toDateString()} type="button" className={`sx-cal-colhead${sameDay(d, now) ? " is-today" : ""}`} onClick={() => { setAnchor(d); setMode("day"); }} aria-label={dayLabel(d)}>
                <span className="sx-cal-wd">{d.toLocaleDateString(loc, { weekday: "short" })}</span><span className="sx-cal-dn">{d.getDate()}</span>
              </button>
            ))}
          </div>
          <div className="sx-cal-hours-body" ref={scroller}>
            {HOURS.map((h) => (
              <div key={h} className="sx-cal-hour-row">
                <span className="sx-cal-gutter">{new Date(Date.UTC(2027,0,15,h)).toLocaleTimeString(loc, {hour:"2-digit",minute:"2-digit",timeZone:"UTC"})}</span>
                {days.map((d) => {
                  const slot = at(d, h);
                  const key = `${d.toDateString()}-${h}`;
                  const items = planned.filter((p) => { const s = new Date(p.scheduledAt!); return sameDay(s, d) && s.getHours() === h; }).sort((a, b) => a.scheduledAt!.localeCompare(b.scheduledAt!));
                  const past = !slot || slot.getTime() + 3600_000 <= now.getTime();
                  const slotLabel=new Date(Date.UTC(2027,0,15,h)).toLocaleTimeString(loc,{hour:"2-digit",minute:"2-digit",timeZone:"UTC"});
                  const isNow = sameDay(d, now) && now.getHours() === h;
                  return (
                    <div key={key} role="group" aria-label={`${dayLabel(d)}, ${slotLabel}${!past && isBest(d, h) ? ` · ${t("social.cal.bestSlot")}` : ""}`}
                      className={`sx-cal-slot${past ? " is-past" : ""}${isNow ? " is-now" : ""}${!past && isBest(d, h) ? " is-best" : ""}${over === key ? " is-over" : ""}`}
                      onClick={() => { if (!past && slot) onNew(slot); }}
                      {...(slot ? dragProps(key, (p) => { const f = p.scheduledAt ? new Date(p.scheduledAt) : null; return at(d, h, f && f.getHours() === h ? f.getMinutes() : 0); }) : {})}>
                      {items.map((p) => chip(p, mode === "week"))}
                      {!past && slot && <button type="button" className="sx-cal-slot-add" onClick={(e) => { e.stopPropagation(); onNew(slot); }}
                        aria-label={t("social.cal.addAt", { date: dayLabel(d), time: slotLabel })}><Icon name="plus" size={13} /></button>}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
