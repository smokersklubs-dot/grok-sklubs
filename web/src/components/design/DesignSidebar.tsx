/**
 * Design Studio — the left column: the tools that add an element (shapes, text, line, picture from a file), the pages
 * (slides of a presentation, screens of a prototype) and the layers panel. The layers panel is the keyboard way to
 * the canvas: each layer is a button that selects it (Shift adds), with its own show/hide and lock buttons.
 */
import { useRef } from "react";
import { useT, type Key } from "../../i18n";
import { fileToDataUrl } from "./designApi";
import { addPage, duplicatePage, makeNode, pageOf, removePage, setNode, type DesignDocData, type DesignNode, type DesignNodeType } from "./designModel.ts";
import type { StudioId, SystemTokens } from "./designTemplates.ts";

interface Props {
  doc: DesignDocData; pageId: string; selection: string[]; tokens: SystemTokens; studio: StudioId;
  onPage: (id: string) => void; onSelect: (ids: string[]) => void; onChange: (d: DesignDocData) => void; onAdd: (n: DesignNode) => void;
}

const TOOLS: { type: DesignNodeType; glyph: string }[] = [
  { type: "rect", glyph: "▭" }, { type: "ellipse", glyph: "◯" }, { type: "polygon", glyph: "⬡" }, { type: "line", glyph: "╱" }, { type: "text", glyph: "T" },
];

export function DesignSidebar({ doc, pageId, selection, tokens, studio, onPage, onSelect, onChange, onAdd }: Props) {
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

  return (
    <aside className="ds-left" aria-label={t("design.tools")}>
      <section className="ds-card">
        <h3 className="ds-h3">{t("design.tools")}</h3>
        <div className="ds-tools">
          {TOOLS.map((x) => (
            <button key={x.type} type="button" className="ds-tool" onClick={() => onAdd(makeNode(x.type, doc, defaults, { name: t(`design.node.${x.type}` as Key), ...(x.type === "text" ? { fill: tokens.fg } : {}) }))}>
              <span aria-hidden="true">{x.glyph}</span>{t(`design.node.${x.type}` as Key)}
            </button>
          ))}
          <button type="button" className="ds-tool" onClick={() => file.current?.click()}><span aria-hidden="true">▣</span>{t("design.node.image")}</button>
          <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => { void pickFile(e.target.files?.[0]); e.target.value = ""; }} />
        </div>
      </section>
      {(doc.pages.length > 1 || studio === "presentation" || studio === "uiux" || studio === "web") && (
        <section className="ds-card">
          <h3 className="ds-h3">{studio === "presentation" ? t("design.slides") : t("design.pages")}</h3>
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
        </section>
      )}
      <section className="ds-card ds-layers-card">
        <h3 className="ds-h3">{t("design.layers")} <span className="ds-count">{page.nodes.length}</span></h3>
        {!page.nodes.length && <p className="ds-muted">{t("design.layers.empty")}</p>}
        <ul className="ds-layers">
          {[...page.nodes].reverse().map((n) => (
            <li key={n.id} className={selection.includes(n.id) ? "is-selected" : undefined}>
              <button type="button" className="ds-row ds-layer-name" aria-pressed={selection.includes(n.id)} onClick={(e) => onSelect(e.shiftKey ? (selection.includes(n.id) ? selection.filter((x) => x !== n.id) : [...selection, n.id]) : [n.id])}>
                <span className="ds-row-n" aria-hidden="true">{TOOLS.find((x) => x.type === n.type)?.glyph ?? "▣"}</span>
                <span className={n.hidden ? "ds-muted" : undefined}>{n.name}</span>
              </button>
              <button type="button" className="ds-mini" aria-pressed={!!n.hidden} aria-label={t(n.hidden ? "design.layer.show" : "design.layer.hide", { name: n.name })} onClick={() => onChange(setNode(doc, pageId, n.id, { hidden: !n.hidden }))}>{n.hidden ? "◌" : "●"}</button>
              <button type="button" className="ds-mini" aria-pressed={!!n.locked} aria-label={t(n.locked ? "design.layer.unlock" : "design.layer.lock", { name: n.name })} onClick={() => onChange(setNode(doc, pageId, n.id, { locked: !n.locked }))}>{n.locked ? "▣" : "□"}</button>
            </li>
          ))}
        </ul>
      </section>
    </aside>
  );
}
