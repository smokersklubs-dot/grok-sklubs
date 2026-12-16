/**
 * Design Studio — the left side, organised like the big online editors: a rail of icons (Éléments, Texte, Importer,
 * Pages, Calques, Sklubot) and, beside it, ONE panel at a time. Clicking the open rail button again folds the panel and
 * gives the canvas the room. The layers panel stays the keyboard way to the canvas: each layer is a button that selects
 * it (Shift adds), with its own show/hide and lock buttons.
 */
import { useRef } from "react";
import { useT, type Key } from "../../i18n";
import { Icon, type IconName } from "../Icon";
import { fileToDataUrl } from "./designApi";
import { addPage, duplicatePage, makeNode, pageOf, removePage, setNode, type DesignDocData, type DesignNode, type DesignNodeType } from "./designModel.ts";
import type { SystemTokens } from "./designTemplates.ts";

export type RailId = "elements" | "text" | "upload" | "pages" | "layers" | "agent";
export const RAIL: { id: RailId; icon: IconName }[] = [
  { id: "elements", icon: "shapes" }, { id: "text", icon: "text" }, { id: "upload", icon: "upload" },
  { id: "pages", icon: "pages" }, { id: "layers", icon: "layers" }, { id: "agent", icon: "sparkle" },
];

/** The rail of icons. `agent` does not open a left panel: it shows the agent's tab on the right. */
export function DesignRail({ open, agentOn, onOpen }: { open: RailId | null; agentOn: boolean; onOpen: (id: RailId) => void }) {
  const t = useT();
  return (
    <nav className="ds-rail" aria-label={t("design.rail")}>
      {RAIL.map((r) => (
        <button key={r.id} type="button" className="ds-rail-btn" aria-pressed={r.id === "agent" ? agentOn : open === r.id} aria-controls={r.id === "agent" ? "ds-panel-agent" : "ds-drawer"} onClick={() => onOpen(r.id)}>
          <Icon name={r.icon} size={22} />
          <span>{t(`design.rail.${r.id}` as Key)}</span>
        </button>
      ))}
    </nav>
  );
}

interface Props {
  view: Exclude<RailId, "agent">; doc: DesignDocData; pageId: string; selection: string[]; tokens: SystemTokens;
  onPage: (id: string) => void; onSelect: (ids: string[]) => void; onChange: (d: DesignDocData) => void; onAdd: (n: DesignNode) => void;
}

const SHAPES: { type: DesignNodeType; glyph: string }[] = [
  { type: "rect", glyph: "▭" }, { type: "ellipse", glyph: "◯" }, { type: "polygon", glyph: "⬡" }, { type: "line", glyph: "╱" },
];
const TEXTS: { key: "title" | "subtitle" | "body"; size: number; weight: number }[] = [
  { key: "title", size: 0.075, weight: 800 }, { key: "subtitle", size: 0.045, weight: 650 }, { key: "body", size: 0.03, weight: 400 },
];
const glyphOf = (type: DesignNodeType) => (type === "text" ? "T" : SHAPES.find((x) => x.type === type)?.glyph ?? "▣");

export function DesignSidebar({ view, doc, pageId, selection, tokens, onPage, onSelect, onChange, onAdd }: Props) {
  const t = useT();
  const file = useRef<HTMLInputElement>(null);
  const page = pageOf(doc, pageId);
  const defaults = { fill: tokens.accent, text: t("design.node.text"), fontFamily: tokens.fontBody };

  const pickFile = async (f: File | undefined) => {
    if (!f) return;
    const { src, w, h } = await fileToDataUrl(f);
    const s = Math.min(1, (doc.width * 0.6) / w, (doc.height * 0.6) / h);
    onAdd(makeNode("image", doc, defaults, { name: f.name.slice(0, 60), src, w: Math.round(w * s), h: Math.round(h * s), x: Math.round((doc.width - w * s) / 2), y: Math.round((doc.height - h * s) / 2) }));
  };
  const addText = (k: (typeof TEXTS)[number]) => {
    const fontSize = Math.round(Math.max(16, doc.height * k.size));
    const label = t(`design.text.${k.key}` as Key);
    onAdd(makeNode("text", doc, defaults, {
      name: label, text: label, fill: tokens.fg, fontSize, fontWeight: k.weight, h: Math.round(fontSize * 1.4),
      fontFamily: k.key === "body" ? tokens.fontBody : tokens.fontDisplay,
    }));
  };

  return (
    <aside className="ds-drawer" id="ds-drawer" aria-labelledby="ds-drawer-title">
      <h2 className="ds-drawer-title" id="ds-drawer-title">{t(`design.rail.${view}` as Key)}</h2>

      {view === "elements" && (
        <div className="ds-tiles">
          {SHAPES.map((x) => (
            <button key={x.type} type="button" className="ds-tile" onClick={() => onAdd(makeNode(x.type, doc, defaults, { name: t(`design.node.${x.type}` as Key) }))}>
              <span className="ds-tile-art" aria-hidden="true">{x.glyph}</span>{t(`design.node.${x.type}` as Key)}
            </button>
          ))}
        </div>
      )}

      {view === "text" && (
        <div className="ds-stack">
          {TEXTS.map((k) => (
            <button key={k.key} type="button" className={`ds-text-add is-${k.key}`} onClick={() => addText(k)} style={{ fontFamily: k.key === "body" ? tokens.fontBody : tokens.fontDisplay }}>
              {t(`design.text.add.${k.key}` as Key)}
            </button>
          ))}
        </div>
      )}

      {view === "upload" && (
        <div className="ds-stack">
          <button type="button" className="ds-btn is-primary" onClick={() => file.current?.click()}><Icon name="upload" size={18} />{t("design.upload.pick")}</button>
          <p className="ds-muted">{t("design.upload.hint")}</p>
          <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => { void pickFile(e.target.files?.[0]); e.target.value = ""; }} />
        </div>
      )}

      {view === "pages" && (
        <div className="ds-stack">
          <ol className="ds-pages">
            {doc.pages.map((p, i) => (
              <li key={p.id}><button type="button" className="ds-row" aria-current={p.id === pageId} onClick={() => onPage(p.id)}><span className="ds-row-n">{i + 1}</span>{p.name}</button></li>
            ))}
          </ol>
          <div className="ds-row-actions">
            <button type="button" className="ds-btn is-small" onClick={() => { const r = addPage(doc, t("design.page.n", { n: doc.pages.length + 1 }), page.background); onChange(r.doc); onPage(r.id); }}>{t("design.page.add")}</button>
            <button type="button" className="ds-btn is-small" onClick={() => { const r = duplicatePage(doc, pageId, `${page.name} 2`); onChange(r.doc); onPage(r.id); }}>{t("design.page.duplicate")}</button>
            <button type="button" className="ds-btn is-small" disabled={doc.pages.length < 2} onClick={() => { const next = removePage(doc, pageId); onChange(next); onPage(next.pages[0].id); }}>{t("design.page.remove")}</button>
          </div>
        </div>
      )}

      {view === "layers" && (
        <div className="ds-stack">
          {!page.nodes.length && <p className="ds-muted">{t("design.layers.empty")}</p>}
          <ul className="ds-layers">
            {[...page.nodes].reverse().map((n) => (
              <li key={n.id} className={selection.includes(n.id) ? "is-selected" : undefined}>
                <button type="button" className="ds-row ds-layer-name" aria-pressed={selection.includes(n.id)} onClick={(e) => onSelect(e.shiftKey ? (selection.includes(n.id) ? selection.filter((x) => x !== n.id) : [...selection, n.id]) : [n.id])}>
                  <span className="ds-row-n" aria-hidden="true">{glyphOf(n.type)}</span>
                  <span className={n.hidden ? "ds-muted" : undefined}>{n.name}</span>
                </button>
                <button type="button" className="ds-mini" aria-pressed={!!n.hidden} aria-label={t(n.hidden ? "design.layer.show" : "design.layer.hide", { name: n.name })} onClick={() => onChange(setNode(doc, pageId, n.id, { hidden: !n.hidden }))}><Icon name={n.hidden ? "eyeOff" : "eye"} size={18} /></button>
                <button type="button" className="ds-mini" aria-pressed={!!n.locked} aria-label={t(n.locked ? "design.layer.unlock" : "design.layer.lock", { name: n.name })} onClick={() => onChange(setNode(doc, pageId, n.id, { locked: !n.locked }))}><Icon name={n.locked ? "lock" : "unlock"} size={18} /></button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </aside>
  );
}
