import { useEffect, useState } from "react";
import { api, ApiError } from "../api";
import { guestPreview, guestRoles, type Collaboration } from "../lib/artifactCollaboration";
import { useStore } from "../store";
import { scopedAppState } from "../lib/appManager";
import { useT } from "../i18n";
import { ArtifactFrame } from "./ArtifactFrame";
import { Icon } from "./Icon";
import { BootScreen } from "./BootScreen";
import { Loading } from "./ui";

/**
 * ART-08 — a creation opened as an application: `/?app=<token>`, shown alone in its own window by the desktop app
 * (companion/src/main/installed-apps.js) or in a browser tab. It is the same signed-in app and the same preview as in
 * the Atelier (ArtifactFrame: its window.sklubot data, chat and connector requests, approvals and limits unchanged),
 * without the rest of Sklubot around it. The server decides who may open it: the owner (GET /pages/:token/versions),
 * or — ART-14 — a person the owner invited (GET /pages/:token/collaboration, artifact_grants), who gets the same guest
 * preview as in « Shared with me » (ArtifactFrame guest: no chat or connector requests). Revoking the invitation makes
 * the server refuse both, so the next opening shows « not available ». The latest saved version is always the one
 * shown, so an update made from the chat or the Atelier appears on the next opening, and the app's data never lives
 * in this window.
 */
const TOKEN = /^[A-Za-z0-9_-]{12,64}$/;

export function appModeToken(search: string): string | null {
  const v = new URLSearchParams(search).get("app");
  return v && TOKEN.test(v) ? v : null;
}

interface Project {
  botId: string;
  title?: string;
  artifact: boolean;
  versions: { id: number; current: boolean; preview: string }[];
}

/** What the window shows: the owner's latest preview (with its agent) or an invited person's guest preview. */
interface Shown { title?: string; preview: string; botId?: string; guest: boolean }
type State = { kind: "loading" } | { kind: "ready"; account: string; token: string; app: Shown } | { kind: "missing"; account: string; token: string };

/** Owner first; on a refusal, the invitation (a guest role only, and only a signed guest link for this page). */
async function loadApp(token: string, signal: AbortSignal, account: string): Promise<Shown | null> {
  const path = `/pages/${encodeURIComponent(token)}`;
  try {
    const project = await api<Project>("GET", `${path}/versions`, undefined, signal, account);
    const first = project.artifact ? project.versions[0]?.preview : undefined;
    return first ? { title: project.title, preview: first, botId: project.botId, guest: false } : null;
  } catch (e) {
    if (!(e instanceof ApiError) || ![403, 404].includes(e.status)) throw e;
  }
  const info = await api<Collaboration>("GET", `${path}/collaboration`, undefined, signal, account);
  if (!guestRoles.some((r) => r === info.role)) return null;
  const preview = guestPreview(info.preview, location.origin, token, info.version);
  return preview ? { title: info.title, preview, guest: true } : null;
}

export function AppMode({ token }: { token: string }) {
  const t = useT();
  const boot = useStore((s) => s.boot);
  const account = useStore((s) => s.user?.id);
  const revision = useStore((s) => s.pageChanges[token] ?? 0);
  const [loaded, setState] = useState<State>({ kind: "loading" });
  // React effects run after rendering: never show the previous account/token during the next request.
  const state: State = scopedAppState(loaded, account, token);

  useEffect(() => { void useStore.getState().init(); }, []);
  useEffect(() => {
    if (boot !== "ready" || !account) { setState({ kind: "loading" }); return; }
    const controller = new AbortController();
    loadApp(token, controller.signal, account).then(
      (app) => { if (!controller.signal.aborted) setState(app ? { kind: "ready", account, token, app } : { kind: "missing", account, token }); },
      () => { if (!controller.signal.aborted) setState({ kind: "missing", account, token }); },
    );
    return () => controller.abort();
  }, [boot, account, token, revision]);

  const title = state.kind === "ready" ? state.app.title || t("appMode.untitled") : t("appMode.untitled");
  useEffect(() => { document.title = title; }, [title]);

  if (boot === "unreachable") return <BootScreen lost />;
  if (boot === "loading" || (boot === "ready" && account && state.kind === "loading")) return <div className="app-mode app-mode-center"><Loading /></div>;
  if (boot === "signedOut") {
    return (
      <div className="app-mode app-mode-center" role="main">
        <p>{t("appMode.signIn")}</p>
        <a className="btn" href="/">{t("appMode.openSklubot")}</a>
      </div>
    );
  }
  if (state.kind !== "ready") {
    return (
      <div className="app-mode app-mode-center" role="main">
        <p>{t("appMode.missing")}</p>
        <a className="btn btn-ghost" href="/">{t("appMode.openSklubot")}</a>
      </div>
    );
  }
  const app = state.app;
  return (
    <div className="app-mode" role="main">
      <header className="app-mode-bar">
        <span className="app-mode-title">{title}</span>
        <a className="btn btn-small btn-ghost" href="/" title={t("appMode.openSklubot")}><Icon name="home" size={14} />{t("appMode.openSklubot")}</a>
      </header>
      {app.guest
        ? <ArtifactFrame className="app-mode-frame" guest={true} token={token} src={app.preview} title={title} />
        : <ArtifactFrame className="app-mode-frame" token={token} src={app.preview} botId={app.botId} title={title} />}
    </div>
  );
}
