import { useEffect, useRef, useState, type ReactNode } from "react";
import { t as tr } from "../i18n";
import { Icon, type IconName } from "./Icon";

export interface BarAction { id: string; icon: IconName; label: string; run: () => void; disabled?: boolean; danger?: boolean; hint?: string }

/**
 * The phone's bottom bar, always in reach of the thumb. With nothing selected it offers what to add (media, text,
 * music, subtitles, format); with an item selected, what can be done to it (cut at the playhead, delete, duplicate,
 * volume, animation, edit the text), with big labelled buttons, and « ✓ » to let go of the selection.
 */
export function StudioPhoneBar({ label, actions, onDone, onBack }: { label: string; actions: BarAction[]; onDone?: () => void; onBack?: () => void }) {
  const strip = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState(false);
  const [note, setNote] = useState("");
  // An edge fade tells there is more to scroll to; a button that cannot act says why instead of staying silent.
  const measure = () => {
    const el = strip.current;
    if (el) setMore(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  };
  useEffect(() => {
    measure();
    const el = strip.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, [actions.length]);
  useEffect(() => {
    if (!note) return;
    const id = setTimeout(() => setNote(""), 3000);
    return () => clearTimeout(id);
  }, [note]);
  const say = (text: string) => setNote(text);
  return <nav className={"studio-phone-bar" + (onDone ? " is-context" : "") + (onBack ? " is-group" : "") + (more ? " has-more" : "")} aria-label={label}>
    {onDone && <button type="button" className="studio-phone-done" onClick={onDone} aria-label={tr("studio.phone.done")} title={tr("studio.phone.done")}>
      <Icon name="check" size={22} /></button>}
    {onBack && <button type="button" className="studio-phone-back" onClick={onBack} aria-label={tr("studio.phone.back")} title={tr("studio.phone.back")}>
      <Icon name="chevronDown" size={22} /></button>}
    <div className="studio-phone-actions" ref={strip} onScroll={measure}>
      {actions.map(a => <button key={a.id} type="button" data-action={a.id} className={(a.danger ? "is-danger" : "") + (a.disabled && a.hint ? " is-off" : "") || undefined}
        disabled={a.disabled && !a.hint} aria-disabled={a.disabled && a.hint ? true : undefined}
        onClick={a.disabled && a.hint ? () => say(a.hint!) : a.run}>
        <Icon name={a.icon} size={22} /><span>{a.label}</span>
      </button>)}
    </div>
    {note && <p className="studio-phone-note" role="status">{note}</p>}
  </nav>;
}

/**
 * A panel that slides up over the timeline on a phone (the preview stays visible above it), like the editors people
 * know: a handle, its title, « OK » to close it, an optional row of tools (Texte, Son), then the settings.
 */
export function StudioSheet({ title, onClose, tools, children }: { title: string; onClose: () => void; tools?: BarAction[]; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    box.current?.querySelector<HTMLElement>(".studio-sheet-close")?.focus();
    return () => { if (before?.isConnected) before.focus(); };
  }, []);
  return <div className="studio-sheet" role="dialog" aria-label={title} ref={box}
    onKeyDown={e => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onClose(); } }}>
    <span className="studio-sheet-handle" aria-hidden="true" />
    <header className="studio-sheet-head">
      <h3>{title}</h3>
      <button type="button" className="studio-sheet-close" onClick={onClose} aria-label={tr("studio.phone.closePanel")}>{tr("studio.phone.ok")}</button>
    </header>
    {tools && tools.length > 0 && <div className="studio-sheet-tools" role="group" aria-label={title}>
      {tools.map(a => <button key={a.id} type="button" data-action={a.id} className={a.danger ? "is-danger" : undefined} disabled={a.disabled} onClick={a.run}>
        <span className="studio-sheet-tool-icon"><Icon name={a.icon} size={20} /></span><span>{a.label}</span>
      </button>)}
    </div>}
    <div className="studio-sheet-body">{children}</div>
  </div>;
}
