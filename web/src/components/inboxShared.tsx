/**
 * The inbox's shared poll and its small entry-screen pieces (the sidebar row, the phone chat-header button): apart
 * from InboxView.tsx so the entry does not pull the whole « À valider » list (and its cards) into the first load.
 */
import { useCallback, useSyncExternalStore } from "react";
import { inboxSnapshot, refreshInbox, subscribeInbox } from "../lib/inboxAccount";
export type { InboxEntry } from "../lib/inboxAccount";
import { useT } from "../i18n";
import { useStore } from "../store";
import type { Card } from "../types";
import { Icon } from "./Icon";

/** One account-bound poll shared by the entry controls and full inbox. */
export function useInbox() {
  const accountId = useStore(s => s.user?.id ?? null);
  const read = useCallback(() => inboxSnapshot(accountId), [accountId]);
  const snapshot = useSyncExternalStore(subscribeInbox, read, read);
  const load = useCallback(() => refreshInbox(accountId), [accountId]);
  return { ...snapshot, load, accountId };
}

export function inboxTitle(card: Card): string {
  if (card.type === "approval" || card.type === "question") return card.type === "approval" ? card.title : card.question;
  if (card.type === "task") return card.approval?.title ?? card.question ?? card.title;
  if (card.type === "goal") return card.objective;
  if ("title" in card && typeof card.title === "string") return card.title;
  if ("name" in card && typeof card.name === "string") return card.name;
  if ("detail" in card && typeof card.detail === "string") return card.detail;
  return "";
}

/** The sidebar row « À valider », with the number of waiting cards. */
export function InboxNavRow({ collapsed }: { collapsed: boolean }) {
  const t = useT();
  const view = useStore((s) => s.view);
  const setView = useStore((s) => s.setView);
  const { items } = useInbox();
  const n = items?.length ?? 0;
  return (
    <button type="button" className={`nav-row ${view === "inbox" ? "is-active" : ""}`} onClick={() => setView("inbox")} aria-pressed={view === "inbox"}
      title={collapsed ? t("inbox.title") : undefined} aria-label={collapsed ? `${t("inbox.title")}${n ? `, ${t("inbox.waiting", { n })}` : ""}` : undefined}>
      <span className="nav-row-icon"><Icon name="bell" size={19} />{collapsed && n > 0 && <span className="dot dot-attention" />}</span>
      {!collapsed && <span className="nav-row-label">{t("inbox.title")}</span>}
      {!collapsed && n > 0 && <span className="count-badge is-attention" aria-label={t("inbox.waiting", { n })}>{n}</span>}
    </button>
  );
}

/** On a phone the sidebar is folded away: the chat's header shows « À valider » with its count while something waits. */
export function InboxHeadButton() {
  const t = useT();
  const { items } = useInbox();
  const n = items?.length ?? 0;
  if (!n) return null;
  return (
    <button type="button" className="inbox-head-btn only-mobile" onClick={() => useStore.getState().setView("inbox")} aria-label={`${t("inbox.title")}, ${t("inbox.waiting", { n })}`} title={t("inbox.title")}>
      <Icon name="bell" size={17} /><span className="count-badge">{n}</span>
    </button>
  );
}
