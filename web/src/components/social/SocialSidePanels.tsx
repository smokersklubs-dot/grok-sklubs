/**
 * Social Studio — the column beside the calendar. First the channels: every connected account with
 * its state, and « Ajouter un canal » (the Comptes view). Then the drafts: every post not planned yet, to
 * open with a click or to drag onto a slot of the calendar; then what waits for the owner's approval.
 */
import type { ReactNode } from "react";
import { intlLocale, useT } from "../../i18n";
import { Icon } from "../Icon";
import { NetworkLogo, StatusPill, when } from "./SocialBits";
import { POST_DRAG } from "./SocialCalendar";
import type { Overview, Post } from "./socialApi";

export function SocialChannels({ overview, onManage }: { overview: Overview; onManage: () => void }) {
  const t = useT();
  const accounts = overview.accounts.filter((a) => a.status !== "revoked");
  return (
    <section className="home-section sx-channels" aria-labelledby="sx-channels-title">
      <h2 id="sx-channels-title" className="sx-side-head"><Icon name="plug" size={16} />{t("social.channels.title")}<span className="home-count">{accounts.length}</span></h2>
      {accounts.length === 0 ? <p className="muted small">{t(overview.remoteEnabled ? "social.channels.none" : "social.accounts.localState")}</p> : (
        <ul className="sx-channel-list">
          {accounts.map((a) => (
            <li key={a.id} className={`sx-channel${!overview.remoteEnabled || a.status !== "connected" ? " is-off" : ""}`}>
              <NetworkLogo id={a.network} size={30} label={overview.networks.find((n) => n.id === a.network)?.label} />
              <span className="sx-channel-text"><strong>{a.displayName || a.handle}</strong><small>{!overview.remoteEnabled ? t("social.accounts.localState") : a.status === "connected" ? a.handle : t("social.account.reauth")}</small></span>
            </li>
          ))}
        </ul>
      )}
      <button type="button" className="btn btn-small sx-channel-add" onClick={onManage}><Icon name={overview.remoteEnabled ? "plus" : "plug"} size={14} />{t(overview.remoteEnabled ? "social.channels.add" : "social.accounts.title")}</button>
    </section>
  );
}

export function SocialDrafts({ posts, onOpen, onNew, onReview, before }: { posts: Post[]; onOpen: (p: Post) => void; onNew: () => void; onReview: () => void; before?: ReactNode }) {
  const t = useT();
  const loc = intlLocale();
  const drafts = posts.filter((p) => p.status === "draft" && !p.scheduledAt).sort((a, b) => b.updatedAt - a.updatedAt);
  const waiting = posts.filter((p) => p.deliveries.some((d) => d.status === "awaiting_approval"));
  return (
    <div className="sx-side-stack">
      {before}
      <section className="home-section sx-drafts" aria-labelledby="sx-drafts-title">
        <h2 id="sx-drafts-title" className="sx-side-head"><Icon name="edit" size={16} />{t("social.drafts.title")}<span className="home-count">{drafts.length}</span></h2>
        {drafts.length === 0 ? (
          <div className="sx-drafts-empty">
            <p className="muted small">{t("social.drafts.empty")}</p>
            <button type="button" className="btn btn-small" onClick={onNew}><Icon name="plus" size={14} />{t("social.drafts.write")}</button>
          </div>
        ) : (
          <>
            <p className="muted small">{t("social.drafts.dragHint")}</p>
            <ul className="sx-draft-list">
              {drafts.map((p) => (
                <li key={p.id}>
                  <button type="button" className="sx-draft" draggable onClick={() => onOpen(p)}
                    onDragStart={(e) => { e.dataTransfer.setData(POST_DRAG, p.id); e.dataTransfer.effectAllowed = "move"; }}>
                    <span className="sx-draft-grip" aria-hidden="true"><Icon name="more" size={14} /></span>
                    <span className="sx-draft-text">
                      <strong>{p.title || p.text.split("\n")[0] || t("social.drafts.untitled")}</strong>
                      {p.title && p.text && <span className="sx-draft-body">{p.text}</span>}
                      <small>
                        {[...new Set(p.deliveries.map((d) => d.network))].slice(0, 4).map((n) => n && <NetworkLogo key={n} id={n} size={14} />)}
                        {t("social.drafts.edited", { when: when(p.updatedAt, loc) })}
                      </small>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
      <section className="home-section sx-awaiting" aria-labelledby="sx-awaiting-title">
        <h2 id="sx-awaiting-title" className="sx-side-head"><Icon name="hand" size={16} />{t("social.tab.approvals")}<span className="home-count">{waiting.length}</span></h2>
        {waiting.length === 0 ? <p className="muted small">{t("social.approvals.empty")}</p> : (
          <ul className="sx-awaiting-list">
            {waiting.slice(0, 6).map((p) => (
              <li key={p.id}>
                <span className="sx-awaiting-text"><strong>{p.title || p.text.slice(0, 60)}</strong><small><Icon name="clock" size={12} />{when(p.scheduledAt, loc)}</small></span>
                <StatusPill status="awaiting_approval" />
                <button type="button" className="btn btn-small" onClick={onReview}><Icon name="check" size={14} />{t("social.approvals.review")}</button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
