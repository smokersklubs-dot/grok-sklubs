/**
 * Social Studio — the calendar: week or month, every post at its time with its networks and state. A post can be dragged
 * to another day (same time of day); that is an edit like any other, so an approval it had is revoked and the owner is
 * told. Without a mouse: open the post and change its time in the composer.
 */
import { useMemo, useState, type DragEvent } from "react";
import { intlLocale, useT } from "../../i18n";
import { Icon } from "../Icon";
import { NetworkLogo, StatusPill } from "./SocialBits";
import type { Campaign, Post } from "./socialApi";

const startOfWeek = (d: Date) => { const x = new Date(d); x.setHours(0, 0, 0, 0); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; };
const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

export function SocialCalendar({ posts, campaigns, onOpen, onMove, onNew }: {
  posts: Post[]; campaigns: Campaign[]; onOpen: (p: Post) => void; onMove: (p: Post, day: Date) => void; onNew: (day: Date) => void;
}) {
  const t = useT();
  const loc = intlLocale();
  const [mode, setMode] = useState<"week" | "month">("week");
  const [anchor, setAnchor] = useState(() => new Date());
  const [over, setOver] = useState<string | null>(null);
  const days = useMemo(() => {
    if (mode === "week") { const s = startOfWeek(anchor); return Array.from({ length: 7 }, (_, i) => { const d = new Date(s); d.setDate(s.getDate() + i); return d; }); }
    const first = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
    const s = startOfWeek(first);
    return Array.from({ length: 42 }, (_, i) => { const d = new Date(s); d.setDate(s.getDate() + i); return d; });
  }, [mode, anchor]);
  const planned = posts.filter((p) => p.scheduledAt);
  const today = new Date();
  const move = (dir: number) => { const d = new Date(anchor); if (mode === "week") d.setDate(d.getDate() + 7 * dir); else d.setMonth(d.getMonth() + dir); setAnchor(d); };
  const title = mode === "week"
    ? `${days[0].toLocaleDateString(loc, { day: "numeric", month: "short" })} – ${days[6].toLocaleDateString(loc, { day: "numeric", month: "short", year: "numeric" })}`
    : anchor.toLocaleDateString(loc, { month: "long", year: "numeric" });
  const colorOf = (p: Post) => campaigns.find((c) => c.id === p.campaignId)?.color;
  const drop = (e: DragEvent, day: Date) => {
    e.preventDefault(); setOver(null);
    const id = e.dataTransfer.getData("text/x-social-post");
    const p = posts.find((x) => x.id === id);
    if (p && !sameDay(new Date(p.scheduledAt!), day)) onMove(p, day);
  };
  const unplanned = posts.filter((p) => !p.scheduledAt && p.status === "draft").length;

  return (
    <section className="home-section sx-cal" aria-labelledby="sx-cal-title">
      <div className="home-section-head">
        <h2 id="sx-cal-title"><Icon name="calendar" size={18} />{title}</h2>
        <div className="sx-cal-tools">
          <div className="segmented" role="group" aria-label={t("social.cal.view")}>
            <button type="button" className={mode === "week" ? "is-active" : ""} aria-pressed={mode === "week"} onClick={() => setMode("week")}>{t("social.cal.week")}</button>
            <button type="button" className={mode === "month" ? "is-active" : ""} aria-pressed={mode === "month"} onClick={() => setMode("month")}>{t("social.cal.month")}</button>
          </div>
          <button type="button" className="btn btn-small btn-ghost" onClick={() => move(-1)} aria-label={t("social.cal.prev")}><Icon name="arrowLeft" size={15} /></button>
          <button type="button" className="btn btn-small" onClick={() => setAnchor(new Date())}>{t("social.cal.today")}</button>
          <button type="button" className="btn btn-small btn-ghost" onClick={() => move(1)} aria-label={t("social.cal.next")}><Icon name="chevronRight" size={15} /></button>
        </div>
      </div>
      <p className="dest-note"><Icon name="info" size={14} />{t("social.cal.dragHint")}{unplanned ? ` · ${t("social.cal.unplanned", { n: unplanned })}` : ""}</p>
      <div className={`sx-cal-grid is-${mode}`}>
        {days.slice(0, 7).map((d) => <div key={"h" + d.getDay()} className="sx-cal-dow" aria-hidden="true">{d.toLocaleDateString(loc, { weekday: "short" })}</div>)}
        {days.map((d) => {
          const key = d.toDateString();
          const items = planned.filter((p) => sameDay(new Date(p.scheduledAt!), d)).sort((a, b) => a.scheduledAt!.localeCompare(b.scheduledAt!));
          const out = mode === "month" && d.getMonth() !== anchor.getMonth();
          return (
            <div key={key} role="group" aria-label={d.toLocaleDateString(loc, { weekday: "long", day: "numeric", month: "long" })} className={`sx-cal-day${sameDay(d, today) ? " is-today" : ""}${out ? " is-out" : ""}${over === key ? " is-over" : ""}`}
              onDragOver={(e) => { e.preventDefault(); setOver(key); }} onDragLeave={() => setOver((o) => (o === key ? null : o))} onDrop={(e) => drop(e, d)}>
              <div className="sx-cal-date">
                <span><span className="sx-cal-wd">{d.toLocaleDateString(loc, { weekday: "short" })}</span>{d.getDate()}</span>
                <button type="button" className="sx-cal-add" onClick={() => onNew(d)} aria-label={t("social.cal.addOn", { date: d.toLocaleDateString(loc, { day: "numeric", month: "long" }) })}><Icon name="plus" size={13} /></button>
              </div>
              {items.map((p) => (
                <button key={p.id} type="button" draggable={p.status !== "published" && p.status !== "publishing"} className={`sx-cal-post is-${p.status}${colorOf(p) ? ` sx-camp-${colorOf(p)}` : ""}`}
                  onDragStart={(e) => { e.dataTransfer.setData("text/x-social-post", p.id); e.dataTransfer.effectAllowed = "move"; }} onClick={() => onOpen(p)}>
                  <span className="sx-cal-time">{new Date(p.scheduledAt!).toLocaleTimeString(loc, { hour: "2-digit", minute: "2-digit" })}</span>
                  <span className="sx-cal-logos">{[...new Set(p.deliveries.map((x) => x.network))].slice(0, 4).map((n) => n && <NetworkLogo key={n} id={n} size={16} />)}</span>
                  <span className="sx-cal-title">{p.title || p.text}</span>
                  {mode === "week" && <StatusPill status={p.status} />}
                </button>
              ))}
            </div>
          );
        })}
      </div>
    </section>
  );
}
