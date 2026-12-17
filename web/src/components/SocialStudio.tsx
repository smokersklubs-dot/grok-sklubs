/**
 * Social Studio (?view=social): plan, write, approve and publish on the networks, natively (docs/SOCIAL-RESEAUX.md).
 * Calendar, composer with per-network previews, approval inbox, queue / published / failed, campaigns, accounts and
 * analytics — every number from the server, every button a real action. Nothing is published without the owner's
 * approval of the exact content; a network not set up says « à configurer » with its guide.
 */
import { useCallback, useEffect, useState } from "react";
import { errText } from "../api";
import { useStore } from "../store";
import { intlLocale, useT, type Key } from "../i18n";
import { when } from "./social/SocialBits";
import { Icon } from "./Icon";
import { SocialAccounts } from "./social/SocialAccounts";
import { SocialAgentWriter, useSocialAgents } from "./social/SocialAgentWriter";
import { SocialApprovals } from "./social/SocialApprovals";
import { SocialCalendar } from "./social/SocialCalendar";
import { SocialCampaigns } from "./social/SocialCampaigns";
import { SocialComposer } from "./social/SocialComposer";
import { SocialDashboard } from "./social/SocialDashboard";
import { SocialFeeds } from "./social/SocialFeeds";
import { SocialHeader } from "./social/SocialHeader";
import { SocialAnalytics, SocialQueue } from "./social/SocialQueue";
import { BotAvatar } from "./Avatar";
import { localToIso, isoToLocal, useSocialData, SocialAccountContext, useSocialApi, type Post } from "./social/socialApi";
import "./social/social.css";

const TABS = ["dashboard", "calendar", "approvals", "queue", "campaigns", "feeds", "accounts", "analytics"] as const;
type Tab = (typeof TABS)[number];
const TAB_ICON = { dashboard: "home", calendar: "calendar", approvals: "hand", queue: "send", campaigns: "target", feeds: "refresh", accounts: "plug", analytics: "chart" } as const;

export function SocialStudio() {
  const owner=useStore(s=>s.user?.id);
  return owner?<SocialAccountContext.Provider value={owner}><AccountSocialStudio key={owner}/></SocialAccountContext.Provider>:null;
}
function AccountSocialStudio() {
  const t = useT();
  const api=useSocialApi();
  const { overview, posts, campaigns, error, reload } = useSocialData();
  const agents = useSocialAgents();
  const [tab, setTab] = useState<Tab>(() => { const q = new URLSearchParams(location.search).get("tab"); return (TABS as readonly string[]).includes(q ?? "") ? q as Tab : "dashboard"; });
  const [editing, setEditing] = useState<{ post: Post | null; day: Date | null } | null>(null);
  const [writer, setWriter] = useState(false);
  const [notice, setNotice] = useState("");
  const [fail, setFail] = useState("");

  // Back from a network's sign-in page: say what happened, then clean the address.
  useEffect(() => {
    const q = new URLSearchParams(location.search);
    if (q.has("connected")) setNotice(t("social.notice.connected", { n: Number(q.get("connected")) || 0 }));
    if (q.has("socialError")) setFail(q.get("socialError") ?? "");
    if (q.has("connected") || q.has("socialError")) { q.delete("connected"); q.delete("socialError"); history.replaceState(null, "", `${location.pathname}?${q.toString()}`); }
  }, [t]);
  const changed = useCallback((n: string) => { setNotice(n); setFail(""); void reload(); }, [reload]);
  const openPost = (p: Post) => { if(editing&&!window.confirm(t("social.confirm.discard")))return; setEditing({ post: p, day: null }); setWriter(false); };
  const newPost = (day: Date | null = null) => {
    if(editing&&!window.confirm(t("social.confirm.discard")))return;
    const at = day ? new Date(day) : null;
    if (at) at.setHours(at.getHours() === 0 ? 10 : at.getHours(), 0, 0, 0);
    setEditing({ post: null, day: at }); setWriter(false);
  };
  const move = async (p: Post, day: Date) => {
    const from = new Date(p.scheduledAt!);
    const to = new Date(day); to.setHours(from.getHours(), from.getMinutes(), 0, 0);
    const hadApproval = p.deliveries.some((d) => d.status === "scheduled" || d.status === "awaiting_approval");
    if (hadApproval && !window.confirm(t("social.confirm.move"))) return;
    try { await api("PUT", `/social/posts/${p.id}`, { expectedRevision: p.revision, scheduledAt: localToIso(isoToLocal(to.toISOString())) }); changed(t(hadApproval ? "social.notice.movedRevoked" : "social.notice.moved")); }
    catch (e) { setFail(errText(e)); }
  };
  const awaiting = overview?.stats.awaiting ?? 0;
  const nova = agents[0];

  return (
    <section className="main dest-page sx-studio" aria-labelledby="sx-title">
      <SocialHeader remoteEnabled={overview?.remoteEnabled ?? true} stats={overview?.stats ?? null} onStat={(s) => setTab(s)} actions={<>
        <button type="button" className="btn btn-small sx-with-agent" disabled={!overview?.agentToolsEnabled} title={!overview?.agentToolsEnabled?t("social.localAgentUnavailable"):undefined} onClick={() => { setWriter(true); setEditing(null); }}>
          {nova ? <BotAvatar bot={nova} size={26} interactive named /> : <Icon name="sparkle" size={15} />}
          {nova ? t("social.agent.with", { name: nova.name }) : t("social.agent.title")}
        </button>
        <button type="button" className="btn btn-small btn-primary" disabled={!overview||!posts} onClick={() => newPost()}><Icon name="plus" size={15} />{t("social.new")}</button>
      </>} />
      <div className="dest-body sx-body">
        {overview&&!overview.remoteEnabled&&<p className="sx-warn" role="status"><Icon name="lock" size={16}/>{t("social.localOnly")}</p>}
        {notice && <p className="sx-notice" role="status"><Icon name="check" size={14} />{notice}<button type="button" className="sx-dismiss" onClick={() => setNotice("")} aria-label={t("common.close")}><Icon name="close" size={13} /></button></p>}
        {(fail || !!error) && <p className="sx-error" role="alert"><Icon name="alert" size={14} />{fail || errText(error)}<button type="button" className="btn btn-small" onClick={()=>{setFail("");void reload();}}>{t("common.tryAgain")}</button></p>}
        {overview && overview.accounts.length === 0 && tab !== "accounts" && (
          <p className="sx-warn"><Icon name="plug" size={14} />{t("social.noAccount")}<button type="button" className="sx-link" onClick={() => setTab("accounts")}>{t("social.noAccountAction")}</button></p>
        )}
        {writer && overview?.agentToolsEnabled && <section className="home-section"><SocialAgentWriter accounts={overview.accounts} onClose={() => setWriter(false)} onDrafts={() => void reload()} /></section>}
        {editing && overview && (
          <SocialComposer key={editing.post?.id ?? "new" + (editing.day?.getTime() ?? "")} overview={overview} campaigns={campaigns} post={editing.post} day={editing.day}
            onSaved={(p, n) => { changed(n); if (!p) setEditing(null); }} onClose={() => setEditing(null)} />
        )}
        <nav className="sx-tabs" aria-label={t("social.tabs")}>
          {TABS.map((k) => (
            <button key={k} type="button" className={`dest-tab${tab === k ? " is-active" : ""}`} aria-current={tab === k ? "page" : undefined} onClick={() => setTab(k)}>
              <Icon name={TAB_ICON[k]} size={15} />{t(`social.tab.${k}` as Key)}
              {k === "approvals" && awaiting > 0 && <span className="count-badge is-attention">{awaiting}</span>}
            </button>
          ))}
        </nav>
        {!overview || !posts ? (!error?<p className="muted" role="status">{t("social.loading")}</p>:null) : (
          <>
            {tab === "dashboard" && <SocialDashboard overview={overview} posts={posts} agentName={nova?.name ?? null} onTab={setTab} onOpen={openPost} onNew={() => newPost()} onWriter={() => { setEditing(null); setWriter(true); }} />}
            {tab === "calendar" && <div className="sx-cal-layout">
              <SocialCalendar posts={posts} campaigns={campaigns} onOpen={openPost} onMove={(p, d) => void move(p, d)} onNew={(d) => newPost(d)} />
              <AwaitingPanel posts={posts} onReview={() => setTab("approvals")} />
            </div>}
            {tab === "approvals" && <SocialApprovals posts={posts} overview={overview} onChanged={changed} onOpen={openPost} />}
            {tab === "queue" && <SocialQueue posts={posts} onChanged={changed} onOpen={openPost} remoteEnabled={overview.remoteEnabled} />}
            {tab === "campaigns" && <SocialCampaigns campaigns={campaigns} posts={posts} onChanged={changed} onOpen={openPost} />}
            {tab === "feeds" && <SocialFeeds overview={overview} onChanged={changed} />}
            {tab === "accounts" && <SocialAccounts overview={overview} onChanged={changed} />}
            {tab === "analytics" && <SocialAnalytics posts={posts} overview={overview} />}
          </>
        )}
      </div>
    </section>
  );
}

/** Pixel Close V1 (mockups-claude-design/11-social-studio.png): the posts waiting for the owner, beside the calendar.
 *  « Valider » opens the approval tab, where the owner sees exactly what each network receives before approving. */
function AwaitingPanel({ posts, onReview }: { posts: Post[]; onReview: () => void }) {
  const t = useT();
  const loc = intlLocale();
  const waiting = posts.filter((p) => p.deliveries.some((d) => d.status === "awaiting_approval"));
  return (
    <aside className="home-section sx-awaiting" aria-labelledby="sx-awaiting-title">
      <div className="home-section-head"><h2 id="sx-awaiting-title"><Icon name="hand" size={18} />{t("social.tab.approvals")}<span className="home-count">{waiting.length}</span></h2></div>
      {waiting.length === 0 ? <p className="muted small">{t("social.approvals.empty")}</p> : (
        <ul className="sx-awaiting-list">
          {waiting.slice(0, 6).map((p) => (
            <li key={p.id}>
              <span className="sx-awaiting-text"><strong>{p.title || p.text.slice(0, 60)}</strong><small><Icon name="clock" size={12} />{when(p.scheduledAt, loc)}</small></span>
              <button type="button" className="btn btn-small" onClick={onReview}><Icon name="check" size={14} />{t("social.approvals.review")}</button>
            </li>
          ))}
        </ul>
      )}
    </aside>
  );
}
