import { useEffect, useRef, useState } from "react";
import { t as tr } from "../i18n";
import { Icon } from "./Icon";

/**
 * « Créer une version »: the editor saves by itself, and this keeps the montage as it is now under a name, in the
 * project's history (where it can be put back later). The name is optional.
 */
export function StudioKeepVersion({ onKeep, onClose }: { onKeep: (name: string) => Promise<void>; onClose: () => void }) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => { field.current?.focus(); }, []);
  const keep = async () => {
    setBusy(true);
    try { await onKeep(name.trim() || tr("studio.version.defaultName", { when: new Date().toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" }) })); onClose(); }
    finally { setBusy(false); }
  };
  return <div className="studio-help-backdrop" onPointerDown={e => { if (e.target === e.currentTarget) onClose(); }}>
    <form className="studio-help studio-keep" role="dialog" aria-modal="true" aria-labelledby="studio-keep-title"
      onSubmit={e => { e.preventDefault(); void keep(); }}
      onKeyDown={e => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onClose(); } }}>
      <header>
        <h3 id="studio-keep-title"><Icon name="bookmark" size={20} /> {tr("studio.version.title")}</h3>
        <button type="button" className="studio-tool" onClick={onClose} aria-label={tr("common.close")}><Icon name="close" size={18} /></button>
      </header>
      <p className="studio-picker-hint">{tr("studio.version.hint")}</p>
      <label className="studio-keep-field">{tr("studio.version.name")}
        <input ref={field} className="input" value={name} maxLength={60} onChange={e => setName(e.target.value)} placeholder={tr("studio.version.placeholder")} />
      </label>
      <div className="studio-keep-actions">
        <button type="button" className="btn" onClick={onClose}>{tr("common.cancel")}</button>
        <button type="submit" className="btn btn-primary" disabled={busy}>{tr("studio.version.keep")}</button>
      </div>
    </form>
  </div>;
}
