import { ArtifactFrame } from "./ArtifactFrame";
import { ArtifactCollaboration } from "./ArtifactCollaboration";
import { ArtifactRuntimePreview } from "./ArtifactRuntimePreview";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { StudioEditor } from "./StudioEditor";
import { ReactArtifactEditor } from "./ReactArtifactEditor";
import { mayLeaveArtifact } from "../lib/reactArtifact";
import { Icon } from "./Icon";
import { api, errText } from "../api";
import { useLocale, useT } from "../i18n";
import type { ProjectHandoff } from "../../../server/src/clientshared/projecthandoff";
import { videoHandoffWords } from "../../../server/src/clientshared/projecthandoffwords";
import { matchesVideoProject } from "../lib/projectHandoff";
import { useStore } from "../store";
import type { Row } from "../types";
import { ConfirmButton, ErrorNote, Loading } from "./ui";
import { PageSafety } from "./PageSafety";
import { InstallAppButton } from "./InstallAppButton";

interface Version {
  id: number;
  n: number;
  preview: string;
}
interface Project {
  artifact?: boolean;
  token?: string;
  title: string;
  botId: string;
  name: string;
  studioMp4?: boolean;
  versions: Version[];
  files: string[];
}

interface ArtifactPanelProps {
  token: string;
  title: string;
  botId?: string;
  thread?: number;
  readOnly?: boolean;
  handoff?: ProjectHandoff;
  handoffRequest?: number;
}

export function ArtifactPanel(props: ArtifactPanelProps) {
  const revision=props.handoff?.version.kind==="revision"?props.handoff.version.value:undefined;
  return <ArtifactPanelContent key={props.token+":"+(props.handoffRequest??revision??"live")} {...props} />;
}

function ArtifactPanelContent({
  token: originalToken,
  title,
  botId,
  thread,
  readOnly,
  handoff,
}: ArtifactPanelProps) {
  const [token, setToken] = useState(originalToken);
  const t = useT();
  const words=videoHandoffWords(useLocale());
  const verified=useRef(false);
  const revision = useStore((s) => s.pageChanges[token] ?? 0);
  const live = useStore((s) => (botId ? s.live[botId] : undefined));
  const [project, setProject] = useState<Project | null>(null);
  const [selected, setSelected] = useState(0);
  const [request, setRequest] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [retry, setRetry] = useState(0);
  const [mode, setMode] = useState<"preview" | "code">("preview");
  const [editorDirty, setEditorDirty] = useState(false);
  const [heldVersion, setHeldVersion] = useState<Version | null>(null);
  const tabsId = useId();
  const base = `/pages/${encodeURIComponent(token)}`;
  useEffect(() => {
    let active = true;
    setLoadError("");
    api<Project>("GET", base + "/versions",undefined,undefined,handoff?.ownerId).then(
      (data) => {
        if (active) {
          if(handoff){
            const sameOwner=useStore.getState().user?.id===handoff.ownerId;
            if(!sameOwner||data.token!==handoff.projectId||data.botId!==botId||data.artifact!==true||!data.files?.includes("studio.json")||(!verified.current&&!matchesVideoProject(handoff,useStore.getState().user?.id,data))){setProject(null);setLoadError(words.changed);return;}
            verified.current=true;
          }
          if (data.token && data.token !== token) {
            const next = data.token;
            const reopen = () => { if (mayLeaveArtifact(token, reopen)) { setToken(next); setProject(null); currentVersion(); } };
            reopen();
          } else setProject(data);
        }
      },
      (e) => {
        if (active) {
          setLoadError(errText(e));
        }
      },
    );
    return () => {
      active = false;
    };
  }, [base, revision, retry]);
  const current = project?.versions[0];
  // A bot may save a new version while its owner edits. Keep the source version visible until the owner decides.
  const version = heldVersion ?? project?.versions.find((v) => v.id === selected) ?? current;
  const canEdit = !readOnly && botId && botId === project?.botId && version?.id === current?.id;
  const canReadSource = !readOnly && botId && botId === project?.botId && (project?.files.includes("artifact-project.json") || editorDirty);
  const chooseVersion = (id: number) => {
    if (id === version?.id || !mayLeaveArtifact(token, () => chooseVersion(id))) return;
    setHeldVersion(null); setEditorDirty(false);
    setSelected(id === current?.id ? 0 : id);
  };
  const currentVersion = () => { setHeldVersion(null); setEditorDirty(false); setSelected(0); setRetry((n) => n + 1); };
  const restore = async () => {
    if (!version || !mayLeaveArtifact(token, () => void restore())) return;
    setError("");
    try { await api("POST", `${base}/versions/${version.id}/restore`, { expectedVersionId: current?.id }); currentVersion(); }
    catch (e) { setError(errText(e)); }
  };
  const send = async (event: FormEvent) => {
    event.preventDefault();
    if (!canEdit || !project || !request.trim() || busy || editorDirty) return;
    setBusy(true);
    setError("");
    try {
      const { row } = await api<{ row: Row }>("POST", `/bots/${botId}/messages`, {
        text: request.trim(), thread, artifact: token, artifactVersion: current?.id,
      });
      useStore.getState().addRows(botId, [row]);
      setRequest("");
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  };
  const isStudio = !!project && !!version && /^artifact-video-[a-f0-9-]{36}$/.test(project.name) && project.files.includes("studio.json");
  // The share button sits in the tools row of a video project: one slim line of chrome instead of two.
  const collaboration = project?.artifact && !readOnly && botId === project.botId ? <ArtifactCollaboration key={token} token={token} title={project.title} /> : null;
  return (
    <aside className={"artifact-content" + (isStudio ? " is-studio" : "")} aria-label={project?.title || title}>
      <header className="dock-head">
        <Icon name="panel" size={18} />
        <strong>{project?.title || title}</strong>
      </header>
      {loadError && (
        <div className="artifact-tools">
          <ErrorNote>{loadError}</ErrorNote>
          <button className="btn" onClick={() => setRetry(retry + 1)}>
            {t("localTools.retry")}
          </button>
        </div>
      )}
      {!project ? (
        loadError ? null : <Loading />
      ) : (
        <>
          <div className="artifact-tools">
            {version && (
              <label>
                {t("pagePreview.versions")}{" "}
                <select
                  className="input"
                  value={version.id}
                  onChange={(e) => chooseVersion(Number(e.target.value))}
                >
                  {!project.versions.some((v) => v.id === version.id) && <option value={version.id}>{t("pages.versionN", { n: version.n })}</option>}
                  {project.versions.map((v) => (
                    <option key={v.id} value={v.id}>
                      {t("pages.versionN", { n: v.n })}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <a
              className="btn btn-small"
              href={`/api${base}/export?format=zip${version ? "&version=" + version.id : ""}`}
              download
            >
              {t("artifact.export")}
            </a>
            {/* ART-08: install (desktop app) or open alone (browser), here too: this panel is where the app is built. */}
            {project.artifact && !readOnly && !isStudio && botId === project.botId && <InstallAppButton token={token} title={project.title} />}
            {isStudio && collaboration}
            {!readOnly && botId && botId === project.botId && version && version.id !== current?.id && <ConfirmButton className="btn btn-small" label={t("pages.restore")} confirmLabel={t("pages.restoreConfirm")} busyLabel="…" onConfirm={restore} />}
          </div>
          <PageSafety token={token} links={false} />
          {!isStudio && collaboration}
          {canReadSource && version ? (
            <>
              <div className="react-artifact-tabs" role="tablist" aria-label={t("reactArtifact.views")}>
                {(["preview", "code"] as const).map((tab) => <button type="button" className="btn btn-small" key={tab} role="tab" id={`${tabsId}-${tab}`} aria-controls={`${tabsId}-${tab}-panel`} aria-selected={mode === tab} tabIndex={mode === tab ? 0 : -1} onClick={() => setMode(tab)} onKeyDown={(e) => {
                  if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) {
                    e.preventDefault();
                    const next = e.key === "Home" ? "preview" : e.key === "End" ? "code" : mode === "preview" ? "code" : "preview";
                    setMode(next); document.getElementById(`${tabsId}-${next}`)?.focus();
                  }
                }}>{t(tab === "preview" ? "reactArtifact.preview" : "reactArtifact.code")}{tab === "code" && editorDirty ? " *" : ""}</button>)}
              </div>
              <div className="react-artifact-pane" role="tabpanel" id={`${tabsId}-preview-panel`} aria-labelledby={`${tabsId}-preview`} hidden={mode !== "preview"}>
                <ArtifactRuntimePreview token={token} enabled={!!canEdit} botId={botId} thread={thread} src={version.preview} title={project.title} active={mode === "preview"}/>
              </div>
              <div className="react-artifact-pane" role="tabpanel" id={`${tabsId}-code-panel`} aria-labelledby={`${tabsId}-code`} hidden={mode !== "code"}>
                <ReactArtifactEditor token={token} versionId={version.id} editable={!!canEdit} newerVersion={version.id !== current?.id && editorDirty} onDirtyChange={(dirty) => {
                  setEditorDirty(dirty); setHeldVersion(dirty ? version : null);
                }} onCurrent={currentVersion} onSaved={() => { currentVersion(); setMode("preview"); }} />
              </div>
            </>
          ) : version && /^artifact-video-[a-f0-9-]{36}$/.test(project.name) && project.files.includes("studio.json") ? (
            <StudioEditor
              bot={project.botId}
              name={project.name}
              preview={version.preview}
              version={version.id}
              thread={thread}
              mp4={project.studioMp4 && !readOnly}
              editable={!!canEdit}
              onSaved={currentVersion}
              artifactToken={token}
            />
          ) : version && project.artifact && canEdit ? (
            <ArtifactFrame token={token} src={version.preview} title={project.title} botId={botId} thread={thread}/>
          ) : (
            <iframe
              className="artifact-canvas"
              src={version?.preview ?? `/p/${token}`}
              sandbox="allow-scripts allow-forms"
              referrerPolicy="no-referrer"
              title={project.title}
            />
          )}
          {canEdit && (
            <form className="artifact-edit" onSubmit={send}>
              <textarea
                className="input"
                rows={2}
                maxLength={16000}
                aria-label={t("artifact.change")}
                placeholder={t("artifact.change")}
                value={request}
                onChange={(e) => setRequest(e.target.value)}
              />
              <button className="btn btn-primary" disabled={busy || !request.trim() || editorDirty}>
                {t("thread.send")}
              </button>
            </form>
          )}
          {editorDirty && <p className="artifact-state" role="status">{t("reactArtifact.unsavedHint")}</p>}
          {live?.running && (
            <p className="artifact-state" role="status">
              {t("artifact.botWorking")}
            </p>
          )}
          <ErrorNote>{error}</ErrorNote>
        </>
      )}
    </aside>
  );
}
