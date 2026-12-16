/**
 * Social Studio — the page header of the X-Field set: Higgsfield mountains and light X behind the title (a still picture
 * first, then its 10 s loop fading in when loaded — never under reduced motion or Save-Data, paused off-screen or when
 * the tab is hidden), the title with its lavender pill, the actions, and the four stat cards from the real counts.
 */
import type { ReactNode } from "react";
import { useT } from "../../i18n";
import { useStore } from "../../store";
import { IconButton } from "../ui";
import { XIcon } from "./SocialBits";
import { KpiSpark } from "../OwnerOverview";
import { sparkPoints, useKpiHistory } from "../../lib/kpiHistory";
import type { Stats } from "./socialApi";

export function SocialHeader({ stats, actions, onStat, remoteEnabled = true }: { stats: Stats | null; actions: ReactNode; remoteEnabled?: boolean; onStat: (tab: "calendar" | "approvals" | "accounts" | "queue") => void }) {
  const t = useT();
  const cards = [
    { id: "calendar" as const, icon: "publish" as const, n: stats?.scheduled, label: t("social.stat.scheduled") },
    { id: "approvals" as const, icon: "approval" as const, n: stats?.awaiting, label: t("social.stat.awaiting"), warn: !!stats?.awaiting },
    { id: "accounts" as const, icon: "social" as const, n: stats?.accounts, label: t("social.stat.accounts"), warn: !!stats?.needsReauth },
    { id: "queue" as const, icon: "report" as const, n: stats?.publishedWeek, label: t("social.stat.week") },
  ];
  // The stat cards' daily history (lib/kpiHistory.ts): a 7-day curve once two days are recorded, as in the mockup.
  const history = useKpiHistory("social", Object.fromEntries(cards.map((c) => [c.id, c.n ?? null])));
  return (
    <>
      <header className="sx-hero">
        <div className="sx-hero-bg" aria-hidden="true" />
        <IconButton icon="menu" label={t("common.openMenu")} className="only-mobile sx-hero-menu" onClick={() => useStore.getState().setMobileNav(true)} />
        <div className="sx-hero-text">
          <div className="sx-hero-title">
            <h1 id="sx-title">Social Studio</h1>
            <span className="sx-pill">{t(remoteEnabled ? "social.pill" : "social.pill.local")}</span>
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
              {sparkPoints(history[c.id]) && <KpiSpark points={sparkPoints(history[c.id])!} tone={c.warn ? "warn" : "violet"} />}
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}
