/**
 * Design Studio — the bar above the canvas. It shows the settings of what is selected, where the eye already is:
 * a text gets its font, size, colour, bold and alignment; a shape its colour; several elements their alignment. Every
 * selection gets the opacity, lock, duplicate and delete. Nothing selected: the page size. The zoom is under the canvas.
 * The full list of properties is still in the « Propriétés » tab on the right.
 */
import { useState } from "react";
import { useT } from "../../i18n";
import { Icon, type IconName } from "../Icon";
import { FONTS } from "./DesignProps";
import { align, duplicate, pageOf, removeNodes, safeColor, setNode, updateNodes, type Align, type DesignDocData, type DesignNode } from "./designModel.ts";
import type { SystemTokens } from "./designTemplates.ts";

interface Props {
  doc: DesignDocData; pageId: string; selection: string[]; tokens: SystemTokens;
  onChange: (d: DesignDocData, done?: boolean) => void; onSelect: (ids: string[]) => void;
}

const hex6 = (v: string | undefined) => (v && /^#[0-9a-f]{6}$/i.test(v) ? v : v && /^#[0-9a-f]{3}$/i.test(v) ? v.replace(/#(.)(.)(.)/, "#$1$1$2$2$3$3") : v && /^#[0-9a-f]{8}$/i.test(v) ? v.slice(0, 7) : "#000000");

function Btn({ icon, label, pressed, disabled, onClick }: { icon: IconName; label: string; pressed?: boolean; disabled?: boolean; onClick: () => void }) {
  return (
    <button type="button" className="ds-tb-btn" aria-label={label} title={label} aria-pressed={pressed} disabled={disabled} onClick={onClick}>
      <Icon name={icon} size={18} />
    </button>
  );
}

export function DesignToolbar({ doc, pageId, selection, tokens, onChange, onSelect }: Props) {
  const t = useT();
  const [opacityOpen, setOpacityOpen] = useState(false);
  const page = pageOf(doc, pageId);
  const nodes = page.nodes.filter((n) => selection.includes(n.id));
  const one: DesignNode | undefined = nodes.length === 1 ? nodes[0] : undefined;
  const set = (patch: Partial<DesignNode>, done = true) => onChange(updateNodes(doc, page.id, selection, patch), done);
  const locked = nodes.length > 0 && nodes.every((n) => n.locked);
  const fonts = [...new Set([one?.fontFamily ?? "", tokens.fontDisplay, tokens.fontBody, ...FONTS])].filter(Boolean);

  return (
    <div className="ds-toolbar" role="toolbar" aria-label={t("design.toolbar")}>
      <div className="ds-tb-group">
        {!nodes.length && <span className="ds-tb-meta" dir="ltr">{doc.width} × {doc.height}</span>}

        {one?.type === "text" && (<>
          <label className="ds-sr" htmlFor="ds-tb-font">{t("design.toolbar.font")}</label>
          <select id="ds-tb-font" className="ds-tb-select" value={one.fontFamily ?? ""} disabled={locked} onChange={(e) => set({ fontFamily: e.target.value })}>
            {fonts.map((f) => <option key={f} value={f}>{f.split(",")[0]}</option>)}
          </select>
          <div className="ds-tb-size">
            <Btn icon="minus" label={t("design.toolbar.smaller")} disabled={locked} onClick={() => set({ fontSize: Math.max(6, Math.round((one.fontSize ?? 16) - 2)) })} />
            <label className="ds-sr" htmlFor="ds-tb-fs">{t("design.toolbar.size")}</label>
            <input id="ds-tb-fs" className="ds-tb-num" dir="ltr" type="number" min={6} max={800} value={Math.round(one.fontSize ?? 16)} disabled={locked}
              onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v) && v >= 6) set({ fontSize: Math.min(800, v) }); }} />
            <Btn icon="plus" label={t("design.toolbar.bigger")} disabled={locked} onClick={() => set({ fontSize: Math.min(800, Math.round((one.fontSize ?? 16) + 2)) })} />
          </div>
        </>)}

        {nodes.length > 0 && nodes.every((n) => n.type !== "image") && (
          <label className="ds-tb-color" title={t("design.toolbar.color")}>
            <span className="ds-sr">{t("design.toolbar.color")}</span>
            <input type="color" value={hex6(one?.type === "line" ? one.stroke : nodes[0].fill)} disabled={locked}
              onChange={(e) => { const c = safeColor(e.target.value, "#000000"); set(nodes[0].type === "line" && nodes.length === 1 ? { stroke: c } : { fill: c }, false); }}
              onBlur={(e) => { const c = safeColor(e.target.value, "#000000"); set(nodes[0].type === "line" && nodes.length === 1 ? { stroke: c } : { fill: c }); }} />
          </label>
        )}

        {one?.type === "text" && (<>
          <Btn icon="bold" label={t("design.toolbar.bold")} pressed={(one.fontWeight ?? 400) >= 650} disabled={locked} onClick={() => set({ fontWeight: (one.fontWeight ?? 400) >= 650 ? 400 : 700 })} />
          <span className="ds-tb-sep" aria-hidden="true" />
          {(["start", "middle", "end"] as const).map((a) => (
            <Btn key={a} icon={a === "start" ? "alignStart" : a === "middle" ? "alignMiddle" : "alignEnd"} label={t(`design.toolbar.align.${a}`)} pressed={(one.align ?? "start") === a} disabled={locked} onClick={() => set({ align: a })} />
          ))}
        </>)}

        {nodes.length > 1 && (<>
          <span className="ds-tb-sep" aria-hidden="true" />
          {(["left", "hcenter", "right"] as Align[]).map((a) => (
            <Btn key={a} icon={a === "left" ? "alignStart" : a === "hcenter" ? "alignMiddle" : "alignEnd"} label={t(`design.align.${a}`)} onClick={() => onChange(align(doc, page.id, selection, a))} />
          ))}
        </>)}

        {nodes.length > 0 && (<>
          <span className="ds-tb-sep" aria-hidden="true" />
          <div className="ds-tb-pop-wrap">
            <button type="button" className="ds-tb-btn" aria-label={t("design.toolbar.opacity")} title={t("design.toolbar.opacity")} aria-expanded={opacityOpen} aria-controls="ds-tb-opacity" disabled={locked} onClick={() => setOpacityOpen((o) => !o)}>
              <span aria-hidden="true" className="ds-tb-opacity-icon" />
            </button>
            {opacityOpen && (
              <label className="ds-tb-pop" id="ds-tb-opacity">
                <span>{t("design.toolbar.opacity")}</span>
                <input type="range" min={0} max={1} step={0.05} value={one?.opacity ?? 1} autoFocus
                  onChange={(e) => set({ opacity: Number(e.target.value) }, false)} onPointerUp={(e) => set({ opacity: Number((e.target as HTMLInputElement).value) })}
                  onKeyUp={(e) => { if (e.key === "Escape") setOpacityOpen(false); else if (/^(Arrow|Home|End|Page)/.test(e.key)) set({ opacity: Number((e.target as HTMLInputElement).value) }); }}
                  onBlur={() => setOpacityOpen(false)} />
                <output dir="ltr">{Math.round((one?.opacity ?? 1) * 100)} %</output>
              </label>
            )}
          </div>
          <Btn icon={locked ? "lock" : "unlock"} label={t(locked ? "design.toolbar.unlock" : "design.toolbar.lock")} pressed={locked}
            onClick={() => { let d = doc; for (const n of nodes) d = setNode(d, page.id, n.id, { locked: !locked }); onChange(d); }} />
          <Btn icon="copy" label={t("design.toolbar.duplicate")} onClick={() => { const r = duplicate(doc, page.id, selection); onChange(r.doc); onSelect(r.ids); }} />
          <Btn icon="trash" label={t("design.toolbar.delete")} disabled={locked} onClick={() => { onChange(removeNodes(doc, page.id, selection)); onSelect([]); }} />
        </>)}
      </div>

    </div>
  );
}
