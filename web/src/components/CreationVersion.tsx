import { useEffect, useMemo, useState, type ReactNode } from "react";
import { api, errText } from "../api";
import { useT } from "../i18n";
import { renderMarkdown } from "../lib/markdown";
import { fileDownload, fileShape, fileSource, fileText } from "../lib/missionView";
import { fileSize } from "../lib/format";
import { getCreationVersion } from "../lib/workApi";
import type { CanvixInput } from "../lib/creative-graphics/persistence";
import type { CreationVersion, VersionFile } from "../types";
import { Icon } from "./Icon";
import { CanvixEditor } from "./CanvixEditor";
import { ErrorNote, Loading } from "./ui";

/**
 * One version of a création, shown with the viewers that already exist: pictures, videos and sounds from the library's
 * view route, a page's pinned version in its sandboxed preview (no same-origin: it can never reach the app), a render
 * from the trajectory's route, text files read as text (Markdown rendered through the app's sanitiser), anything else a
 * download. Each file says whether it is still there; a library file changed since the version says so too (versions
 * reference files, they do not copy them). The base of lot C's Atelier (Aperçu / Code / Versions).
 */
export function CreationVersionView({ creationId, botId, versionId }: { creationId: string; botId: string; versionId: string }) {
  const t = useT();
  const [version, setVersion] = useState<CreationVersion | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  useEffect(() => {
    let live = true;
    setVersion(null); setError(null);
    getCreationVersion(creationId, versionId).then((v) => { if (live) setVersion(v); }, (e: unknown) => { if (live) setError(errText(e)); });
    return () => { live = false; };
  }, [creationId, versionId, reloadKey]);
  if (error) return <ErrorNote>{error}</ErrorNote>;
  if (!version) return <Loading label={t("creation.version.loading")} />;
  if (!version.files.length) return <p className="muted">{t("creation.version.noFiles")}</p>;
  return (
    <ul className="version-files">
      {version.files.map((f, i) => <li key={`${f.kind}:${f.path}:${i}`}><VersionFileView botId={botId} creationId={creationId} versionId={version.id} f={f} files={version.files} onSaved={() => setReloadKey((k) => k + 1)} /></li>)}
    </ul>
  );
}

export function VersionFileView({ botId, creationId, versionId, f, files = [f], onSaved, pagePreview }: { botId: string; creationId: string; versionId?: string; f: VersionFile; files?: VersionFile[]; onSaved?: () => void; pagePreview?: ReactNode }) {
  const t = useT();
  const shape = fileShape(f);
  const src = fileSource(botId, creationId, f);
  const download = fileDownload(botId, f);
  const gone = f.available === false;
  // Freeze the opened version. A live creation update must not replace an unsaved Canvix draft.
  const [canvixInput, setCanvixInput] = useState<CanvixInput | null>(null);
  return (
    <figure className={`version-file is-${shape}${gone ? " is-gone" : ""}`}>
      <figcaption className="version-file-head">
        <Icon name={f.kind === "page" ? "globe" : shape === "image" ? "image" : shape === "video" ? "film" : "file"} size={15} />
        <span className="version-file-name truncate">{f.name || f.path}</span>
        {f.bytes != null && <span className="muted small">{fileSize(f.bytes)}</span>}
        {gone ? <span className="status-chip is-danger"><Icon name="alert" size={13} />{t("creation.file.gone")}</span>
          : <span className="status-chip is-ok"><Icon name="check" size={13} />{t("creation.file.available")}</span>}
        {download && !gone && <a className="btn btn-small btn-ghost" href={download} download><Icon name="download" size={14} />{t("creation.file.download")}</a>}
        {shape === "image" && src && !gone && versionId && <button type="button" className="btn btn-small btn-ghost" onClick={() => setCanvixInput({ imageUrl: src, preview: f, files, baseVersionId: versionId })}><Icon name="image" size={14} />{t("canvix.open")}</button>}
      </figcaption>
      {gone ? <p className="muted">{t("creation.file.goneText")}</p> : shape === "text" ? <VersionText botId={botId} f={f} /> : src && (
        shape === "image" ? <img className="version-media" src={src} alt={f.name || f.path} loading="lazy" decoding="async" />
        : shape === "video" ? <video className="version-media" src={src} controls preload="metadata" aria-label={f.name || f.path} />
        : shape === "audio" ? <audio src={src} controls preload="metadata" aria-label={f.name || f.path} />
        : shape === "page" ? pagePreview ?? <iframe className="version-page" src={src} title={f.name || f.path} sandbox="allow-scripts" loading="lazy" referrerPolicy="no-referrer" />
        : null
      )}
      {canvixInput && <CanvixEditor input={canvixInput} title={canvixInput.preview.name || canvixInput.preview.path} botId={botId} creationId={creationId} onClose={() => setCanvixInput(null)} onSaved={onSaved} />}
    </figure>
  );
}

/** A text file of the library, as it is now; when it changed since the version, that is said above it. */
function VersionText({ botId, f }: { botId: string; f: VersionFile }) {
  const t = useT();
  const [text, setText] = useState<{ text: string; version: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    const url = fileText(botId, f);
    if (url) api<{ text: string; version: string }>("GET", url.slice(4)).then((r) => { if (live) setText(r); }, (e: unknown) => { if (live) setError(errText(e)); });
    return () => { live = false; };
  }, [botId, f]);
  const md = /\.(md|markdown)$/i.test(f.path);
  const html = useMemo(() => (text && md ? renderMarkdown(text.text) : ""), [text, md]);
  if (error) return <ErrorNote>{error}</ErrorNote>;
  if (!text) return <Loading />;
  return (
    <>
      {f.digest && text.version !== f.digest && <p className="dest-note"><Icon name="info" size={14} />{t("creation.file.changed")}</p>}
      {md ? <div className="md version-text" dangerouslySetInnerHTML={{ __html: html }} /> : <pre className="version-text"><code>{text.text}</code></pre>}
    </>
  );
}
