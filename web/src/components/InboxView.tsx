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
import { inboxTitle, useInbox, type InboxEntry } from "./inboxShared";
import { inboxSummary } from "../lib/inboxSummary";

type Item = InboxEntry;
type Tab = "all" | "approval" | "question" | "other";

/**
 * « À valider » (backlog A-FAIRE L139; server inboxroutes.ts): every card that waits for you, across all your bots, newest
 * first, in tabs (all / approvals / questions / other). Answered right here, with the same routes as in the chat:
 * an approval (or a background task's approval) with Refuser / Autoriser une fois, a simple question with its choices;
 * anything richer (an edited draft, a two-factor code, several questions, a screen to take over) opens the chat at that
 * card. Keys (lib/cardKeys.ts): Entrée allows once — never what cannot be undone or a payment —, Échap refuses or skips,
 * 1…9 picks a choice, ↑ / ↓ move from one card to the next. Cards that lapse show their countdown.
 */
/** One waiting card of the list, answered in place when it is simple enough. */
function InboxItem({ i, onDone, accountId }: { i: Item; onDone: () => Promise<void>; accountId: string | null }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const c = i.card;
  const bot = useStore((s) => s.bots[i.botId]);
  const approval = waitingApproval(c);
  // An editable draft or an action that cannot be undone is answered in the chat, where the whole card shows.
  const quick = !!approval && !(c.type === "approval" && (c.draft || c.irreversible)) && !approval.irreversible;
  const options = simpleQuestion(c);
  const sameAccount = () => !!accountId && useStore.getState().user?.id === accountId;
  const send = async (call: (signal: AbortSignal) => Promise<unknown>) => {
    if (!sameAccount()) return;
    const abort = new AbortController();
    const off = useStore.subscribe(() => { if (!sameAccount()) abort.abort(); });
    setBusy(true); setFailed(null);
    try { await call(abort.signal); if (sameAccount() && !abort.signal.aborted) await onDone(); }
    catch (e) { if (sameAccount() && !abort.signal.aborted) setFailed(errText(e)); }
    finally { off(); if (sameAccount() && !abort.signal.aborted) setBusy(false); }
  };
  const decide = (decision: "allow" | "deny") => approval && send(signal => api("POST", `/approvals/${encodeURIComponent(approval.approvalId)}`, { decision }, signal, accountId ?? undefined));
  const answer = (index: number) => options && send(signal => api("POST", `/bots/${enc(i.botId)}/cards/${i.seq}/answer`, { answer: options[index] }, signal, accountId ?? undefined));
  const skip = () => send(signal => api("POST", `/bots/${enc(i.botId)}/cards/${i.seq}/dismiss`, undefined, signal, accountId ?? undefined));
  const open = () => { if (!sameAccount()) return; const s = useStore.getState(); s.selectBot(i.botId); if (i.thread) s.openThreadPanel(i.botId, i.thread); };
  const keys = useCardKeys(c, { accept: quick ? () => void decide("allow") : undefined, refuse: quick ? () => void decide("deny") : options ? () => void skip() : undefined, option: (n) => void answer(n) }, { disabled: busy || (!quick && !options), label: `${i.botName} · ${inboxTitle(c) || t("inbox.untitled")}` });
  // What the card is about, in its own words (lib/inboxSummary.ts): a card without a title is no longer a
  // mystery line — and a titled one says why it waits, without opening the chat.
  const summary = inboxSummary(c as unknown as Record<string, unknown>);
  // Pixel Close V1 (mockups-claude-design/08-decisions.png): the agent at the left, the question and its choices in the
  // middle, the answers stacked at the right. Same routes and rules as before (drafts and irreversible actions: in the chat).
  return (
    <li className="inbox-item card is-pixel" data-inbox-item tabIndex={0} {...keys}>
      <span className="inbox-who">{bot ? <BotAvatar bot={bot} size={40} /> : <Icon name="user" size={22} />}<span className="inbox-bot">{i.botName}</span></span>
      <div className="inbox-body">
        <p className="card-title inbox-item-title">{inboxTitle(c) || t("inbox.untitled")}</p>
        <p className="inbox-item-head muted">{t("inbox.asked", { when: relTime(i.createdAt) })} · {t(`inbox.kind.${i.kind}`)}</p>
        {summary && <p className="inbox-summary muted">{summary}</p>}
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
        <button type="button" className="btn btn-small" onClick={open}>{t(quick || options ? "inbox.openShort" : "inbox.open")}</button>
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
  const { items, error, load, accountId } = useInbox();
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
            {list.map((i) => <InboxItem key={`${accountId}/${i.botId}/${i.seq}`} i={i} onDone={load} accountId={accountId} />)}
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
