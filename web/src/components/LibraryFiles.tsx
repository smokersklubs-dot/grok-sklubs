/**
 * Platform item 7 — the bot's files in the details panel: each file opens in a viewer (pictures, PDF and video shown,
 * text files editable with « Enregistrer », earlier versions listed and restorable) with « Précédent » / « Suivant »
 * across the folder (and ← / →); a row's menu renames or moves (one path field), extracts a .zip / .tar / .tgz into a
 * new folder, or deletes (asks; « Annuler » then stands where the file was, or the question says that it is final); « Nouveau dossier » above the list. Server: server/src/botfileops.ts.
 */
import { useEffect, useRef, useState } from "react";
import { KEPT_COPY_MAX_BYTES } from "../../../server/src/clientshared/keptfiles";
import { api, enc, errText } from "../api";
import { useT, type Key } from "../i18n";
import { fileSize, relTime } from "../lib/format";
import type { Bot, FileEntry } from "../types";
import { Icon } from "./Icon";
import { ConfirmButton, ErrorNote, IconButton, Menu, MenuItem, useDialogFocus, useEscape } from "./ui";
import { OFFICE_FILE, OfficeView } from "./OfficeView";
import "./LibraryFiles.css";

const isArchive = (n: string) => /\.(zip|tar|tgz|tar\.gz)$/i.test(n);
const kindOf = (n: string): "image" | "video" | "pdf" | "text" | "office" | "other" =>
  OFFICE_FILE.test(n) ? "office" : /\.(png|jpe?g|gif|webp|heic|heif)$/i.test(n) ? "image" : /\.(mp4|webm)$/i.test(n) ? "video" : /\.pdf$/i.test(n) ? "pdf"
    : /\.(txt|md|markdown|csv|tsv|json|ya?ml|toml|ini|log|html?|css|js|mjs|ts|tsx|jsx|py|sh|xml|svg|sql|env\.example|conf)$/i.test(n) ? "text" : "other";

/** A file deleted here whose copy can be put back: its row in the list, and the copy's id. */
interface Gone { rel: string; name: string; at: number; id: string }

export function LibraryList({ bot, path, entries, onOpenDir, reload }: { bot: Bot; path: string; entries: FileEntry[]; onOpenDir: (p: string) => void; reload: () => void }) {
  const t = useT();
  const join = (name: string) => (path ? `${path}/${name}` : name);
  const files = entries.filter((e) => !e.dir);
  const [viewing, setViewing] = useState<number | null>(null);
  const [menu, setMenu] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<{ from: string; to: string } | null>(null);
  const [newFolder, setNewFolder] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [gone, setGone] = useState<Gone[]>([]);
  const rows: (FileEntry | Gone)[] = [...entries];
  for (const g of gone) if (g.rel === join(g.name) && !entries.some((e) => e.name === g.name)) rows.splice(g.at, 0, g);
  const post = async (p: string, body: unknown) => {
    setError(null); setNote(null);
    try { const r = await api<{ folder?: string; kept?: string | null }>("POST", `/bots/${enc(bot.id)}/files/${p}`, body); reload(); return r; } catch (e) { setError(errText(e)); return null; }
  };
  return (
    <div className="lib">
      {entries.length > 0 && <div className="lib-bar">
        {newFolder === null ? (
          <button type="button" className="btn btn-small" onClick={() => setNewFolder("")}><Icon name="folder" size={14} /> {t("lib.newFolder")}</button>
        ) : (
          <form className="field-inline" onSubmit={(e) => { e.preventDefault(); if (newFolder.trim()) void post("folder", { path: join(newFolder.trim()) }).then((r) => r && setNewFolder(null)); }}>
            <input className="input" autoFocus aria-label={t("lib.folderName")} placeholder={t("lib.folderName")} value={newFolder} maxLength={200} onChange={(e) => setNewFolder(e.target.value)} />
            <button type="submit" className="btn btn-small btn-primary">{t("lib.create")}</button>
            <button type="button" className="btn btn-small" onClick={() => setNewFolder(null)}>{t("common.cancel")}</button>
          </form>
        )}
      </div>}
      <ul className="list">
        {rows.map((f) => {
          if ("rel" in f) return (
            <li key={f.id} className="file-row lib-gone">
              <span className="muted small" role="status">{t("lib.deleted", { name: f.name })}</span>
              <button type="button" className="btn btn-small" aria-label={`${t("common.undo")} — ${f.name}`} onClick={() => void post("versions/restore", { path: f.rel, id: f.id }).then((r) => r && setGone((all) => all.filter((g) => g !== f)))}>{t("common.undo")}</button>
            </li>
          );
          const rel = join(f.name);
          if (renaming?.from === rel) return (
            <li key={f.name} className="file-row lib-rename">
              <form className="field-inline" onSubmit={(e) => { e.preventDefault(); void post("move", { from: rel, to: renaming.to.trim() }).then((r) => r && setRenaming(null)); }}>
                <input className="input mono" autoFocus aria-label={t("lib.newPath")} value={renaming.to} maxLength={1000} onChange={(e) => setRenaming({ from: rel, to: e.target.value })} />
                <button type="submit" className="btn btn-small btn-primary">{t("lib.renameOk")}</button>
                <button type="button" className="btn btn-small" onClick={() => setRenaming(null)}>{t("common.cancel")}</button>
              </form>
              <p className="field-hint">{t("lib.renameHint")}</p>
            </li>
          );
          return (
            <li key={f.name} className="file-row lib-row">
              <button type="button" className="list-row list-row-btn" onClick={() => (f.dir ? onOpenDir(rel) : setViewing(files.indexOf(f)))} title={f.dir ? t("library.open", { name: f.name }) : t("lib.view", { name: f.name })}>
                <Icon name={f.dir ? "folder" : kindOf(f.name) === "image" ? "image" : "file"} size={18} />
                <span className="list-row-text">
                  <span className="list-row-title truncate">{f.name}</span>
                  <span className="list-row-sub">{f.dir ? t("library.folder") : fileSize(f.size)} · {relTime(f.modifiedAt)}</span>
                </span>
              </button>
              <span className="lib-menu-wrap">
                <IconButton icon="more" size={15} label={t("lib.actions", { name: f.name })} onClick={() => setMenu(menu === rel ? null : rel)} />
                <Menu open={menu === rel} onClose={() => setMenu(null)} align="right" label={t("lib.actions", { name: f.name })}>
                  {!f.dir && <MenuItem icon="download" onClick={() => { setMenu(null); window.location.assign(`/api/bots/${bot.id}/files/download?path=${enc(rel)}`); }}>{t("attach.download")}</MenuItem>}
                  <MenuItem icon="edit" onClick={() => { setMenu(null); setRenaming({ from: rel, to: rel }); }}>{t("lib.rename")}</MenuItem>
                  {!f.dir && isArchive(f.name) && <MenuItem icon="folder" onClick={() => { setMenu(null); void post("extract", { path: rel, confirm: true }).then((r) => r?.folder && setNote(t("lib.extracted", { folder: r.folder }))); }}>{t("lib.extract")}</MenuItem>}
                </Menu>
              </span>
              <ConfirmButton className="btn btn-small btn-ghost-danger lib-del" icon="trash" ariaLabel={t("lib.delete", { name: f.name })} label="" confirmLabel={t(f.dir ? "lib.deleteFolderConfirm" : f.size > KEPT_COPY_MAX_BYTES ? "lib.deleteForever" : "lib.deleteConfirm", { name: f.name })}
                onConfirm={async () => { const id = (await post("delete", { path: rel, confirm: true }))?.kept; if (id) setGone((all) => [...all.filter((g) => g.rel !== rel), { rel, name: f.name, at: rows.indexOf(f), id }]); }} />
            </li>
          );
        })}
      </ul>
      {note && <p className="muted small" role="status"><Icon name="check" size={13} /> {note}</p>}
      <ErrorNote onDismiss={() => setError(null)}>{error}</ErrorNote>
      {viewing !== null && files[viewing] && (
        <FileViewer bot={bot} rel={join(files[viewing].name)} name={files[viewing].name} index={viewing} count={files.length}
          onMove={(d) => setViewing((i) => (i === null ? i : (i + d + files.length) % files.length))} onClose={() => { setViewing(null); reload(); }} />
      )}
    </div>
  );
}

interface Version { id: string; at: number; size: number; why: "save" | "restore" | "delete" }

/** Full-window view of one file of the folder, with « Précédent » / « Suivant ». Text files are edited here. */
export function FileViewer({ bot, rel, name, index, count, onMove, onClose }: { bot: Bot; rel: string; name: string; index: number; count: number; onMove: (d: 1 | -1) => void; onClose: () => void }) {
  const t = useT();
  const root = useRef<HTMLDivElement>(null);
  const kind = kindOf(name);
  const [text, setText] = useState<{ text: string; version: string } | null>(null);
  const [draft, setDraft] = useState("");
  const [versions, setVersions] = useState<Version[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const dirty = !!text && draft !== text.text;
  useEscape(onClose);
  useDialogFocus(root);
  const load = () => {
    setError(null); setSaved(false); setText(null);
    if (kind === "text") void api<{ text: string; version: string }>("GET", `/bots/${enc(bot.id)}/files/text?path=${enc(rel)}`).then((r) => { setText(r); setDraft(r.text); }, (e) => setError(errText(e)));
    void api<{ versions: Version[] }>("GET", `/bots/${enc(bot.id)}/files/versions?path=${enc(rel)}`).then((r) => setVersions(Array.isArray(r?.versions) ? r.versions : []), () => setVersions([]));
  };
  useEffect(load, [rel]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (count < 2 || (e.target instanceof HTMLElement && /^(TEXTAREA|INPUT|SELECT)$/.test(e.target.tagName))) return; if (e.key === "ArrowLeft") onMove(-1); if (e.key === "ArrowRight") onMove(1); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [count, onMove]);
  const save = async () => {
    if (!text) return;
    setError(null);
    try { const r = await api<{ version: string }>("PUT", `/bots/${enc(bot.id)}/files/text`, { path: rel, text: draft, base: text.version }); setText({ text: draft, version: r.version }); setSaved(true); load(); setDraft(draft); }
    catch (e) { setError(errText(e)); }
  };
  const restore = async (id: string) => {
    setError(null);
    try { await api("POST", `/bots/${enc(bot.id)}/files/versions/restore`, { path: rel, id }); load(); } catch (e) { setError(errText(e)); }
  };
  const view = `/api/bots/${bot.id}/files/view?path=${enc(rel)}`;
  return (
    <div className="lightbox lib-viewer" ref={root} role="dialog" aria-modal="true" aria-label={t("lib.viewer", { name })} tabIndex={-1}>
      <header className="lightbox-bar">
        {count > 1 && <IconButton icon="arrowLeft" label={t("lib.previous")} onClick={() => onMove(-1)} />}
        <span className="lightbox-name truncate">{name}</span>
        {count > 1 && <span className="lib-pos">{t("lib.position", { n: String(index + 1), total: String(count) })}</span>}
        {count > 1 && <IconButton icon="chevronRight" label={t("lib.next")} onClick={() => onMove(1)} />}
        <a className="btn btn-small" href={`/api/bots/${bot.id}/files/download?path=${enc(rel)}`} download={name}><Icon name="download" size={14} /> <span className="lib-dl-label">{t("attach.download")}</span></a>
        <IconButton icon="close" label={t("common.close")} onClick={onClose} />
      </header>
      <div className="lightbox-stage lib-stage">
        {kind === "image" && <img src={view} alt={name} />}
        {kind === "video" && <video src={view} controls playsInline />}
        {kind === "pdf" && <p className="lib-other"><Icon name="file" size={28} /> {t("lib.pdf")}</p>}
        {kind === "office" && <OfficeView key={JSON.stringify([bot.id, rel])} botId={bot.id} path={rel} name={name} />}
        {kind === "other" && <p className="lib-other"><Icon name="file" size={28} /> {t("lib.noPreview")}</p>}
        {kind === "text" && (text ? (
          <div className="lib-editor">
            <textarea className="input mono" aria-label={t("lib.editLabel", { name })} value={draft} spellCheck={false} onChange={(e) => { setDraft(e.target.value); setSaved(false); }} />
            <div className="lib-editor-bar">
              {saved && !dirty && <span className="small" role="status"><Icon name="check" size={13} /> {t("lib.saved")}</span>}
              <span className="spacer" />
              <button type="button" className="btn btn-small" disabled={!dirty} onClick={() => setDraft(text.text)}>{t("lib.undoEdits")}</button>
              <button type="button" className="btn btn-small btn-primary" disabled={!dirty} onClick={() => void save()}>{t("lib.save")}</button>
            </div>
          </div>
        ) : !error && <p className="lib-other">{t("common.loading")}</p>)}
        {error && <p className="card-error lib-error" role="alert">{error}</p>}
        {versions.length > 0 && (
          <details className="lib-versions">
            <summary>{t("lib.versions", { n: String(versions.length) })}</summary>
            <ul>{versions.map((v) => (
              <li key={v.id}><span>{relTime(v.at)} · {fileSize(v.size)} · {t(`lib.why.${v.why}` as Key)}</span>
                <ConfirmButton className="btn btn-small" label={t("lib.restore")} confirmLabel={t("lib.restoreConfirm")} onConfirm={() => restore(v.id)} /></li>
            ))}</ul>
          </details>
        )}
      </div>
    </div>
  );
}
