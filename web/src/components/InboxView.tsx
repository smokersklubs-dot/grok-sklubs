import { useCallback, useEffect, useState, type KeyboardEvent } from "react";
import { api, enc, errText } from "../api";
import { useT } from "../i18n";
import { simpleQuestion, waitingApproval } from "../lib/cardKeys";
import { useStore } from "../store";
import type { Card } from "../types";
import { CardKeyHint, useCardKeys } from "./CardKeys";
import { Icon } from "./Icon";
import { BotAvatar } from "./Avatar";
import { relTime } from "../lib/format";
import { CardCountdown } from "./TurnCards";
import { DestinationHeader } from "./DestinationNav";
import { OwnerKpis, OwnerPanel } from "./OwnerOverview";
import { HomeTabs } from "./HomeView";
import "./OwnerPages.css";

/**
 * « À valider » (backlog A-FAIRE L139; server inboxroutes.ts): every card that waits for you, across all your bots, newest
 * first, in tabs (all / approvals / questions / other). Answered right here, with the same routes as in the chat:
 * an approval (or a background task's approval) with Refuser / Autoriser une fois, a simple question with its choices;
 * anything richer (an edited draft, a two-factor code, several questions, a screen to take over) opens the chat at that
 * card. Keys (lib/cardKeys.ts): Entrée allows once — never what cannot be undone or a payment —, Échap refuses or skips,
 * 1…9 picks a choice, ↑ / ↓ move from one card to the next. Cards that lapse show their countdown.
 */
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

/** One waiting card of the list, answered in place when it is simple enough. */
function InboxItem({ i, onDone }: { i: Item; onDone: () => Promise<void> }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const c = i.card;
  const bot = useStore((s) => s.bots[i.botId]);
  const approval = waitingApproval(c);
  // An editable draft or an action that cannot be undone is answered in the chat, where the whole card shows.
  const quick = !!approval && !(c.type === "approval" && (c.draft || c.irreversible)) && !approval.irreversible;
  const options = simpleQuestion(c);
  const send = async (call: () => Promise<unknown>) => {
    setBusy(true); setFailed(null);
    try { await call(); await onDone(); } catch (e) { setFailed(errText(e)); } finally { setBusy(false); }
  };
  const decide = (decision: "allow" | "deny") => approval && send(() => api("POST", `/approvals/${encodeURIComponent(approval.approvalId)}`, { decision }));
  const answer = (index: number) => options && send(() => api("POST", `/bots/${enc(i.botId)}/cards/${i.seq}/answer`, { answer: options[index] }));
  const skip = () => send(() => api("POST", `/bots/${enc(i.botId)}/cards/${i.seq}/dismiss`));
  const open = () => { const s = useStore.getState(); s.selectBot(i.botId); if (i.thread) s.openThreadPanel(i.botId, i.thread); };
  const keys = useCardKeys(c, { accept: quick ? () => void decide("allow") : undefined, refuse: quick ? () => void decide("deny") : options ? () => void skip() : undefined, option: (n) => void answer(n) }, { disabled: busy || (!quick && !options), label: `${i.botName} · ${inboxTitle(c) || t("inbox.untitled")}` });
  // Pixel Close V1 (mockups-claude-design/08-decisions.png): the agent at the left, the question and its choices in the
  // middle, the answers stacked at the right. Same routes and rules as before (drafts and irreversible actions: in the chat).
  return (
    <li className="inbox-item card is-pixel" data-inbox-item tabIndex={0} {...keys}>
      <span className="inbox-who">{bot ? <BotAvatar bot={bot} size={40} /> : <Icon name="user" size={22} />}<span className="inbox-bot">{i.botName}</span></span>
      <div className="inbox-body">
        <p className="card-title inbox-item-title">{inboxTitle(c) || t("inbox.untitled")}</p>
        <p className="inbox-item-head muted">{t("inbox.asked", { when: relTime(i.createdAt) })} · {t(`inbox.kind.${i.kind}`)}</p>
        {approval?.irreversible && <p className="approval-irreversible"><Icon name="alert" size={14} /><span><strong>{t("approval.irreversible")}</strong></span></p>}
        {c.type === "approval" && <CardCountdown until={c.expiresAt ?? (c.parked ? undefined : c.parksAt)} parks={!c.expiresAt} />}
        {"expiresAt" in c && c.type !== "approval" && typeof c.expiresAt === "number" && <CardCountdown until={c.expiresAt} />}
        {options && (
          <div className="inbox-chips" role="group" aria-label={inboxTitle(c) || t("inbox.untitled")}>
            {options.map((opt, n) => (
              <button key={n} type="button" className="inbox-chip" disabled={busy} onClick={() => void answer(n)} aria-keyshortcuts={n < 9 ? String(n + 1) : undefined}>
                <span className="inbox-chip-dot" aria-hidden="true" />{opt}
              </button>
            ))}
          </div>
        )}
        {failed && <p className="card-error" role="alert">{failed}</p>}
      </div>
      <div className="inbox-side">
        {quick && (
          <>
            <button type="button" className="btn btn-small btn-primary" disabled={busy} onClick={() => void decide("allow")} aria-label={t("inbox.allow", { title: inboxTitle(c) })}><Icon name="check" size={14} />{t("inbox.allowShort")}</button>
            <button type="button" className="btn btn-small" disabled={busy} onClick={() => void decide("deny")} aria-label={t("inbox.deny", { title: inboxTitle(c) })}><Icon name="close" size={14} />{t("approval.deny")}</button>
          </>
        )}
        {options && <button type="button" className="btn btn-small" disabled={busy} onClick={() => void skip()} aria-label={t("question.skip")}><Icon name="close" size={14} />{t("inbox.skipShort")}</button>}
        <button type="button" className={"btn btn-small" + (quick || options ? " btn-ghost" : "")} onClick={open}>{t(quick || options ? "inbox.openShort" : "inbox.open")}</button>
      </div>
      {(quick || options) && <CardKeyHint card={c} disabled={busy} />}
    </li>
  );
}

/** ↑ / ↓ from one card of the list to the next (the focus stays in the list). */
function moveFocus(e: KeyboardEvent<HTMLUListElement>) {
  if ((e.key !== "ArrowDown" && e.key !== "ArrowUp") || e.altKey || e.ctrlKey || e.metaKey) return;
  const all = [...e.currentTarget.querySelectorAll<HTMLElement>("[data-inbox-item]")];
  const at = all.findIndex((el) => el === document.activeElement || el.contains(document.activeElement));
  const next = all[at < 0 ? 0 : Math.min(all.length - 1, Math.max(0, at + (e.key === "ArrowDown" ? 1 : -1)))];
  if (!next) return;
  e.preventDefault();
  next.focus();
}

export function InboxView() {
  const t = useT();
  const { items, error, load } = useInbox();
  const [tab, setTab] = useState<Tab>("all");
  const list = (items ?? []).filter((i) => tab === "all" || i.kind === tab);
  const count = (k: Tab) => (items ?? []).filter((i) => k === "all" || i.kind === k).length;
  return (
    <section className="main dest-page work-view inbox-view" aria-labelledby="inbox-title">
      <div className="inbox-home-tabs"><HomeTabs current="inbox" menu={false} /></div>
      <DestinationHeader titleId="inbox-title" title={t("dest.tab.inbox")} badge={t("inbox.title")} lead={t("inbox.lead")} />
      <div className="dest-body">
      <OwnerKpis page="decisions" items={[
        { icon: "hand", label: t("inbox.title"), value: items ? count("all") : null, tone: "warn", onClick: () => setTab("all") },
        { icon: "check", label: t("inbox.tab.approval"), value: items ? count("approval") : null, tone: "ok", onClick: () => setTab("approval") },
        { icon: "help", label: t("inbox.tab.question"), value: items ? count("question") : null, tone: "violet", onClick: () => setTab("question") },
        { icon: "more", label: t("inbox.tab.other"), value: items ? count("other") : null, tone: "neutral", onClick: () => setTab("other") },
      ]} />
      <div className="segmented inbox-tabs" role="group" aria-label={t("inbox.filterLabel")}>
        {(["all", "approval", "question", "other"] as Tab[]).map((k) => (
          <button key={k} type="button" aria-pressed={tab === k} className={tab === k ? "is-active" : ""} onClick={() => setTab(k)}>
            {t(`inbox.tab.${k}`)} <span className="inbox-tab-n">{count(k)}</span>
          </button>
        ))}
      </div>
      <div className="inbox-grid">
        <div className="inbox-main">
          {error && <p className="card-error" role="alert">{error}</p>}
          {items && !list.length && <p className="inbox-empty muted"><Icon name="check" size={16} /> {t("inbox.empty")}</p>}
          <ul className="inbox-list" onKeyDown={moveFocus}>
            {list.map((i) => <InboxItem key={`${i.botId}/${i.seq}`} i={i} onDone={load} />)}
          </ul>
        </div>
        <OwnerPanel title={t("inbox.keysTitle")} icon="keyboard" className="inbox-keys-panel"><dl className="inbox-keys-list">
          <div><dt><kbd>{t("inbox.key.enter")}</kbd></dt><dd>{t("inbox.key.enterDo")}</dd></div>
          <div><dt><kbd>{t("inbox.key.esc")}</kbd></dt><dd>{t("inbox.key.escDo")}</dd></div>
          <div><dt><kbd>↑ ↓</kbd></dt><dd>{t("inbox.key.nextDo")}</dd></div>
        </dl></OwnerPanel>
      </div>
      </div>
    </section>
  );
}
