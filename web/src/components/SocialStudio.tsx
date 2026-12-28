/**
 * Social Studio (?view=social): plan, write, approve and publish on the networks, natively (docs/SOCIAL-RESEAUX.md).
 * Calendar, composer with per-network previews, approval inbox, queue / published / failed, campaigns, accounts and
 * analytics — every number from the server, every button a real action. Nothing is published without the owner's
 * approval of the exact content; a network not set up says « à configurer » with its guide.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { errText } from "../api";
import { useStore } from "../store";
import { useT, type Key } from "../i18n";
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
import { SocialChannels, SocialDrafts } from "./social/SocialSidePanels";
import { bestSlots } from "./social/bestSlots";
import { consumeSocialHandoff, pendingSocialHandoff, consumeSocialMedia, pendingSocialMedia } from "../lib/socialProjectHandoff";
import { clearSocialConnectQuery, socialConnectNotice } from "../../../server/src/clientshared/socialconnect";
import { SocialAnalytics, SocialQueue } from "./social/SocialQueue";
import { BotAvatar } from "./Avatar";
import { useSocialData, SocialAccountContext, useSocialApi, type Post } from "./social/socialApi";
import "./social/social.css";

// The calendar first (where a planner lives), then the lists; the set-up views after a separator.
const TABS = ["calendar", "queue", "approvals", "analytics", "dashboard", "campaigns", "feeds", "accounts"] as const;
const MAIN_TABS = 4;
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
  const [tab, setTab] = useState<Tab>(() => { const q = new URLSearchParams(location.search).get("tab"); return (TABS as readonly string[]).includes(q ?? "") ? q as Tab : "calendar"; });
  const [editing, setEditing] = useState<{ post: Post | null; day: Date | null; seed?: NonNullable<ReturnType<typeof pendingSocialMedia>> } | null>(null);
  const [writer, setWriter] = useState(false);
  const [incoming] = useState(pendingSocialHandoff);
  const [mediaIncoming]=useState(pendingSocialMedia);
  useEffect(()=>{if(!mediaIncoming)return;const seed=consumeSocialMedia(mediaIncoming);if(seed){setEditing({post:null,day:null,seed});setWriter(false);}},[mediaIncoming]);
  useEffect(() => {
    if (!incoming) return;
    const post = consumeSocialHandoff(incoming);
    if (post) { setEditing({ post, day: null }); setWriter(false); }
  }, [incoming]);
  const [notice, setNotice] = useState("");
  const [fail, setFail] = useState("");
  // On a phone the planner shows one pane at a time, chosen in the bar at the bottom.
  const [pane, setPane] = useState<"calendar" | "drafts" | "approvals" | "channels">("calendar");
  // After « Améliorer avec Juno », the studio reloads for a while so the revised draft shows up by itself.
  const [watchUntil, setWatchUntil] = useState(0);

  // Back from a network's sign-in page: say what happened, then clean the address.
  useEffect(() => {
    const q = new URLSearchParams(location.search);
    const result = socialConnectNotice(q, overview?.accounts ?? null);
    if (result.kind === "none" || (result.kind === "waiting" && !error)) return;
    if (result.kind === "connected") { setNotice(t("social.notice.connected", { n: result.count })); setFail(""); }
    else { setFail(t("api.generic")); setNotice(""); }
    clearSocialConnectQuery(q);
    const rest = q.toString();
    history.replaceState(history.state, "", location.pathname + (rest ? "?" + rest : "") + location.hash);
  }, [t, overview, error]);
  const changed = useCallback((n: string) => { setNotice(n); setFail(""); void reload(); }, [reload]);
  const openPost = (p: Post) => { if(editing&&!window.confirm(t("social.confirm.discard")))return; setEditing({ post: p, day: null }); setWriter(false); };
  const newPost = (day: Date | null = null) => {
    if(editing&&!window.confirm(t("social.confirm.discard")))return;
    setEditing({ post: null, day: day ? new Date(day) : null }); setWriter(false);
  };
  // The calendar gives the exact slot (day and time); an undated draft dropped there gets that time.
  const move = async (p: Post, to: Date) => {
    if (to.getTime() < Date.now() && !window.confirm(t("social.confirm.past"))) return;
    const hadApproval = p.deliveries.some((d) => d.status === "scheduled" || d.status === "awaiting_approval");
    if (hadApproval && !window.confirm(t("social.confirm.move"))) return;
    try { await api("PUT", `/social/posts/${p.id}`, { expectedRevision: p.revision, scheduledAt: to.toISOString() }); changed(t(hadApproval ? "social.notice.movedRevoked" : p.scheduledAt ? "social.notice.moved" : "social.notice.planned")); }
    catch (e) { setFail(errText(e)); }
  };
  const awaiting = overview?.stats.awaiting ?? 0;
  const best = useMemo(() => bestSlots(posts ?? []), [posts]);
  const draftCount = (posts ?? []).filter((p) => p.status === "draft" && !p.scheduledAt).length;
  useEffect(() => {
    if (!watchUntil) return;
    const id = setInterval(() => { if (Date.now() > watchUntil) { setWatchUntil(0); return; } void reload(); }, 8000);
    return () => clearInterval(id);
  }, [watchUntil, reload]);
  const nova = agents[0];

  return (
    <section className="main dest-page sx-studio" aria-labelledby="sx-title">
      <SocialHeader remoteEnabled={overview?.remoteEnabled ?? false} stats={overview?.stats ?? null} onStat={(s) => setTab(s)} actions={<>
        {overview?.agentToolsEnabled && <button type="button" className="btn btn-small sx-with-agent" onClick={() => { setWriter(true); setEditing(null); }}>
          {nova ? <BotAvatar bot={nova} size={26} interactive named /> : <Icon name="sparkle" size={15} />}
          {nova ? t("social.agent.with", { name: nova.name }) : t("social.agent.title")}
        </button>}
        <button type="button" className="btn btn-small btn-primary" disabled={!overview||!posts} onClick={() => newPost()}><Icon name="plus" size={15} />{t("social.new")}</button>
      </>} />
      <div className="dest-body sx-body">
        {overview&&!overview.remoteEnabled&&<p className="sx-warn" role="status"><Icon name="lock" size={16}/>{t("social.localOnly")}</p>}
        {notice && <p className="sx-notice" role="status"><Icon name="check" size={14} />{notice}<button type="button" className="sx-dismiss" onClick={() => setNotice("")} aria-label={t("common.close")}><Icon name="close" size={13} /></button></p>}
        {(fail || !!error) && <p className="sx-error" role="alert"><Icon name="alert" size={14} />{fail || errText(error)}<button type="button" className="btn btn-small" onClick={()=>{setFail("");void reload();}}>{t("common.tryAgain")}</button></p>}
        {overview?.remoteEnabled && !overview.accounts.some(a=>a.status==="connected") && tab !== "accounts" && (
          <p className="sx-warn"><Icon name="plug" size={14} />{t("social.noAccount")}<button type="button" className="sx-link" onClick={() => setTab("accounts")}>{t("social.noAccountAction")}</button></p>
        )}
        {writer && overview?.agentToolsEnabled && <section className="home-section"><SocialAgentWriter remoteEnabled={overview.remoteEnabled} accounts={overview.accounts} onClose={() => setWriter(false)} onDrafts={() => void reload()} /></section>}
        {editing && overview && (
          <SocialComposer key={editing.post?.id ?? "new" + (editing.day?.getTime() ?? "")} overview={overview} campaigns={campaigns} seed={editing.seed} post={editing.post} day={editing.day} best={best} agent={overview.agentToolsEnabled ? nova ?? null : null}
            onAgent={(n) => { setEditing(null); changed(n); setWatchUntil(Date.now() + 3 * 60_000); }}
            onSaved={(p, n) => { changed(n); if (!p) setEditing(null); }} onClose={() => setEditing(null)} />
        )}
        <nav className="sx-tabs" aria-label={t("social.tabs")}>
          {TABS.map((k, i) => (
            <span key={k} className="sx-tab-wrap">
              {i === MAIN_TABS && <span className="sx-tabs-sep" aria-hidden="true" />}
              <button type="button" className={`dest-tab${tab === k ? " is-active" : ""}${i >= MAIN_TABS ? " is-secondary" : ""}`} aria-current={tab === k ? "page" : undefined} onClick={() => setTab(k)}>
                <Icon name={TAB_ICON[k]} size={15} />{t(`social.tab.${k}` as Key)}
                {k === "approvals" && awaiting > 0 && <span className="count-badge is-attention">{awaiting}</span>}
              </button>
            </span>
          ))}
        </nav>
        {!overview || !posts ? (!error?<p className="muted" role="status">{t("social.loading")}</p>:null) : (
          <>
            {tab === "dashboard" && <SocialDashboard overview={overview} posts={posts} agentName={nova?.name ?? null} onTab={setTab} onOpen={openPost} onNew={() => newPost()} onWriter={() => { setEditing(null); setWriter(true); }} />}
            {tab === "calendar" && <div className="sx-cal-layout" data-pane={pane}>
              <SocialCalendar posts={posts} campaigns={campaigns} accounts={overview.accounts} networks={overview.networks} best={best} onOpen={openPost} onMove={(p, d) => void move(p, d)} onNew={(d) => newPost(d)} />
              <SocialDrafts posts={posts} onOpen={openPost} onNew={() => newPost()} onReview={() => setTab("approvals")}
                before={<SocialChannels overview={overview} onManage={() => setTab("accounts")} />} />
              <nav className="sx-phone-bar" aria-label={t("social.phone.bar")}>
                {([["calendar", "calendar", 0], ["drafts", "edit", draftCount], ["approvals", "hand", awaiting], ["channels", "plug", 0]] as const).map(([k, icon, n]) => (
                  <button key={k} type="button" className={pane === k ? "is-active" : ""} aria-pressed={pane === k} onClick={() => setPane(k)}>
                    <Icon name={icon} size={18} /><span>{t(`social.phone.${k}` as Key)}</span>{n > 0 && <span className="count-badge">{n}</span>}
                  </button>
                ))}
              </nav>
            </div>}
            {tab === "approvals" && <SocialApprovals posts={posts} overview={overview} onChanged={changed} onOpen={openPost} />}
            {tab === "queue" && <SocialQueue posts={posts} onChanged={changed} onOpen={openPost} remoteEnabled={overview.remoteEnabled} />}
            {tab === "campaigns" && <SocialCampaigns campaigns={campaigns} posts={posts} onChanged={changed} onOpen={openPost} />}
            {tab === "feeds" && <SocialFeeds overview={overview} onChanged={changed} />}
            {tab === "accounts" && <SocialAccounts overview={overview} onChanged={changed} onCompose={() => newPost()} />}
            {tab === "analytics" && <SocialAnalytics posts={posts} overview={overview} />}
          </>
        )}
      </div>
    </section>
  );
}
