import { useEffect, useRef, useState, type ReactNode } from "react";
import { t as tr } from "../i18n";
import type { SaveState } from "../lib/studioAutosave";
import { Icon } from "./Icon";
import { StudioMenu, type MenuItem } from "./StudioMenu";

/**
 * The editor's top bar: the film's name (click to rename it), whether everything is saved (the editor saves by itself:
 * a quiet « Enregistré », « Enregistrement… » while writing, and a retry button when it failed), undo and redo, the
 * export, and a « ⋯ » menu (keep a named version, keyboard shortcuts, enlarge).
 */
export function StudioTopBar({ title, editable, save, saveError, canUndo, canRedo, onRename, onUndo, onRedo, onRetry, menu, crumbs, phone = false, detail, children }: {
  /** The phone of the maquette: the name with « Enregistré · 1080p » under it, then « Exporter »; undo sits under the picture. */
  phone?: boolean; detail?: string;
  title: string; editable: boolean; save: SaveState; saveError: string; canUndo: boolean; canRedo: boolean;
  /** Where the film sits (« Sklubot / Studio / »), shown before its name on a computer. */
  crumbs?: string[];
  onRename: (title: string) => void; onUndo: () => void; onRedo: () => void; onRetry: () => void; menu: MenuItem[]; children?: ReactNode;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(title);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => { if (!editing) setDraft(title); }, [title, editing]);
  useEffect(() => { if (editing) field.current?.select(); }, [editing]);
  const done = (keep: boolean) => {
    setEditing(false);
    const next = draft.replace(/\s+/g, " ").trim().slice(0, 110);
    if (keep && next && next !== title) onRename(next);
  };
  const status = save === "error" ? tr("studio.save.failed") : save === "saving" ? tr("studio.save.saving") : save === "pending" ? tr("studio.save.pending") : tr("studio.save.saved");
  return <header className="studio-topbar">
    <div className="studio-topbar-name">
      {crumbs?.map(c => <span key={c} className="studio-crumb"><span>{c}</span><span className="studio-crumb-sep" aria-hidden="true">/</span></span>)}
      {editing
        ? <input ref={field} className="studio-title-input" value={draft} maxLength={110} aria-label={tr("studio.title.label")}
          onChange={e => setDraft(e.target.value)} onBlur={() => done(true)}
          onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); done(true); } else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); done(false); } }} />
        : editable
          ? <button type="button" className="studio-topbar-title" title={tr("studio.title.rename")} aria-label={tr("studio.title.renameNamed", { name: title })}
            onClick={() => setEditing(true)}><span>{title}</span><Icon name="edit" size={14} /></button>
          : <h2 className="studio-topbar-title">{title}</h2>}
      {phone && <span className={"studio-topbar-detail studio-save-state is-" + save} role="status" title={saveError || status}>{status}{detail ? " · " + detail : ""}</span>}
      {editable && !phone && <span className={"studio-save-state is-" + save} role="status" title={saveError || status}>
        <i aria-hidden="true">{save === "saved" && <Icon name="check" size={12} />}</i><span className="studio-save-text">{status}</span>
      </span>}
      {editable && save === "error" && <button type="button" className="btn btn-small studio-save-retry" onClick={onRetry} title={saveError}>{tr("studio.save.retry")}</button>}
    </div>
    <div className="studio-workspace-actions">
      {editable && !phone && <div className="studio-tool-group studio-history">
        <button type="button" className="studio-tool" onClick={onUndo} disabled={!canUndo} aria-label={tr("studio.tl.undo")} title={tr("studio.tl.undo") + " (Ctrl+Z)"}><Icon name="undo" size={19} /></button>
        <button type="button" className="studio-tool" onClick={onRedo} disabled={!canRedo} aria-label={tr("studio.tl.redo")} title={tr("studio.tl.redo") + " (Ctrl+" + tr("studio.key.shift") + "+Z)"}><Icon name="redo" size={19} /></button>
      </div>}
      {children}
      {menu.length > 0 && !phone && <StudioMenu label={tr("studio.menu.more")} items={menu} />}
    </div>
  </header>;
}
