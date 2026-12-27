/**
 * Social Studio — the owner's approval inbox. Each post waiting shows exactly what each network will receive, where
 * and when, who wrote it (an agent's mascot, a workflow, the owner) and the fingerprint of that content. Approving
 * sends back the fingerprints the owner saw: if the content moved in between, nothing is approved.
 */
import { useState } from "react";
import { errText } from "../../api";
import { useSocialApi } from "./socialApi";
import { intlLocale, useT } from "../../i18n";
import { useStore } from "../../store";
import { BotAvatar } from "../Avatar";
import { Icon } from "../Icon";
import { EmptyState, NetworkLogo, issueText, when } from "./SocialBits";
import { authorOf, type Overview, type Post } from "./socialApi";
import { approvalBlocker } from "./approvalPreflight";

export function Author({ createdBy }: { createdBy: string }) {
  const t = useT();
  const api=useSocialApi();
  const a = authorOf(createdBy);
  const bot = useStore((s) => (a.botId ? s.bots[a.botId] : undefined));
  if (a.kind === "agent" && bot) return <span className="sx-author"><BotAvatar bot={bot} size={28} interactive named /><span>{t("social.by.agent", { name: bot.name })}</span></span>;
  return <span className="sx-author"><Icon name={a.kind === "workflow" ? "bolt" : "user"} size={14} />{t(`social.by.${a.kind}`)}</span>;
}

export function SocialApprovals({ posts, overview, onChanged, onOpen }: { posts: Post[]; overview: Overview; onChanged: (notice: string) => void; onOpen: (p: Post) => void }) {
  const t = useT();
  const api=useSocialApi();
  const loc = intlLocale();
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [note, setNote] = useState<Record<string, string>>({});
  // Local mode (SOCIAL_REMOTE_NETWORKS empty, server/src/social-local-policy.ts): the server refuses both decisions, so both
  // buttons are off, with the same reason said beside them and on each button.
  const local = !overview.remoteEnabled;
  const localWhy = local ? t("social.localOnly") : undefined;
  const waiting = posts.filter((p) => p.deliveries.some((d) => d.status === "awaiting_approval"));
  const decide = async (p: Post, approve: boolean) => {
    if (approve && approvalBlocker(p)) return;
    setBusy(p.id); setError("");
    try {
      const pend = p.deliveries.filter((d) => d.status === "awaiting_approval");
      if (approve) await api("POST", `/social/posts/${p.id}/approve`, { accountIds: pend.map((d) => d.accountId), expectHash: Object.fromEntries(pend.map((d) => [d.accountId, d.contentHash])) });
      else await api("POST", `/social/posts/${p.id}/reject`, { note: note[p.id] ?? "" });
      onChanged(t(approve ? "social.notice.approved" : "social.notice.rejected"));
    } catch (e) { setError(errText(e)); } finally { setBusy(""); }
  };
  if (!waiting.length) return <section className="home-section"><EmptyState icon="approval" title={t("social.approvals.empty")} text={t("social.approvals.emptyText")} /></section>;
  return (
    <section className="home-section sx-approvals" aria-labelledby="sx-appr-title">
      <div className="home-section-head"><h2 id="sx-appr-title"><Icon name="hand" size={18} />{t("social.approvals.title")}<span className="home-count">{waiting.length}</span></h2></div>
      <p className="dest-note"><Icon name="shield" size={14} />{t("social.approvals.rule")}</p>
      {local && <p className="dest-note" role="status"><Icon name="info" size={14} />{localWhy}</p>}
      {error && <p className="sx-error" role="alert">{error}</p>}
      <ul className="sx-appr-list">
        {waiting.map((p) => {
          const issue = approvalBlocker(p);
          const approvalWhy = localWhy ?? (issue ? issueText(t, issue.code, issue.vars) : undefined);
          return <li key={p.id} className="sx-appr">
            <div className="sx-appr-head">
              <strong>{p.title || p.text.slice(0, 80)}</strong>
              <span className="sx-appr-when"><Icon name="clock" size={14} />{when(p.scheduledAt, loc)}</span>
              <Author createdBy={p.createdBy} />
            </div>
            <ul className="sx-appr-deliveries">
              {p.deliveries.filter((d) => d.status === "awaiting_approval").map((d) => {
                const acct = overview.accounts.find((a) => a.id === d.accountId);
                const text = d.variant.text ?? p.text;
                return (
                  <li key={d.accountId}>
                    {d.network && <NetworkLogo id={d.network} size={22} label={d.network} />}
                    <div className="sx-appr-body">
                      <span className="sx-appr-acct">{acct?.handle ?? d.handle}</span>
                      <p className="sx-appr-text">{text}</p>
                      {p.media.length > 0 && <p className="muted">{t("social.approvals.media", { n: p.media.length })}</p>}
                      {d.issues.filter((i) => i.blocking).map((i, k) => <p key={k} className="sx-error">{issueText(t, i.code, i.vars)}</p>)}
                      <code className="sx-hash" title={d.contentHash}>{t("social.approvals.hash")} {d.contentHash.slice(0, 12)}</code>
                    </div>
                  </li>
                );
              })}
            </ul>
            <label className="sx-field"><span>{t("social.approvals.note")}</span>
              <input className="input" value={note[p.id] ?? ""} onChange={(e) => setNote((n) => ({ ...n, [p.id]: e.target.value }))} /></label>
            <div className="sx-row">
              <button type="button" className="btn btn-small btn-ghost" onClick={() => onOpen(p)}><Icon name="edit" size={14} />{t("social.approvals.edit")}</button>
              <span className="sx-spacer" />
              <button type="button" className="btn btn-small" disabled={local || busy === p.id} title={localWhy} onClick={() => void decide(p, false)}>{t("social.approvals.reject")}</button>
              <button type="button" className="btn btn-small btn-primary" disabled={local || busy === p.id || !!issue} title={approvalWhy} onClick={() => void decide(p, true)}><Icon name="check" size={14} />{t("social.approvals.approve")}</button>
            </div>
          </li>;
        })}
      </ul>
    </section>
  );
}
