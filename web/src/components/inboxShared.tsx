/**
 * The inbox's shared poll and its small entry-screen pieces (the sidebar row, the phone chat-header button): apart
 * from InboxView.tsx so the entry does not pull the whole « À valider » list (and its cards) into the first load.
 */
import { useCallback, useEffect, useState } from "react";
import { api, errText } from "../api";
import { useT } from "../i18n";
import { useStore } from "../store";
import type { Card } from "../types";
import { Icon } from "./Icon";

export interface InboxEntry { botId: string; botName: string; seq: number; thread: number; createdAt: number; card: Card; kind: "approval" | "question" | "other" }
type Item = InboxEntry;
type Tab = "all" | "approval" | "question" | "other";

/**
 * One poll for every place that shows the list or its count (sidebar row, chat header on a phone, the list itself):
 * every 20 s, when the window comes back, and after each answer.
 */
let shared: { items: Item[] | null; error: string | null } = { items: null, error: null };
const listeners = new Set<() => void>();
let timer: number | null = null;
async function refresh() {
  try { shared = { items: (await api<{ items: Item[] }>("GET", "/inbox")).items, error: null }; } catch (e) { shared = { ...shared, error: errText(e) }; }
  for (const l of listeners) l();
}
const onFocus = () => void refresh();
function subscribe(l: () => void) {
  listeners.add(l);
  if (listeners.size === 1) { void refresh(); timer = window.setInterval(() => void refresh(), 20_000); window.addEventListener("focus", onFocus); }
  return () => {
    listeners.delete(l);
    if (!listeners.size) { if (timer !== null) window.clearInterval(timer); timer = null; window.removeEventListener("focus", onFocus); }
  };
}

/** The inbox's items, shared by every component that shows them. */
export function useInbox() {
  const [, setTick] = useState(0);
  useEffect(() => subscribe(() => setTick((n) => n + 1)), []);
  const load = useCallback(() => refresh(), []);
  return { items: shared.items, error: shared.error, load };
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
