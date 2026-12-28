/**
 * Social Studio dashboard (reference SS01/SS07): the owner's overview — audience figures, connected accounts, next posts,
 * the assistant, the week and the approval queue. Everything comes from the server's real data; a figure the networks
 * have not given is « — » and says why (no invented metrics, docs/product/social-studio-qualification).
 */
import { intlLocale, tn, useT } from "../../i18n";
import { Icon } from "../Icon";
import { postDisplay } from "./deliveryState";
import { NetworkLogo, StatusPill, when } from "./SocialBits";
import type { Overview, Post } from "./socialApi";
import "./socialDashboard.css";

type Tab = "calendar" | "approvals" | "queue" | "campaigns" | "accounts" | "analytics";
const snippet = (p: Post) => (p.title || p.text || "").trim().slice(0, 90) || "—";
const isApproval = (p: Post) => p.deliveries.some((d) => d.status === "awaiting_approval");

export function SocialDashboard({ overview, posts, agentName, onTab, onOpen, onNew, onWriter }: {
  overview: Overview; posts: Post[]; agentName: string | null;
  onTab: (t: Tab) => void; onOpen: (p: Post) => void; onNew: () => void; onWriter: () => void;
}) {
  const t = useT();
  const loc = intlLocale();
  const now = Date.now();
  const upcoming = posts.filter((p) => p.scheduledAt && new Date(p.scheduledAt).getTime() >= now).sort((a, b) => +new Date(a.scheduledAt!) - +new Date(b.scheduledAt!));
  const awaiting = posts.filter(isApproval);
  const monday = new Date(); monday.setHours(0, 0, 0, 0); monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const week = Array.from({ length: 7 }, (_, i) => { const d = new Date(monday); d.setDate(monday.getDate() + i); return d; });
  const dayPosts = (d: Date) => posts.filter((p) => p.scheduledAt && new Date(p.scheduledAt).toDateString() === d.toDateString());
  const noData = overview.accounts.length === 0 ? t("social.dash.kpi.noAccount") : t("social.dash.kpi.na");
  const kpis = [["reach", "chart"], ["engagement", "sparkle"], ["followers", "users"], ["views", "eye"]] as const;
  const agentOff = !overview.agentToolsEnabled;
  return (
    <div className="sx-dash">
      <ul className="sx-dash-kpis" aria-label={t("social.tab.dashboard")}>
        {kpis.map(([k, icon]) => (
          <li key={k} className="sx-dash-kpi"><Icon name={icon} size={18} /><span>{t(`social.dash.kpi.${k}` as never)}</span><strong aria-label={noData}>—</strong><small>{noData}</small></li>
        ))}
      </ul>
      <div className="sx-dash-grid">
        <section className="home-section sx-dash-card" aria-labelledby="sxd-acc">
          <div className="home-section-head"><h3 id="sxd-acc"><Icon name="plug" size={16} />{t("social.dash.accounts")}</h3>
            <button type="button" className="btn btn-small" onClick={() => onTab("accounts")}><Icon name={overview.remoteEnabled ? "plus" : "plug"} size={14} />{t(overview.remoteEnabled ? "social.dash.connect" : "social.accounts.title")}</button></div>
          {overview.accounts.length === 0 ? <p className="muted">{t("social.dash.noAccounts")}</p> : (
            <ul className="sx-dash-list">{overview.accounts.slice(0, 5).map((a) => (
              <li key={a.id}><NetworkLogo id={a.network} size={26} /><span className="sx-dash-main"><strong>{a.displayName || a.network}</strong><small>{a.handle}</small></span>
                <span className={`status-chip ${overview.remoteEnabled && a.status === "connected" ? "is-ok" : "is-warn"}`}><Icon name={overview.remoteEnabled && a.status === "connected" ? "check" : "alert"} size={13} />{t(!overview.remoteEnabled ? "social.accounts.localState" : a.status === "connected" ? "social.dash.connected" : "social.dash.reauth")}</span></li>
            ))}</ul>
          )}
        </section>
        <section className="home-section sx-dash-card" aria-labelledby="sxd-up">
          <div className="home-section-head"><h3 id="sxd-up"><Icon name="calendar" size={16} />{t("social.dash.upcoming")}</h3>
            <button type="button" className="sx-link" onClick={() => onTab("calendar")}>{t("social.dash.seeAll")}</button></div>
          {upcoming.length === 0 ? <p className="muted">{t("social.dash.noUpcoming")}</p> : (
            <ul className="sx-dash-list">{upcoming.slice(0, 3).map((p) => (
              <li key={p.id}><button type="button" className="sx-dash-row" onClick={() => onOpen(p)}><span className="sx-dash-main"><strong>{snippet(p)}</strong><small>{when(p.scheduledAt, loc)}</small></span><StatusPill status={postDisplay(p)} /></button></li>
            ))}</ul>
          )}
        </section>
        <section className="home-section sx-dash-card" aria-labelledby="sxd-ag">
          <div className="home-section-head"><h3 id="sxd-ag"><Icon name="sparkle" size={16} />{t("social.dash.agent")}</h3></div>
          <p className="muted">{agentName ? t("social.dash.agentName", { name: agentName }) : t("social.agent.title")}</p>
          <button type="button" className="btn sx-dash-action" disabled={agentOff} title={agentOff ? t("social.localAgentUnavailable") : undefined} onClick={onWriter}><Icon name="sparkle" size={15} />{t("social.dash.agentIdeas")}</button>
          <button type="button" className="btn sx-dash-action" onClick={onNew}><Icon name="calendar" size={15} />{t("social.dash.agentPlan")}</button>
        </section>
        <section className="home-section sx-dash-card sx-dash-wide" aria-labelledby="sxd-wk">
          <div className="home-section-head"><h3 id="sxd-wk"><Icon name="calendar" size={16} />{t("social.dash.week")}</h3>
            <button type="button" className="sx-link" onClick={() => onTab("calendar")}>{t("social.dash.seeAll")}</button></div>
          <ol className="sx-dash-week">{week.map((d) => { const n = dayPosts(d); return (
            <li key={d.toISOString()}><span>{d.toLocaleDateString(loc, { weekday: "short" })}</span><b>{d.getDate()}</b><em>{n.length ? tn("social.dash.postsN", n.length) : "—"}</em></li>); })}</ol>
        </section>
        <section className="home-section sx-dash-card" aria-labelledby="sxd-ap">
          <div className="home-section-head"><h3 id="sxd-ap"><Icon name="hand" size={16} />{t("social.dash.approvals")}{awaiting.length > 0 && <span className="count-badge is-attention">{awaiting.length}</span>}</h3>
            <button type="button" className="sx-link" onClick={() => onTab("approvals")}>{t("social.dash.seeAll")}</button></div>
          {awaiting.length === 0 ? <p className="muted">{t("social.dash.noApprovals")}</p> : (
            <ul className="sx-dash-list">{awaiting.slice(0, 3).map((p) => (
              <li key={p.id}><button type="button" className="sx-dash-row" onClick={() => onOpen(p)}><span className="sx-dash-main"><strong>{snippet(p)}</strong><small>{when(p.scheduledAt, loc)}</small></span><StatusPill status="awaiting_approval" /></button></li>
            ))}</ul>
          )}
        </section>
      </div>
    </div>
  );
}
