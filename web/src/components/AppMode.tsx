import { useEffect, useState } from "react";
import { api } from "../api";
import { useStore } from "../store";
import { useT } from "../i18n";
import { ArtifactFrame } from "./ArtifactFrame";
import { Icon } from "./Icon";
import { Loading } from "./ui";

/**
 * ART-08 — a creation opened as an application: `/?app=<token>`, shown alone in its own window by the desktop app
 * (companion/src/main/installed-apps.js) or in a browser tab. It is the same signed-in app and the same preview as in
 * the Atelier (ArtifactFrame: its window.sklubot data, chat and connector requests, approvals and limits unchanged),
 * without the rest of Sklubot around it. The server decides who may open it (GET /pages/:token/versions: the owner);
 * the latest saved version is always the one shown, so an update made from the chat or the Atelier appears on the
 * next opening, and the app's data never lives in this window.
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

type State = { kind: "loading" } | { kind: "ready"; project: Project } | { kind: "missing" };

export function AppMode({ token }: { token: string }) {
  const t = useT();
  const boot = useStore((s) => s.boot);
  const account = useStore((s) => s.user?.id);
  const revision = useStore((s) => s.pageChanges[token] ?? 0);
  const [state, setState] = useState<State>({ kind: "loading" });

  useEffect(() => { void useStore.getState().init(); }, []);
  useEffect(() => {
    if (boot !== "ready" || !account) return;
    const controller = new AbortController();
    api<Project>("GET", `/pages/${encodeURIComponent(token)}/versions`, undefined, controller.signal, account).then(
      (project) => { if (!controller.signal.aborted) setState(project.artifact && project.versions[0]?.preview ? { kind: "ready", project } : { kind: "missing" }); },
      () => { if (!controller.signal.aborted) setState({ kind: "missing" }); },
    );
    return () => controller.abort();
  }, [boot, account, token, revision]);

  const title = state.kind === "ready" ? state.project.title || t("appMode.untitled") : t("appMode.untitled");
  useEffect(() => { document.title = title; }, [title]);

  if (boot === "loading" || (boot === "ready" && state.kind === "loading")) return <div className="app-mode app-mode-center"><Loading /></div>;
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
  const first = state.project.versions[0];
  return (
    <div className="app-mode" role="main">
      <header className="app-mode-bar">
        <span className="app-mode-title">{title}</span>
        <a className="btn btn-small btn-ghost" href="/" title={t("appMode.openSklubot")}><Icon name="home" size={14} />{t("appMode.openSklubot")}</a>
      </header>
      <ArtifactFrame className="app-mode-frame" token={token} src={first.preview} botId={state.project.botId} title={title} />
    </div>
  );
}
