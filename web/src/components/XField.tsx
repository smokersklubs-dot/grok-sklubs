import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useStore } from "../store";
import { useT } from "../i18n";
import { useReducedMotion } from "../lib/useReducedMotion";
import { Icon, type IconName } from "./Icon";
import { PremiumXField } from "./PremiumXField";
import "../styles/xfield.css";
import "../styles/xfield-pages.css";

/**
 * The shared pieces of the « Premium Light X-Field » pages (docs/experience/XFIELD-PAGES.md, the owner's mockups): the
 * page with its Higgsfield header, the header (title, lavender pill badge, lead, actions), the stat cards, the white
 * section cards, the pastel pills, the 3D icons, and the small charts (sparkline, donut, meter) that animate in.
 * Every page uses these (never a per-page copy); colours are the tokens (styles/xfield.css). Motion — the cards' entrance,
 * the hover lift (≤ 2 px), the counters, bars and donut filling in — is off under prefers-reduced-motion.
 */

export type XTone = "violet" | "rose" | "mint" | "sun" | "sky" | "danger" | "neutral";

/** A page: the Higgsfield header behind, the whole page scrolls (header included), cards enter one after another. */
export function XPage({ className = "", labelledBy, children }: { className?: string; labelledBy: string; children: ReactNode }) {
  return (
    <section className={`main dest-page xf-page ${className}`} aria-labelledby={labelledBy}>
      <PremiumXField variant="page" />
      {children}
    </section>
  );
}

/** The header: the phone's menu, the title with its pill badge, the lead line, the actions, an aside (a date). */
export function XHeader({ titleId, title, badge, lead, actions, aside, back }: { titleId: string; title: string; badge?: string; lead?: ReactNode; actions?: ReactNode; aside?: ReactNode; back?: { label: string; run: () => void } }) {
  const t = useT();
  return (
    <header className="xf-head">
      <button type="button" className="icon-btn only-mobile" aria-label={t("common.openMenu")} onClick={() => useStore.getState().setMobileNav(true)}><Icon name="menu" size={18} /></button>
      {back && <button type="button" className="icon-btn xf-back" aria-label={back.label} title={back.label} onClick={back.run}><Icon name="arrowLeft" size={20} /></button>}
      <div className="xf-head-text">
        <h1 id={titleId}>{title}{badge && <span className="xf-badge">{badge}</span>}</h1>
        {lead && <p className="xf-lead">{lead}</p>}
      </div>
      {(actions || aside) && <div className="xf-head-actions">{aside}{actions}</div>}
    </header>
  );
}

/** Today's date as the mockups show it (« Jeu. 12 déc. »): a label, not a control. */
export function XDate() {
  const t = useT();
  const d = new Date();
  const text = d.toLocaleDateString(document.documentElement.lang || undefined, { weekday: "short", day: "numeric", month: "short" });
  return <span className="xf-date" title={t("xf.today")}><Icon name="calendar" size={16} /><span>{text.charAt(0).toUpperCase() + text.slice(1)}</span></span>;
}

/** A pastel pill: a state in a word and an icon (never a colour alone). */
export function XPill({ tone, icon, children, className = "" }: { tone: XTone; icon?: IconName; children: ReactNode; className?: string }) {
  return <span className={`xf-pill is-${tone} ${className}`}>{icon && <Icon name={icon} size={13} />}{children}</span>;
}

/** The pastel round tile of a stat or a section (a line icon on a soft fill). */
export function XTile({ icon, tone, size = 48 }: { icon: IconName; tone: XTone; size?: number }) {
  return <span className={`xf-tile is-${tone}`} style={{ "--xf-tile": `${size}px` } as CSSProperties} aria-hidden="true"><Icon name={icon} size={Math.round(size * 0.46)} /></span>;
}

/** The Higgsfield 3D icons (web/public/xfield/icons): tools, studios, collections, empty states. */
export const XICONS = ["layers", "doc", "archive", "workflow", "social", "design", "missions", "apps", "knowledge", "video", "trigger", "condition", "approval", "report", "developer", "game3d", "web", "slides", "image", "brand", "wallpaper", "publish"] as const;
export type XIconName = (typeof XICONS)[number];
export function X3dIcon({ name, size = 48, className = "" }: { name: XIconName; size?: number; className?: string }) {
  return <img className={`xf-3d ${className}`} src={`/xfield/icons/${name}-96.webp`} srcSet={`/xfield/icons/${name}-96.webp 1x, /xfield/icons/${name}-192.webp 2x`} width={size} height={size} alt="" loading="lazy" decoding="async" draggable={false} />;
}

/** A number that counts up to its value when it appears (at once under reduced motion). */
export function useCountUp(value: number, ms = 700): number {
  const reduced = useReducedMotion();
  const [shown, setShown] = useState(reduced ? value : 0);
  const from = useRef(0);
  useEffect(() => {
    if (reduced) { setShown(value); from.current = value; return; }
    const start = performance.now();
    const a = from.current;
    let raf = 0;
    const step = (now: number) => {
      const k = Math.min(1, (now - start) / ms);
      const v = Math.round(a + (value - a) * (1 - Math.pow(1 - k, 3)));
      setShown(v);
      if (k < 1) raf = requestAnimationFrame(step); else from.current = value;
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, ms, reduced]);
  return shown;
}

/** True one frame after mount: lets bars and rings animate from empty to their value (CSS transitions). */
export function useEntered(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => { const r = requestAnimationFrame(() => setOn(true)); return () => cancelAnimationFrame(r); }, []);
  return on;
}

/**
 * A stat card: the pastel tile, the label, the big number (counting up), a pill or a delta, a sparkline of the last
 * days. `onClick` makes the whole card a button (it opens what it counts). A `null` value is unknown (offline, an error):
 * it shows « — », never a made-up zero.
 */
export function XStat({ icon, tone, label, value, total, pill, spark, onClick, index = 0, layout = "label-first", compact = false }: {
  compact?: boolean; icon: IconName; tone: XTone; label: string; value: number | null; total?: number; pill?: ReactNode; spark?: number[]; onClick?: () => void; index?: number; layout?: "label-first" | "value-first";
}) {
  const n = useCountUp(value ?? 0);
  const known = value !== null;
  const body = (
    <>
      <XTile icon={icon} tone={tone} size={compact ? 42 : 52} />
      <span className={`xf-stat-text is-${layout}`}>
        <span className="xf-stat-label">{label}</span>
        <span className="xf-stat-row">
          <span className="xf-stat-n" aria-hidden="true">{known ? n : "—"}{known && total !== undefined && <span className="xf-stat-total"> / {total}</span>}</span>
          <span className="sr-only">{!known ? "—" : total !== undefined ? `${value} / ${total}` : value}</span>
          {pill}
        </span>
      </span>
      {spark && spark.some((v) => v > 0) && <Sparkline values={spark} tone={tone} />}
    </>
  );
  const style = { "--i": index } as CSSProperties;
  return onClick
    ? <button type="button" className={`xf-card xf-stat is-${tone} is-link${compact ? " is-compact" : ""}`} style={style} onClick={onClick}>{body}</button>
    : <div className={`xf-card xf-stat is-${tone}${compact ? " is-compact" : ""}`} style={style}>{body}</div>;
}

/** A section card: icon, title, count, a link on the right, then its content. */
export function XCard({ id, icon, x3d, tone = "violet", title, count, more, extra, className = "", index = 0, children, sub }: {
  id: string; icon?: IconName; x3d?: XIconName; tone?: XTone; title: string; count?: number; more?: { label: string; run: () => void }; extra?: ReactNode; className?: string; index?: number; children: ReactNode; sub?: ReactNode;
}) {
  return (
    <section className={`xf-card xf-section ${className}`} aria-labelledby={`xf-${id}`} style={{ "--i": index } as CSSProperties} data-xf-section={id}>
      <header className="xf-section-head">
        <h2 id={`xf-${id}`}>
          {x3d ? <X3dIcon name={x3d} size={30} /> : icon && <span className={`xf-section-icon is-${tone}`} aria-hidden="true"><Icon name={icon} size={22} /></span>}
          <span>{title}</span>
          {count !== undefined && count > 0 && <span className="xf-count">{count}</span>}
        </h2>
        {extra}
        {more && <button type="button" className="xf-more" onClick={more.run}>{more.label}<Icon name="chevronRight" size={15} /></button>}
      </header>
      {sub && <p className="xf-section-sub">{sub}</p>}
      {children}
    </section>
  );
}

/** A small line chart of a few values (the last days), drawn in SVG; decorative (the number says it). */
export function Sparkline({ values, tone }: { values: number[]; tone: XTone }) {
  const id = useId();
  const max = Math.max(1, ...values);
  const w = 80, h = 30;
  const pts = values.map((v, i) => [(i / Math.max(1, values.length - 1)) * w, h - 3 - (v / max) * (h - 8)] as const);
  const d = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join(" ");
  return (
    <svg className={`xf-spark is-${tone}`} viewBox={`0 0 ${w} ${h}`} width={w} height={h} aria-hidden="true" focusable="false">
      <defs><linearGradient id={`g${id}`} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="currentColor" stopOpacity="0.28" /><stop offset="1" stopColor="currentColor" stopOpacity="0" /></linearGradient></defs>
      <path d={`${d} L${w} ${h} L0 ${h} Z`} fill={`url(#g${id})`} />
      <path className="xf-spark-line" d={d} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" pathLength={1} />
    </svg>
  );
}

/** A ring of a few parts (Vue d'ensemble), each part in its tone, the total in the middle; the parts grow in. */
export function Donut({ parts, total, label, size = 128 }: { parts: { value: number; tone: XTone }[]; total: number; label: string; size?: number }) {
  const on = useEntered();
  const n = useCountUp(total);
  const r = 42, c = 2 * Math.PI * r;
  const sum = parts.reduce((a, p) => a + p.value, 0);
  let acc = 0;
  return (
    <div className="xf-donut" style={{ width: size, height: size }}>
      <svg viewBox="0 0 100 100" width={size} height={size} aria-hidden="true" focusable="false">
        <circle cx="50" cy="50" r={r} className="xf-donut-track" />
        {sum > 0 && parts.map((p, i) => {
          const len = (p.value / sum) * c;
          const el = <circle key={i} cx="50" cy="50" r={r} className={`xf-donut-part is-${p.tone}`} strokeDasharray={`${on ? Math.max(0, len - (parts.filter((x) => x.value).length > 1 ? 1.5 : 0)) : 0} ${c}`} strokeDashoffset={-acc} />;
          acc += len;
          return el;
        })}
      </svg>
      <span className="xf-donut-center"><span className="xf-donut-n">{n}</span><span className="xf-donut-label">{label}</span></span>
    </div>
  );
}

/** A horizontal bar (a share), filled from empty when it appears; `segments` stacks several tones. */
export function XMeter({ value, max = 100, tone = "violet", segments, label }: { value?: number; max?: number; tone?: XTone; segments?: { value: number; tone: XTone }[]; label: string }) {
  const on = useEntered();
  const parts = segments ?? [{ value: value ?? 0, tone }];
  const total = segments ? Math.max(max, parts.reduce((a, p) => a + p.value, 0)) : max;
  const now = segments ? parts[0].value : value ?? 0;
  return (
    <span className="xf-meter" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={total} aria-valuenow={now}>
      {parts.map((p, i) => <span key={i} className={`xf-meter-fill is-${p.tone}`} style={{ inlineSize: on && total > 0 ? `${(p.value / total) * 100}%` : "0%" }} />)}
    </span>
  );
}
