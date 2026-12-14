import { useEffect, useRef, type ReactNode } from "react";
import { t as tr } from "../i18n";
import { Icon, type IconName } from "./Icon";

export interface BarAction { id: string; icon: IconName; label: string; run: () => void; disabled?: boolean; danger?: boolean }

/**
 * The phone's bottom bar, always in reach of the thumb. With nothing selected it offers what to add (media, text,
 * music, subtitles, format); with an item selected, what can be done to it (cut at the playhead, delete, duplicate,
 * volume, animation, edit the text), with big labelled buttons, and « ✓ » to let go of the selection.
 */
export function StudioPhoneBar({ label, actions, onDone, onBack }: { label: string; actions: BarAction[]; onDone?: () => void; onBack?: () => void }) {
  return <nav className={"studio-phone-bar" + (onDone ? " is-context" : "") + (onBack ? " is-group" : "")} aria-label={label}>
    {onDone && <button type="button" className="studio-phone-done" onClick={onDone} aria-label={tr("studio.phone.done")} title={tr("studio.phone.done")}>
      <Icon name="check" size={22} /></button>}
    {onBack && <button type="button" className="studio-phone-back" onClick={onBack} aria-label={tr("studio.phone.back")} title={tr("studio.phone.back")}>
      <Icon name="chevronDown" size={22} /></button>}
    <div className="studio-phone-actions">
      {actions.map(a => <button key={a.id} type="button" data-action={a.id} className={a.danger ? "is-danger" : undefined} disabled={a.disabled} onClick={a.run}>
        <Icon name={a.icon} size={22} /><span>{a.label}</span>
      </button>)}
    </div>
  </nav>;
}

/** A panel that slides up over the timeline on a phone (the preview stays visible above it). */
export function StudioSheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    box.current?.querySelector<HTMLElement>(".studio-sheet-close")?.focus();
    return () => { if (before?.isConnected) before.focus(); };
  }, []);
  return <div className="studio-sheet" role="dialog" aria-label={title} ref={box}
    onKeyDown={e => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onClose(); } }}>
    <header className="studio-sheet-head">
      <h3>{title}</h3>
      <button type="button" className="studio-tool studio-sheet-close" onClick={onClose} aria-label={tr("studio.phone.closePanel")}><Icon name="chevronDown" size={22} /></button>
    </header>
    <div className="studio-sheet-body">{children}</div>
  </div>;
}
