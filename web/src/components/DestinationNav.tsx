import { useState, type ReactNode } from "react";
import { tn, useT, type Key } from "../i18n";
import { useStore } from "../store";
import { useAnnouncements } from "../lib/announcements";
import { DEFAULT_VIEW, DESTINATION_ICON, DESTINATION_OF, DESTINATIONS, PHONE_BAR, PHONE_MORE, PRODUCTION, tabsFor, type Destination, type View } from "../lib/destinations";
import { initials } from "../lib/format";
import { setPaused } from "./Pause";
import { useInbox } from "./inboxShared";
import { Icon } from "./Icon";
import { IconButton, Modal, modKey } from "./ui";
import { NOTHING_OPEN } from "../lib/destinations";
import { useWorkRoute } from "../lib/workRoute";
import { historicalForNative, nativeForHistorical } from "../lib/legacyDestinationBridge";

/**
 * The navigation of the seven destinations (lib/destinations.ts, docs/experience/MISE-EN-OEUVRE.md): the sidebar's list
 * (a rail of icons when folded or on a tablet), the tabs inside a destination (Accueil: Synthèse, Décisions, Pilotage,
 * Journée…), the page header of the new screens, and on a phone the bottom bar with the main four and the « Plus »
 * sheet for the rest, Réglages and the account. Real links of the app: each is a button that shows its screen, the
 * current one marked with aria-current="page"; clicking the current one again does nothing (it no longer flips back to
 * the chat).
 */

/** Open a destination: its default screen; Conversations opens the last conversation. */
export function openDestination(dest: Destination): void {
  const s = useStore.getState();
  if (dest === "conversations") {
    const id = s.selectedId && s.bots[s.selectedId] ? s.selectedId : Object.values(s.bots).find((b) => b.primary)?.id ?? Object.keys(s.bots)[0];
    if (id) s.selectBot(id); else s.setView("chat");
    return;
  }
  // Missions, Créations, Agents, Applications and Connaissances open on their list (what was open there is closed).
  if (dest === "missions" || dest === "creations" || dest === "agents" || dest === "apps" || dest === "knowledge") useWorkRoute.setState(NOTHING_OPEN);
  const legacy = historicalForNative(s.view);
  if (!legacy || DESTINATION_OF[legacy] !== dest) s.setView(nativeForHistorical(DEFAULT_VIEW[dest]));
}

/** The counts shown on the destinations: decisions and incidents waiting (Accueil), tasks waiting for an answer (Missions). */
function useBadges(): Partial<Record<Destination, { n: number; label: string }>> {
  const needs = useStore((s) => s.today?.needs.length ?? 0);
  const waiting = useStore((s) => s.tasks?.filter((x) => x.state === "needs_input").length ?? 0);
  return {
    ...(needs ? { home: { n: needs, label: tn("sidebar.todayNeeds", needs) } } : {}),
    ...(waiting ? { missions: { n: waiting, label: tn("sidebar.tasksWaiting", waiting) } } : {}),
  };
}

export function DestinationNav({ collapsed }: { collapsed: boolean }) {
  const t = useT();
  const view = useStore((s) => historicalForNative(s.view));
  const current = view ? DESTINATION_OF[view] : null;
  const badges = useBadges();
  const row = (d: Destination) => {
    const badge = badges[d];
    const label = t(`dest.${d}` as Key);
    return (
      <li key={d}>
        <button type="button" className={`nav-row dest-row ${current === d ? "is-active" : ""}`} data-dest={d} aria-current={current === d ? "page" : undefined}
          onClick={() => openDestination(d)} title={collapsed ? label : undefined} aria-label={collapsed ? `${label}${badge ? `, ${badge.label}` : ""}` : undefined}>
          <span className="nav-row-icon"><Icon name={DESTINATION_ICON[d]} size={19} />{collapsed && badge && <span className="dot dot-attention" />}</span>
          {!collapsed && <span className="nav-row-label">{label}</span>}
          {!collapsed && badge && <span className="count-badge is-attention" role="img" aria-label={badge.label}>{badge.n}</span>}
        </button>
      </li>
    );
  };
  // The native studios (Automatisations, Social Studio) sit apart, under « Production ».
  return (
    <>
      <ul className={`dest-nav ${collapsed ? "is-rail" : ""}`} aria-label={t("dest.nav")}>
        {DESTINATIONS.filter((d) => !PRODUCTION.includes(d)).map(row)}
      </ul>
      {!collapsed && <h2 className="sidebar-heading dest-group-heading">{t("dest.production")}</h2>}
      <ul className={`dest-nav dest-group ${collapsed ? "is-rail" : ""}`} aria-label={t("dest.production")}>
        {PRODUCTION.map(row)}
      </ul>
    </>
  );
}

/** Whether a sub-screen is this person's: Surveillance (the server's watchers), Annonces (their authors). */
function useAllowed(): (v: View) => boolean {
  const sentinel = useStore((s) => s.sentinel);
  const author = useAnnouncements((s) => !!s.state?.canAuthor);
  return (v) => (v === "surveillance" ? sentinel : v === "announcements" ? author : true);
}

/** The tabs of a destination with several screens (Accueil). Nothing for a destination with one screen. */
export function DestinationTabs() {
  const t = useT();
  const view = useStore((s) => historicalForNative(s.view));
  const allowed = useAllowed();
  const { items } = useInbox();
  const dest = view ? DESTINATION_OF[view] : null;
  const tabs = dest ? tabsFor(dest, allowed) : [];
  // A mission's or a création's page has its own way back to the list: no tabs above it.
  const detail = useWorkRoute((w) => (view === "missions" && !!w.mission) || (view === "creations" && !!w.creation));
  if (detail || !dest) return null;
  if (tabs.length < 2) return null;
  return (
    <nav className="dest-tabs" aria-label={t(`dest.${dest}` as Key)}>
      {tabs.map((v) => (
        <button key={v} type="button" className={`dest-tab ${view === v ? "is-active" : ""}`} aria-current={view === v ? "page" : undefined}
          onClick={() => { if (view !== v) useStore.getState().setView(nativeForHistorical(v)); }}>
          {t(`dest.tab.${v}` as Key)}
          {v === "inbox" && !!items?.length && <span className="count-badge is-attention" role="img" aria-label={t("inbox.waiting", { n: items.length })}>{items.length}</span>}
        </button>
      ))}
    </nav>
  );
}

/** The header of the destinations' own pages: the phone's menu button, the title (display face), a lead line, actions. */
export function DestinationHeader({ titleId, title, lead, highlight, actions, badge }: { titleId: string; title: string; lead?: string; highlight?: boolean; actions?: ReactNode; badge?: string }) {
  const t = useT();
  return (
    <header className="dest-head">
      <IconButton icon="menu" label={t("common.openMenu")} className="only-mobile" onClick={() => useStore.getState().setMobileNav(true)} />
      <div className="dest-head-text">
        <h1 id={titleId} className={highlight ? "grad-text" : undefined}>{title}{badge&&<span className="owner-badge">{badge}</span>}</h1>
        {lead && <p className="dest-lead">{lead}</p>}
      </div>
      {actions && <div className="dest-head-actions">{actions}</div>}
    </header>
  );
}

/** The phone's bottom bar: Accueil, Conversations, Missions, Agents, and « Plus ». Hidden from 721 px (shell.css). */
export function PhoneBar() {
  const t = useT();
  const view = useStore((s) => historicalForNative(s.view));
  const current = view ? DESTINATION_OF[view] : null;
  const badges = useBadges();
  const [more, setMore] = useState(false);
  const inMore = current !== null && PHONE_MORE.includes(current);
  // Inside a conversation the phone shows the conversation alone (its header leads back to the list).
  if (view === "chat") return null;
  return (
    <>
      <nav className="phone-bar" aria-label={t("dest.nav")}>
        {PHONE_BAR.map((d) => {
          const badge = badges[d];
          return (
            <button key={d} type="button" className={`phone-bar-item ${current === d ? "is-active" : ""}`} data-dest={d} aria-current={current === d ? "page" : undefined} onClick={() => openDestination(d)}>
              <span className="phone-bar-icon"><Icon name={DESTINATION_ICON[d]} size={21} />{badge && <span className="phone-bar-badge" role="img" aria-label={badge.label}>{badge.n > 9 ? "9+" : badge.n}</span>}</span>
              <span className="phone-bar-label">{t(d === "conversations" ? "dest.phone.conversations" : (`dest.${d}` as Key))}</span>
            </button>
          );
        })}
        <button type="button" className={`phone-bar-item ${inMore ? "is-active" : ""}`} aria-haspopup="dialog" aria-expanded={more} aria-current={inMore ? "page" : undefined} onClick={() => setMore(true)} data-dest="more">
          <span className="phone-bar-icon"><Icon name="more" size={21} /></span>
          <span className="phone-bar-label">{t("dest.more")}</span>
        </button>
      </nav>
      {more && <PlusSheet onClose={() => setMore(false)} />}
    </>
  );
}

/** « Plus »: the other destinations, then the utilities (search, Réglages, apps, pause, account). */
export function PlusSheet({ onClose }: { onClose: () => void }) {
  const t = useT();
  const view = useStore((s) => historicalForNative(s.view));
  const user = useStore((s) => s.user);
  const pausedAll = useStore((s) => !!s.pauses.all);
  const canMakeVideo = useStore((st) => Object.values(st.bots).some((b) => b.kind === "agent" && !b.access));
  const s = useStore.getState();
  const go = (run: () => void) => { onClose(); run(); };
  return (
    <Modal title={t("dest.moreTitle")} onClose={onClose} size="sm" className="plus-sheet">
      <div className="plus-sheet-body">
        <ul className="plus-grid" aria-label={t("dest.otherSpaces")}>
          {PHONE_MORE.map((d) => (
            <li key={d}>
              <button type="button" className={`plus-tile ${(view ? DESTINATION_OF[view] : null) === d ? "is-active" : ""}`} aria-current={(view ? DESTINATION_OF[view] : null) === d ? "page" : undefined} data-dest={d} onClick={() => go(() => openDestination(d))}>
                <span className="plus-tile-icon"><Icon name={DESTINATION_ICON[d]} size={22} /></span>
                <span>{t(`dest.${d}` as Key)}</span>
              </button>
            </li>
          ))}
        </ul>
        <h3 className="plus-heading">{t("dest.utilities")}</h3>
        <ul className="plus-list">
          <li><button type="button" className="menu-item" data-tool="video-studio" disabled={!canMakeVideo} onClick={() => go(() => s.openModal({ kind: "videoStudio" }))}><Icon name="play" size={17} /><span className="menu-item-label">{t("studio.videoStudio")}</span></button></li>
          <li><button type="button" className="menu-item" onClick={() => go(() => s.openModal({ kind: "search" }))}><Icon name="search" size={17} /><span className="menu-item-label">{t("palette.open")}</span><kbd>{modKey}K</kbd></button></li>
          <li><button type="button" className="menu-item" onClick={() => go(() => s.openAppSettings())}><Icon name="settings" size={17} /><span className="menu-item-label">{t("sidebar.settings")}</span></button></li>
          <li><button type="button" className="menu-item" onClick={() => go(() => s.openModal({ kind: "connectors" }))}><Icon name="plug" size={17} /><span className="menu-item-label">{t("sidebar.connectApps")}</span></button></li>
          <li>{pausedAll
            ? <button type="button" className="menu-item" onClick={() => go(() => void setPaused({ kind: "all" }, false))}><Icon name="play" size={17} /><span className="menu-item-label">{t("pause.resumeAll")}</span></button>
            : <button type="button" className="menu-item" onClick={() => go(() => void setPaused({ kind: "all" }, true))}><Icon name="pause" size={17} /><span className="menu-item-label">{t("pause.pauseAll")}</span></button>}</li>
        </ul>
        {user && (
          <div className="plus-account">
            <span className="initials">{initials(user.name || user.email)}</span>
            <span className="plus-account-text"><span className="truncate">{user.name || user.email}</span>{user.name && <span className="muted small truncate">{user.email}</span>}</span>
            <button type="button" className="btn btn-small btn-ghost-danger" onClick={() => go(() => void s.logout())}><Icon name="logout" size={15} />{t("sidebar.logout")}</button>
          </div>
        )}
      </div>
    </Modal>
  );
}
