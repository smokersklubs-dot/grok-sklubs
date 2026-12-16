import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { api, enc, errText } from "../api";
import { useT } from "../i18n";
import { fileTree, indent, isEditable, type TreeNode } from "../lib/atelier";
import { leaveArtifactFile } from "../lib/reactArtifact";
import type { Atelier } from "../lib/useAtelier";
import { useStore } from "../store";
import type { CreationDetail, VersionFile } from "../types";
import { Icon } from "./Icon";
import { ReactArtifactEditor } from "./ReactArtifactEditor";
import { ErrorNote, Loading } from "./ui";

/**
 * The Atelier's « Code » tab: the files of the base version in a tree (folders first), and the selected one in the code
 * editor — the library's text files are edited here (a light editor: line numbers, monospace, Tab indents, Échap then
 * Tab leaves); a published page that is a React artifact opens the app's own source editor (ReactArtifactEditor, with
 * its compile errors and « Enregistrer » to retry), any other page its workshop (ArtifactPanel); other files are not
 * text and only show in Aperçu.
 */
export function AtelierCode({ cr, a }: { cr: CreationDetail; a: Atelier }) {
  const t = useT();
  const files = a.base?.files ?? [];
  const firstEditable = files.find(isEditable) ?? files.find((f) => f.kind === "page") ?? files[0];
  const [path, setPath] = useState<string | null>(null);
  const selected = files.find((f) => f.path === path) ?? firstEditable;
  const pick = (next: string) => {
    if (next === selected?.path) return;
    leaveArtifactFile(selected?.pageToken, () => {
      a.setPageDirty(false);
      setPath(next);
    });
  };
  const tree = useMemo(() => fileTree(files.map((f) => f.path)), [files]);
  if (a.baseError) return <ErrorNote>{a.baseError}</ErrorNote>;
  if (!a.base) return a.baseVersionId ? <Loading label={t("creation.version.loading")} /> : <p className="muted">{t("creations.noVersion")}</p>;
  if (!files.length) return <p className="muted">{t("creation.version.noFiles")}</p>;
  return (
    <div className={`atelier-code${files.length > 1 ? " has-tree" : ""}`}>
      {files.length > 1 && (
        <nav className="atelier-tree" aria-label={t("atelier.files")}>
          <FileTree nodes={tree} selected={selected?.path ?? null} changed={a.changed} onPick={pick} files={files} />
        </nav>
      )}
      <div className="atelier-code-main">
        {selected && <FileCode key={selected.path} cr={cr} a={a} f={selected} />}
      </div>
    </div>
  );
}

function FileTree({ nodes, selected, changed, onPick, files }: { nodes: TreeNode[]; selected: string | null; changed: string[]; onPick: (p: string) => void; files: VersionFile[] }) {
  const t = useT();
  return (
    <ul className="atelier-tree-list">
      {nodes.map((n) => n.file ? (
        <li key={n.path}>
          <button type="button" className={`atelier-tree-file${n.path === selected ? " is-active" : ""}`} aria-current={n.path === selected ? "true" : undefined} onClick={() => onPick(n.path)} title={n.path}>
            <Icon name={files.find((f) => f.path === n.path)?.kind === "page" ? "globe" : "file"} size={14} />
            <span className="truncate">{n.name}</span>
            {changed.includes(n.path) && <span className="atelier-dot" aria-label={t("atelier.save.unsaved")} />}
          </button>
        </li>
      ) : (
        <li key={n.path} className="atelier-tree-folder">
          <span className="atelier-tree-folder-name"><Icon name="folder" size={14} />{n.name}</span>
          <FileTree nodes={n.children} selected={selected} changed={changed} onPick={onPick} files={files} />
        </li>
      ))}
    </ul>
  );
}

function FileCode({ cr, a, f }: { cr: CreationDetail; a: Atelier; f: VersionFile }) {
  const t = useT();
  if (f.kind === "page") return <PageCode cr={cr} a={a} f={f} />;
  if (!isEditable(f)) return <p className="muted atelier-not-text"><Icon name="info" size={14} />{f.available === false ? t("creation.file.goneText") : t("atelier.notText")}</p>;
  const opened = a.texts[f.path];
  if (!opened) return <Loading />;
  if ("error" in opened) return <div className="atelier-error"><ErrorNote>{opened.error}</ErrorNote><button type="button" className="btn btn-small" onClick={a.retryText}><Icon name="refresh" size={14} />{t("cap.action.retry")}</button></div>;
  if (opened.text === null) return <p className="muted">{t("creation.file.goneText")}</p>;
  return (
    <>
      {!opened.exact && <p className="dest-note"><Icon name="info" size={14} />{t("atelier.notExact")}</p>}
      <CodeEditor label={t("atelier.editing", { file: f.path })} value={a.textOf(f.path) ?? ""} readOnly={a.state === "readonly" || a.state === "saving"} onChange={(text) => a.edit(f.path, text)} />
    </>
  );
}

/**
 * A light code editor: a textarea with its line numbers beside it (scrolled together), monospace, no wrapping, Tab and
 * Shift+Tab indent or outdent the lines (lib/atelier.ts indent); after Échap, Tab moves the focus out as usual.
 */
export function CodeEditor({ label, value, onChange, readOnly }: { label: string; value: string; onChange: (v: string) => void; readOnly?: boolean }) {
  const t = useT();
  const id = useId();
  const area = useRef<HTMLTextAreaElement>(null);
  const gutter = useRef<HTMLPreElement>(null);
  const escaped = useRef(false);
  const pending = useRef<{ start: number; end: number } | null>(null);
  const lines = value.split("\n").length;
  useEffect(() => {
    const p = pending.current;
    if (p && area.current) { area.current.setSelectionRange(p.start, p.end); pending.current = null; }
  }, [value]);
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Escape") { escaped.current = true; return; }
    if (e.key !== "Tab" || readOnly || escaped.current || e.ctrlKey || e.metaKey || e.altKey) { escaped.current = false; return; }
    e.preventDefault();
    const el = e.currentTarget;
    const r = indent(el.value, el.selectionStart, el.selectionEnd, e.shiftKey);
    pending.current = { start: r.start, end: r.end };
    onChange(r.text);
  };
  return (
    <div className="code-editor">
      <label className="field-label" htmlFor={id}>{label}</label>
      <div className="code-editor-box">
        <pre className="code-editor-gutter" ref={gutter} aria-hidden="true">{Array.from({ length: lines }, (_, i) => i + 1).join("\n")}</pre>
        <textarea id={id} ref={area} className="code-editor-area" value={value} readOnly={readOnly} spellCheck={false} autoCapitalize="off" autoCorrect="off" autoComplete="off" wrap="off"
          aria-describedby={`${id}-hint`} onChange={(e) => onChange(e.target.value)} onKeyDown={onKey}
          onScroll={(e) => { if (gutter.current) gutter.current.scrollTop = e.currentTarget.scrollTop; }} />
      </div>
      <p id={`${id}-hint`} className="field-hint">{t("atelier.editorHint", { n: lines })}</p>
    </div>
  );
}

/** A published page of the version: a React artifact in its source editor, any other page in its workshop. */
function PageCode({ cr, a, f }: { cr: CreationDetail; a: Atelier; f: VersionFile }) {
  const t = useT();
  const [info, setInfo] = useState<{ react: boolean; latest: number | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    if (!f.pageToken || !cr.access.owner) return;
    api<{ files: string[]; versions: { id: number }[] }>("GET", `/pages/${enc(f.pageToken)}/versions`).then(
      (r) => { if (live) setInfo({ react: r.files.includes("artifact-project.json"), latest: r.versions[0]?.id ?? null }); },
      (e: unknown) => { if (live) setError(errText(e)); },
    );
    return () => { live = false; };
  }, [f.pageToken, cr.access.owner]);
  const openWorkshop = () => { if (f.pageToken) { useStore.getState().selectBot(cr.botId); useStore.getState().showArtifact({ token: f.pageToken, title: f.name || f.path, botId: cr.botId }); } };
  if (!f.pageToken || f.pageVersion == null) return <p className="muted">{t("creation.file.goneText")}</p>;
  if (!cr.access.owner) return <p className="muted"><Icon name="lock" size={14} />{t("atelier.save.readonly")}</p>;
  if (error) return <ErrorNote>{error}</ErrorNote>;
  if (!info) return <Loading />;
  if (!info.react) return (
    <div className="atelier-page-code">
      <p className="muted">{t("atelier.pageWorkshop")}</p>
      <button type="button" className="btn btn-small" onClick={openWorkshop}><Icon name="panel" size={14} />{t("pages.openWorkshop")}</button>
    </div>
  );
  const current = info.latest === f.pageVersion;
  return (
    <>
      {!current && <p className="dest-note"><Icon name="info" size={14} />{t("atelier.pageNewer")}</p>}
      <ReactArtifactEditor token={f.pageToken} versionId={f.pageVersion} editable={current && a.state !== "conflict" && a.state !== "saving"} newerVersion={false}
        onDirtyChange={a.setPageDirty} onCurrent={() => undefined} onSaved={() => void a.savePage(t("atelier.pageSummary", { file: f.name || f.path }))} />
    </>
  );
}
