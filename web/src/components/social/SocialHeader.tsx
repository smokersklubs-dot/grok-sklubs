/**
 * Social Studio — the page header of the X-Field set: Higgsfield mountains and light X behind the title (a still picture
 * first, then its 10 s loop fading in when loaded — never under reduced motion or Save-Data, paused off-screen or when
 * the tab is hidden), the title with its lavender pill, the actions, and the four stat cards from the real counts.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useT } from "../../i18n";
import { useStore } from "../../store";
import { IconButton } from "../ui";
import { XIcon } from "./SocialBits";
import type { Stats } from "./socialApi";

function useDarkTheme(): boolean {
  const read = () => document.documentElement.dataset.theme === "dark";
  const [dark, setDark] = useState(read);
  useEffect(() => {
    const mo = new MutationObserver(() => setDark(read()));
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => mo.disconnect();
  }, []);
  return dark;
}

function HeroLoop({ dark }: { dark: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [ready, setReady] = useState(false);
  const [allowed] = useState(() => {
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const save = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
    return !reduce && !save;
  });
  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    let visible = true;
    const sync = () => { if (visible && !document.hidden) void v.play().catch(() => {}); else v.pause(); };
    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; sync(); });
    io.observe(v);
    document.addEventListener("visibilitychange", sync);
    return () => { io.disconnect(); document.removeEventListener("visibilitychange", sync); };
  }, [allowed, dark]);
  if (!allowed) return null;
  const base = `/xfield/xfield-${dark ? "dark" : "light"}-loop`;
  return (
    <video key={base} ref={ref} className={`sx-hero-loop${ready ? " is-ready" : ""}`} muted playsInline loop autoPlay preload="none" aria-hidden="true" tabIndex={-1} onCanPlay={() => setReady(true)}>
      <source src={`${base}.webm`} type="video/webm" />
      <source src={`${base}.mp4`} type="video/mp4" />
    </video>
  );
}

export function SocialHeader({ stats, actions, onStat }: { stats: Stats | null; actions: ReactNode; onStat: (tab: "calendar" | "approvals" | "accounts" | "queue") => void }) {
  const t = useT();
  const dark = useDarkTheme();
  const cards = [
    { id: "calendar" as const, icon: "publish" as const, n: stats?.scheduled, label: t("social.stat.scheduled") },
    { id: "approvals" as const, icon: "approval" as const, n: stats?.awaiting, label: t("social.stat.awaiting"), warn: !!stats?.awaiting },
    { id: "accounts" as const, icon: "social" as const, n: stats?.accounts, label: t("social.stat.accounts"), warn: !!stats?.needsReauth },
    { id: "queue" as const, icon: "report" as const, n: stats?.publishedWeek, label: t("social.stat.week") },
  ];
  return (
    <>
      <header className="sx-hero">
        <div className="sx-hero-bg" aria-hidden="true"><HeroLoop dark={dark} /></div>
        <IconButton icon="menu" label={t("common.openMenu")} className="only-mobile sx-hero-menu" onClick={() => useStore.getState().setMobileNav(true)} />
        <div className="sx-hero-text">
          <div className="sx-hero-title">
            <h1 id="sx-title">Social Studio</h1>
            <span className="sx-pill">{t("social.pill")}</span>
          </div>
          <p className="sx-lead">{t("social.lead")}</p>
        </div>
        <div className="sx-hero-actions">{actions}</div>
      </header>
      <ul className="sx-stats" aria-label={t("social.stats")}>
        {cards.map((c) => (
          <li key={c.id}>
            <button type="button" className={`sx-stat${c.warn ? " is-warn" : ""}`} onClick={() => onStat(c.id)}>
              <XIcon name={c.icon} size={44} />
              <span className="sx-stat-n">{c.n ?? "–"}</span>
              <span className="sx-stat-label">{c.label}</span>
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}
