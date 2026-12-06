import { useEffect, useRef } from "react";
import { t as tr } from "../i18n";
import { Icon } from "./Icon";

/** The keyboard shortcuts, grouped, each with its keys; the texts are in the dictionaries (studio.help.*). */
const GROUPS = [
  { title: "studio.help.watch", rows: [["play", ["space"]], ["shuttle", ["J", "K", "L"]], ["frame", ["←", "→"]], ["second", ["shift", "←/→"]], ["cuts", ["↑", "↓"]], ["ends", ["home", "end"]]] },
  { title: "studio.help.edit", rows: [["split", ["S"]], ["delete", ["delete"]], ["deleteGap", ["shift", "delete"]], ["marker", ["M"]], ["duplicate", ["Ctrl", "D"]], ["copy", ["Ctrl", "C"]], ["paste", ["Ctrl", "V"]], ["all", ["Ctrl", "A"]]] },
  { title: "studio.help.tools", rows: [["undo", ["Ctrl", "Z"]], ["redo", ["Ctrl", "shift", "Z"]], ["select", ["V"]], ["razor", ["C"]], ["snap", ["N"]], ["help", ["?"]]] },
] as const;
const named = { space: "studio.key.space", shift: "studio.key.shift", delete: "studio.key.delete", home: "studio.key.home", end: "studio.key.end" } as const;
const keyName = (k: string) => k in named ? tr(named[k as keyof typeof named]) : k;

/** « Raccourcis clavier »: opened with « ? » or from the « ⋯ » menu; Escape or a click outside closes it. */
export function StudioShortcuts({ onClose }: { onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    box.current?.querySelector<HTMLButtonElement>("button")?.focus();
    return () => before?.focus?.();
  }, []);
  return <div className="studio-help-backdrop" onPointerDown={e => { if (e.target === e.currentTarget) onClose(); }}>
    <div className="studio-help" role="dialog" aria-modal="true" aria-labelledby="studio-help-title" ref={box}
      onKeyDown={e => { if (e.key === "Escape" || e.key === "?") { e.preventDefault(); e.stopPropagation(); onClose(); } }}>
      <header>
        <h3 id="studio-help-title"><Icon name="keyboard" size={20} /> {tr("studio.help.title")}</h3>
        <button type="button" className="studio-tool" onClick={onClose} aria-label={tr("common.close")}><Icon name="close" size={18} /></button>
      </header>
      <div className="studio-help-groups">
        {GROUPS.map(g => <section key={g.title}>
          <h4>{tr(g.title)}</h4>
          <dl>{g.rows.map(([id, keys]) => <div key={id}>
            <dt>{tr(`studio.help.${id}`)}</dt>
            <dd>{keys.map((k, i) => <kbd key={i}>{keyName(k)}</kbd>)}</dd>
          </div>)}</dl>
        </section>)}
      </div>
    </div>
  </div>;
}
