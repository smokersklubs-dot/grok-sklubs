import { BootScreen } from "./components/BootScreen";
import { ViewSkeleton } from "./components/ViewSkeleton";
import { isAppPath, NotFound } from "./components/NotFound";
import { AskDialogHost } from "./components/AskDialog";
import { BrandCopyPrompt } from "./components/BrandCopy";
import { WorkspaceDock } from "./components/WorkspaceDock";
import { lazy, Suspense, useEffect, useState } from "react";
import { useWorkRoute } from "./lib/workRoute";
import { forgetArtifact, recalledArtifact, rememberArtifact } from "./lib/artifactRestore";
import { useT } from "./i18n";
import { api, errText } from "./api";
import { applyTheme, useStore, type Toast } from "./store";
import { ChatView } from "./components/ChatView";
import { ErrorBoundary } from "./components/ErrorBoundary"; // a display error never blanks the whole screen
import { useTemplateLink } from "./components/TemplatePublish";
import { Sidebar } from "./components/Sidebar";
import { PhoneBar } from "./components/DestinationNav";
import { SignIn } from "./components/SignIn";
import { EmailConfirmPage, ResetPasswordPage, takeLinkAction } from "./components/AccountRecovery";
import { HomeView } from "./components/HomeView";
import { SiteAnnouncementBanner } from "./components/AnnouncementCard";
import { UpdateReady } from "./components/UpdateReady";
import { useAnnouncements } from "./lib/announcements";
import { useRouteSync } from "./lib/useRoute";
import { ThreadPanel } from "./components/ThreadPanel"; import { SideChat, useSideBots } from "./components/SideChat"; import { ChatLayoutsHost } from "./components/ChatLayouts"; import { layoutClass } from "./lib/sidechat";
import { isDownloadPath } from "./lib/platform";
import { useDesktopBadge } from "./lib/desktop"; import { useDesktopRelayOffer } from "./lib/desktopRelay";
import { takeVerifyLink, VerifyEmailGate, VerifyEmailPage } from "./components/VerifyEmail";
import { Onboarding } from "./components/Onboarding";
import { EmailLinkPage, GoogleSignupPage, takeEmailLink, takeGoogleSignup } from "./components/AuthLinks";

// The public landing page (OPEN_SIGNUP): its own chunk, loaded only for signed-out visitors of an open server.
const CanvixStudio = lazy(() => import("./components/DesignStudio"));
const DesignStudio = lazy(() => import("./components/design/DesignStudio"));
const Landing = lazy(() => import("./components/Landing"));
// The public download page (/telecharger): its own chunk too, it shares the landing page's styles and videos.
const DownloadPage = lazy(() => import("./components/DownloadPage"));
// Heavy or occasional screens load on demand, not in the first load: the studios (@xyflow in Workflow, Konva in
// Canvix), the computer viewers (@novnc), settings, modals and the secondary views. Chat and Home stay in the entry:
// they are the first screens. Each lazy screen is wrapped in <Suspense> where it is mounted below.
const VideoStudio = lazy(() => import("./components/VideoStudio").then((m) => ({ default: m.VideoStudio })));
const WorkflowStudio = lazy(() => import("./components/WorkflowStudio").then((m) => ({ default: m.WorkflowStudio })));
const SocialStudio = lazy(() => import("./components/SocialStudio").then((m) => ({ default: m.SocialStudio })));
const DeveloperStudio = lazy(() => import("./components/DeveloperStudio").then((m) => ({ default: m.DeveloperStudio })));
const ComputerViewer = lazy(() => import("./components/ComputerViewer").then((m) => ({ default: m.ComputerViewer })));
const RelayViewer = lazy(() => import("./components/MyComputer").then((m) => ({ default: m.RelayViewer })));
const HistoryViewer = lazy(() => import("./components/HistoryViewer").then((m) => ({ default: m.HistoryViewer })));
const DetailsPanel = lazy(() => import("./components/DetailsPanel").then((m) => ({ default: m.DetailsPanel })));
const AppSettings = lazy(() => import("./components/AppSettings").then((m) => ({ default: m.AppSettings })));
const BotSettings = lazy(() => import("./components/BotSettings").then((m) => ({ default: m.BotSettings })));
const ConnectFlow = lazy(() => import("./components/AiAccounts").then((m) => ({ default: m.ConnectFlow })));
const ConnectorsModal = lazy(() => import("./components/Modals").then((m) => ({ default: m.ConnectorsModal })));
const CreateBotModal = lazy(() => import("./components/Modals").then((m) => ({ default: m.CreateBotModal })));
const CreateRoomModal = lazy(() => import("./components/Modals").then((m) => ({ default: m.CreateRoomModal })));
const CommandPalette = lazy(() => import("./components/CommandPalette").then((m) => ({ default: m.CommandPalette })));
const DuplicateBotModal = lazy(() => import("./components/DuplicateBotModal").then((m) => ({ default: m.DuplicateBotModal })));
const TemplatesModal = lazy(() => import("./components/TeamTemplates").then((m) => ({ default: m.TemplatesModal })));
const ExportTemplateModal = lazy(() => import("./components/TeamTemplates").then((m) => ({ default: m.ExportTemplateModal })));
const CatalogueModal = lazy(() => import("./components/Catalogue").then((m) => ({ default: m.CatalogueModal })));
const TeamMdImportModal = lazy(() => import("./components/TeamMarkdown").then((m) => ({ default: m.TeamMdImportModal })));
const TeamMdShareModal = lazy(() => import("./components/TeamMarkdown").then((m) => ({ default: m.TeamMdShareModal })));
const ChantierOverlay = lazy(() => import("./components/Chantier").then((m) => ({ default: m.ChantierOverlay })));
const WorkBoardOverlay = lazy(() => import("./components/WorkBoard").then((m) => ({ default: m.WorkBoardOverlay })));
const InboxView = lazy(() => import("./components/InboxView").then((m) => ({ default: m.InboxView })));
const CreationsView = lazy(() => import("./components/CreationsView").then((m) => ({ default: m.CreationsView })));
const TodayView = lazy(() => import("./components/TodayView").then((m) => ({ default: m.TodayView })));
const CommandView = lazy(() => import("./components/CommandView").then((m) => ({ default: m.CommandView })));
const SurveillanceView = lazy(() => import("./components/SurveillanceView").then((m) => ({ default: m.SurveillanceView })));
const AnnouncementsView = lazy(() => import("./components/AnnouncementsView").then((m) => ({ default: m.AnnouncementsView })));
/** A lazy view while its chunk arrives: the shape of a page (ViewSkeleton), never an empty panel. */
const ViewFallback = <ViewSkeleton />;

/**
 * After the first screen is up, warm the chunks of the main destinations while the browser idles
 * (audit UX/UI 29/12/2026) : opening « À valider », « Aujourd'hui » or Missions then shows content, not a
 * skeleton. One at a time, and never on a data-saver connection — the service worker keeps them afterwards.
 */
let viewsWarmed = false;
export function warmMainViews(): void {
  if (viewsWarmed) return;
  viewsWarmed = true;
  const nav = navigator as Navigator & { connection?: { saveData?: boolean } };
  if (nav.connection?.saveData) return;
  const loads = [
    () => import("./components/InboxView"),
    () => import("./components/TodayView"),
    () => import("./components/MissionsView"),
    () => import("./components/KnowledgeView"),
    () => import("./components/AppsView"),
    () => import("./components/AgentsView"),
    () => import("./components/CreationsView"),
  ];
  let i = 0;
  const step = (): void => {
    const load = loads[i++];
    if (!load) return;
    void load().catch(() => undefined).then(step);
  };
  step();
}

type Entry = "landing" | "login" | "signup";
/** Where a signed-out visitor starts: ?auth=login|signup, or a link that needs the form (invitation, plan, expired link). */
function entryFromUrl(): Entry {
  const p = new URLSearchParams(location.search);
  const auth = p.get("auth");
  if (auth === "login" || auth === "signup") return auth;
  if (p.has("artifact") || p.has("template") || p.get("studio") === "video") return "login"; // ?template=: a team template link (V1-073)
  if (p.get("connect") === "github" || p.get("connect") === "sklubs-crm") return "login";
  if (p.get("connect") === "claude" && p.get("bot")) return "login";
  if (p.get("invite") || p.get("plan_invite")) return "signup";
  // ?second=1: back from Google, a sign-in link or a reset with two-factor on (the code is asked on the sign-in page).
  if (p.get("link") || p.get("plan") || p.get("second")) return p.get("plan") ? "signup" : "login";
  return "landing";
}

function useShortcuts(): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
      const s = useStore.getState();
      if (s.boot !== "ready" || s.viewerBotId || s.relayViewerId || s.history) return;
      const key = e.key.toLowerCase();
      const comma = e.code === "Comma" || key === "," || key === "<";
      if (key === "k" && !e.shiftKey) {
        e.preventDefault();
        s.openModal(s.modal?.kind === "search" ? null : { kind: "search" });
      } else if (key === "b" && !e.shiftKey) {
        e.preventDefault();
        s.toggleSidebar();
      } else if (comma && e.shiftKey) {
        e.preventDefault();
        if (s.view === "chat" && s.selectedId) s.toggleDetails();
      } else if (comma) {
        e.preventDefault();
        if (s.appSettings) s.closeAppSettings();
        else s.openAppSettings();
      } else if (key === "i" && !e.shiftKey) {
        e.preventDefault();
        if (s.view !== "chat") s.setView("chat");
        s.focusComposer();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}

function useSystemTheme(): void {
  const theme = useStore((s) => s.theme);
  useEffect(() => {
    applyTheme(theme);
    if (theme !== "system") return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => applyTheme("system");
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [theme]);
}

/** The live region stays mounted so screen readers announce each new toast. */
function ToastView({ toast }: { toast: Toast | null }) {
  const { dismissToast, showToast } = useStore.getState();
  const action = toast?.action;
  return (
    <div className={`toast ${toast ? "" : "is-empty"} ${action ? "has-action" : ""}`} role="status" aria-live="polite">
      {toast && <span className="toast-text">{toast.text}</span>}
      {action && (
        <button
          type="button"
          className="toast-action"
          onClick={() => {
            dismissToast();
            Promise.resolve()
              .then(() => action.run())
              .catch((e: unknown) => showToast(errText(e)));
          }}
        >
          {action.label}
        </button>
      )}
    </div>
  );
}

// The finished Pixel Close screens are the release screens (owner's decision, 13 Dec 2026). They used to need a
// build flag that no release build set: Connaissances and Applications then showed placeholder panels and Agents
// showed the Centre de commandement.
const PixelAppsView = lazy(() => import("./components/AppsView").then(m => ({ default: m.AppsView })));
const PixelKnowledgeView = lazy(() => import("./components/KnowledgeView").then(m => ({ default: m.KnowledgeView })));
// Missions is the full screen of the owner's mockup 04 (KPIs, state tabs, overview, load per agent, deadlines); it opens a
// mission's page itself. The agents' long jobs stay in Accueil → Pilotage (CommandView).
const PixelMissionsView = lazy(() => import("./components/MissionsView").then(m => ({ default: m.MissionsView })));
const CreationPage = lazy(() => import("./components/CreationPage").then(m => ({ default: m.CreationPage })));
const PixelAgentsView = lazy(() => import("./components/AgentsView").then(m => ({ default: m.AgentsView })));

export function Shell() { // also the gallery's « app » page (dev/GalleryApp.tsx)
  const view = useStore((s) => s.view);
  const selectedId = useStore((s) => s.selectedId);
  // A création card opens its page inside Créations (lib/workRoute.ts keeps the address).
  const openCreationId = useWorkRoute((w) => w.creation);
  const openVersionId = useWorkRoute((w) => w.version);
  const hasBot = useStore((s) => !!(s.selectedId && s.bots[s.selectedId]));
  const detailsOpen = useStore((s) => s.detailsOpen);
  const modal = useStore((s) => s.modal);
  const botSettings = useStore((s) => s.botSettings);
  const appSettings = useStore((s) => s.appSettings);
  const viewerBotId = useStore((s) => s.viewerBotId);
  const relayViewerId = useStore((s) => s.relayViewerId);
  const toast = useStore((s) => s.toast);
  const history = useStore((s) => s.history);
  const sentinel = useStore((s) => s.sentinel);
  const author = useAnnouncements((s) => !!s.state?.canAuthor);
  const siteBanner = useAnnouncements((s) => !!s.state?.site);
  const openModal = useStore((s) => s.openModal);
  const close = () => openModal(null);
  const openThread = useStore((s) => (s.openThread && s.openThread.botId === s.selectedId ? s.openThread : null));
  const artifact = useStore(s=>s.artifact);
  const activeArtifact = view === "chat" && hasBot ? artifact : null;
  const sideBots = useSideBots(); const showSide = !activeArtifact && view === "chat" && hasBot && sideBots.length > 0; // L146 chats beside, a 2×2 grid from 1 400 px (SideChat.tsx)
  const showThread = !activeArtifact && !showSide && view === "chat" && hasBot && !!openThread;
  const showDetails = !activeArtifact && !showSide && view === "chat" && hasBot && detailsOpen && !showThread;
  useTemplateLink(); // V1-073: ?template=… opens that template's preview (TemplatePublish.tsx)
  useRouteSync(); // durable ?view= addresses for the destinations (lib/useRoute.ts)
  useEffect(() => {
    const url = new URL(location.href);
    if (url.searchParams.get("connect") !== "sklubs-crm") return;
    openModal({ kind: "connectors" });
    url.searchParams.delete("connect");
    window.history.replaceState(window.history.state, "", url);
  }, [openModal]);

  return (
    <div className={`shell ${activeArtifact ? "has-artifact" : ""} ${showDetails || showThread ? "has-details" : ""} ${showSide ? layoutClass(sideBots.length) : ""} ${siteBanner ? "has-site-banner" : ""} ${view === "chat" ? "is-conversation" : ""}`}>
      <SiteAnnouncementBanner />
      <UpdateReady />
      <Sidebar />
      <PhoneBar />
      <ErrorBoundary area="main" resetKey={view === "chat" ? `chat:${selectedId ?? ""}` : view /* another bot leaves a display error of one chat */}>{view === "home" ? <HomeView /> : view === "developer" ? <Suspense fallback={ViewFallback}><DeveloperStudio /></Suspense> : view === "design" ? <Suspense fallback={ViewFallback}><DesignStudio /></Suspense> : view === "social" ? <Suspense fallback={ViewFallback}><SocialStudio /></Suspense> : view === "workflow" ? <Suspense fallback={ViewFallback}><WorkflowStudio /></Suspense> : view === "knowledge" ? <Suspense fallback={ViewFallback}><PixelKnowledgeView /></Suspense> : view === "apps" ? <Suspense fallback={ViewFallback}><PixelAppsView /></Suspense> : view === "agents" ? <Suspense fallback={ViewFallback}><PixelAgentsView /></Suspense> : view === "tasks" ? <Suspense fallback={ViewFallback}><PixelMissionsView /></Suspense> : view === "inbox" ? <Suspense fallback={ViewFallback}><InboxView /></Suspense> : view === "docs" ? (openCreationId ? <Suspense fallback={ViewFallback}><CreationPage key={openCreationId} id={openCreationId} versionId={openVersionId} /></Suspense> : <Suspense fallback={ViewFallback}><CreationsView /></Suspense>) : view === "today" ? <Suspense fallback={ViewFallback}><TodayView /></Suspense> : view === "command" ? <Suspense fallback={ViewFallback}><CommandView /></Suspense> : view === "surveillance" && sentinel ? <Suspense fallback={ViewFallback}><SurveillanceView /></Suspense> : view === "announcements" && author ? <Suspense fallback={ViewFallback}><AnnouncementsView /></Suspense> : <ChatView />}</ErrorBoundary>
      {activeArtifact && <WorkspaceDock active={activeArtifact}/>}
      {modal?.kind === "videoStudio" && <ErrorBoundary area="videoStudio" onClose={close}><Suspense fallback={null}><VideoStudio onClose={close} seed={modal.seed}/></Suspense></ErrorBoundary>}
      {modal?.kind === "designStudio" && <ErrorBoundary area="designStudio" onClose={close}><Suspense fallback={null}><CanvixStudio onClose={close}/></Suspense></ErrorBoundary>}
      {showSide && sideBots.map((id) => <ErrorBoundary key={id} area="side"><SideChat botId={id} /></ErrorBoundary>)}<ChatLayoutsHost />
      {showDetails && <ErrorBoundary area="details"><Suspense fallback={null}><DetailsPanel /></Suspense></ErrorBoundary>}
      {showThread && openThread && <ThreadPanel key={`${openThread.botId}:${openThread.seq}`} botId={openThread.botId} seq={openThread.seq} />}

      {appSettings && <ErrorBoundary area="settings" resetKey={appSettings}><Suspense fallback={null}><AppSettings section={appSettings} /></Suspense></ErrorBoundary>}
      {botSettings && <ErrorBoundary area="botSettings"><Suspense fallback={null}><BotSettings botId={botSettings.botId} tab={botSettings.tab} /></Suspense></ErrorBoundary>}
      {modal?.kind === "createBot" && <Suspense fallback={null}><CreateBotModal onClose={close} /></Suspense>}
      {modal?.kind === "createRoom" && <Suspense fallback={null}><CreateRoomModal onClose={close} /></Suspense>}
      {modal?.kind === "search" && <Suspense fallback={null}><CommandPalette onClose={close} /></Suspense>}
      {modal?.kind === "templates" && <Suspense fallback={null}><TemplatesModal key={modal.open ?? "gallery"} onClose={close} tab={modal.tab} open={modal.open} /></Suspense>}
      {modal?.kind === "catalogue" && <Suspense fallback={null}><CatalogueModal onClose={close} tab={modal.tab} /></Suspense>}
      {modal?.kind === "exportTemplate" && <Suspense fallback={null}><ExportTemplateModal onClose={close} sectionId={modal.sectionId} botIds={modal.botIds} /></Suspense>}
      {modal?.kind === "teamMdImport" && <Suspense fallback={null}><TeamMdImportModal onClose={close} /></Suspense>}
      {modal?.kind === "teamMdShare" && <Suspense fallback={null}><TeamMdShareModal onClose={close} sectionId={modal.sectionId} botIds={modal.botIds} /></Suspense>}
      {modal?.kind === "duplicate" && <Suspense fallback={null}><DuplicateBotModal key={modal.botId} botId={modal.botId} onClose={close} /></Suspense>}
      {modal?.kind === "connectors" && <Suspense fallback={null}><ConnectorsModal key={modal.prefill ? `${modal.prefill.botId}:${modal.prefill.seq}` : "all"} onClose={close} prefill={modal.prefill} catalogId={modal.catalogId} /></Suspense>}
      {viewerBotId && <Suspense fallback={null}><ComputerViewer key={viewerBotId} botId={viewerBotId} /></Suspense>}
      {relayViewerId && <Suspense fallback={null}><RelayViewer key={relayViewerId} deviceId={relayViewerId} /></Suspense>}

      {history && <Suspense fallback={null}><HistoryViewer key={`${history.botId}:${history.generation}:${history.seq}`} target={history} /></Suspense>}

      <Suspense fallback={null}><ChantierOverlay /><WorkBoardOverlay /></Suspense>
      <Onboarding /><BrandCopyPrompt />
      <ToastView toast={toast} />
      <AskDialogHost />
    </div>
  );
}

export function App() {
  // /telecharger is public (linked from the sign-in page): no session needed, no app shell.
  if (isDownloadPath()) return <Suspense fallback={<BootScreen />}><DownloadPage /></Suspense>;
  if (!isAppPath(window.location.pathname)) return <NotFound />; // audit 14
  return <MainApp />;
}

function MainApp() {
  const boot = useStore((s) => s.boot);
  const init = useStore((s) => s.init);
  const t = useT();
  // A "forgot password" or change-of-address link (/?reset=… or /?email_change=…), read once and removed from the address.
  const [link, setLink] = useState(takeLinkAction);
  // The e-mail verification link (/?verify_email=…, publicsignup.ts), read once and removed from the address.
  const [verifyToken, setVerifyToken] = useState(takeVerifyLink);
  // "Recevoir un lien de connexion par e-mail" (/?email_link=…) and the step after Google for a new hosted account.
  const [emailLink, setEmailLink] = useState(takeEmailLink);
  const [googleSignup, setGoogleSignup] = useState(takeGoogleSignup);
  const landing = useStore((s) => s.publicSignup.landing);
  // Mandatory e-mail verification (server publicsignup.ts): an unconfirmed account sees only the confirmation page.
  const unverified = useStore((s) => !!s.user?.emailUnverified);
  const [entry, setEntry] = useState<Entry>(entryFromUrl);
  const [connectBot, setConnectBot] = useState(() => {
    const params = new URLSearchParams(location.search);
    return params.get("connect") === "claude" ? params.get("bot") : null;
  });
  const target = useStore((s) => connectBot ? s.bots[connectBot] : undefined);
  useEffect(() => {
    const onPop = () => setEntry(entryFromUrl());
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  const goAuth = (mode: "login" | "signup", opts: { plan?: string } = {}) => {
    const url = new URL(location.href);
    url.hash = "";
    url.searchParams.set("auth", mode);
    if (opts.plan) url.searchParams.set("plan", opts.plan);
    history.pushState(null, "", `${url.pathname}${url.search}`);
    setEntry(mode);
    window.scrollTo(0, 0);
  };
  const goHome = () => { history.pushState(null, "", "/"); setEntry("landing"); };
  useEffect(() => {
    void init();
  }, [init]);
  // Once the shell is up, warm the main views' chunks on idle (warmMainViews above) so their first opening is fast.
  useEffect(() => {
    if (boot !== "ready") return;
    const w = window as unknown as { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void };
    if (w.requestIdleCallback) {
      const id = w.requestIdleCallback(() => warmMainViews(), { timeout: 4000 });
      return () => w.cancelIdleCallback?.(id);
    }
    const id = window.setTimeout(warmMainViews, 2500);
    return () => window.clearTimeout(id);
  }, [boot]);
  useEffect(() => {
    const url = new URL(location.href);
    const connect = url.searchParams.get("connect");
    if (boot !== "ready" || unverified || (connect !== "github" && connect !== "github-code")) return;
    useStore.getState().openModal({ kind: "connectors", catalogId: connect === "github-code" ? connect : "github-repositories" });
    url.searchParams.delete("connect");
    history.replaceState(history.state, "", url);
  }, [boot, unverified]);
  useEffect(() => {
    if (boot !== "ready" || unverified) return;
    const url = new URL(location.href);
    const s = useStore.getState();
    if (url.searchParams.get("studio") === "video") {
      s.openModal({kind:"videoStudio"});
      url.searchParams.delete("studio");
      history.replaceState(history.state, "", url);
      return;
    }
    const token = url.searchParams.get("artifact");
    if (!token || !/^[A-Za-z0-9_-]{16,64}$/.test(token)) {
      // A reload (or a phone restoring the tab) brings back the page that was open, if we are still in its conversation.
      const back = s.artifact ? null : recalledArtifact();
      if (!back) return;
      let live = true;
      api<{botId:string;title:string;token?:string}>("GET", "/pages/"+back.token+"/versions").then(project=>{
        const now = useStore.getState();
        if (!live || now.artifact || now.view !== "chat" || now.selectedId !== project.botId) return;
        now.showArtifact({token:project.token ?? back.token,title:project.title,botId:project.botId});
      }, ()=>{if(live)forgetArtifact();});
      return ()=>{live=false;};
    }
    let active = true;
    api<{botId:string;title:string;token?:string}>("GET", "/pages/"+token+"/versions").then(project=>{
      if (!active) return;
      s.selectBot(project.botId);
      s.showArtifact({token:project.token ?? token,title:project.title,botId:project.botId});
      url.searchParams.delete("artifact");
      history.replaceState(history.state, "", url);
    }, e=>{if(active)s.showToast(errText(e));});
    return ()=>{active=false;};
  }, [boot, unverified]);
  useEffect(() => useStore.subscribe((st, prev) => { if (st.artifact !== prev.artifact) rememberArtifact(st.artifact); }), []);
  // Back from the Paddle checkout (/?credits=success|cancel, server credits.ts): Settings → Credits says how it went.
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const v = params.get("credits") ?? params.get("subscription");
    if (boot === "ready" && (v === "success" || v === "cancel")) useStore.getState().openAppSettings("subscription");
  }, [boot]);
  useShortcuts();
  useSystemTheme();
  useDesktopBadge();
  useDesktopRelayOffer();

  if (boot === "loading" || boot === "unreachable") return <BootScreen lost={boot === "unreachable"} />;
  if (link?.kind === "reset") return <ResetPasswordPage token={link.token} onDone={() => setLink(null)} />;
  if (link?.kind === "emailChange") return <EmailConfirmPage token={link.token} />;
  if (verifyToken) return <VerifyEmailPage token={verifyToken} onDone={() => setVerifyToken(null)} />;
  if (emailLink) return <EmailLinkPage token={emailLink} onDone={() => setEmailLink(null)} />;
  if (googleSignup) return <GoogleSignupPage token={googleSignup} onDone={() => setGoogleSignup(null)} />;
  if (boot === "signedOut" && landing && entry === "landing") {
    return (
      <Suspense fallback={<BootScreen />}>
        <Landing onAuth={goAuth} />
      </Suspense>
    );
  }
  if (boot === "signedOut") return landing ? <SignIn key={entry} initialMode={entry === "signup" ? "signup" : "login"} onBack={goHome} /> : <SignIn />;
  if (unverified) return <VerifyEmailGate />;
  return <><Shell />{target?.kind === "agent" && !target.access &&
    <Suspense fallback={null}><ConnectFlow engine="claude-code" targetBotId={target.id} info={{ allowed: true, why: null, whyText: null, bots: [target], mainBotId: target.id }} onClose={() => setConnectBot(null)} /></Suspense>}
  </>;
}
