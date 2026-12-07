import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Icon, type IconName } from "./Icon";

export interface MenuItem {
  label: string; icon?: IconName; onSelect: () => void;
  /** A setting that is on or off (shown with a tick). */
  checked?: boolean; disabled?: boolean; hint?: string;
}

/**
 * The editor's small « ⋯ » menus (viewer options, project actions): a button that opens a list of actions under it.
 * Arrows, Home and End move between the items, Escape or a click outside closes it and gives the focus back.
 */
export function StudioMenu({ label, items, icon = "more", align = "end", children }: {
  label: string; items: MenuItem[]; icon?: IconName; align?: "start" | "end"; children?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const box = useRef<HTMLDivElement>(null), button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    box.current?.querySelector<HTMLButtonElement>("[role^=menuitem]:not(:disabled)")?.focus();
    const away = (event: PointerEvent) => { if (!box.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);
  const close = () => { setOpen(false); button.current?.focus(); };
  const move = (event: KeyboardEvent) => {
    const list = [...(box.current?.querySelectorAll<HTMLButtonElement>("[role^=menuitem]:not(:disabled)") ?? [])];
    const at = list.indexOf(document.activeElement as HTMLButtonElement);
    const go = (i: number) => { event.preventDefault(); list[(i + list.length) % list.length]?.focus(); };
    if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close(); }
    else if (event.key === "ArrowDown") go(at + 1);
    else if (event.key === "ArrowUp") go(at - 1);
    else if (event.key === "Home") go(0);
    else if (event.key === "End") go(list.length - 1);
    else if (event.key === "Tab") setOpen(false);
  };
  return <div className="studio-menu" ref={box} onKeyDown={open ? move : undefined}>
    <button ref={button} type="button" className="studio-tool studio-menu-button" aria-haspopup="menu" aria-expanded={open}
      aria-controls={open ? id : undefined} aria-label={label} title={label} onClick={() => setOpen(o => !o)}>
      <Icon name={icon} size={20} />{children}
    </button>
    {open && <div className={"studio-menu-list is-" + align} role="menu" id={id} aria-label={label}>
      {items.map(item => <button key={item.label} type="button" role={item.checked === undefined ? "menuitem" : "menuitemcheckbox"}
        aria-checked={item.checked} disabled={item.disabled}
        onClick={() => { item.onSelect(); if (item.checked === undefined) close(); }}>
        {item.icon && <Icon name={item.icon} size={18} />}
        <span>{item.label}</span>
        {item.hint && <kbd>{item.hint}</kbd>}
        {item.checked !== undefined && <i className="studio-menu-tick" aria-hidden="true">{item.checked && <Icon name="check" size={16} />}</i>}
      </button>)}
    </div>}
  </div>;
}
