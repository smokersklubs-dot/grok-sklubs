/**
 * Design Studio — the properties of the selection: position, size, rotation, opacity, colours (with gradient), outline,
 * corners, text, font, polygon sides and the Motion studio's entrance animation. Two or more elements: align and
 * distribute. Nothing selected: the page's background and the design system (applying a system is a REVIEWED
 * proposal of the assistant, never a silent change: see the Agent tab).
 */
import { useEffect, useRef, useState } from "react";
import { tn, useT, type Key } from "../../i18n";
import { align, distribute, pageOf, reorder, safeColor, setBackground, updateNodes, type Align, type DesignDocData, type DesignNode } from "./designModel.ts";
import { DesignMagicLayers } from "./DesignMagicLayers";
import type { DesignSystem } from "./designApi";
import type { SystemTokens } from "./designTemplates.ts";

interface Props {
  doc: DesignDocData; pageId: string; selection: string[]; tokens: SystemTokens; systems: DesignSystem[]; systemId: string; focusText: number;
  onChange: (d: DesignDocData, done?: boolean) => void; onAssistSystem: () => void; onSelect?: (ids: string[]) => void;
}

function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const hex6 = /^#[0-9a-f]{6}$/i.test(value) ? value : /^#[0-9a-f]{3}$/i.test(value) ? value.replace(/#(.)(.)(.)/, "#$1$1$2$2$3$3") : /^#[0-9a-f]{8}$/i.test(value) ? value.slice(0, 7) : "#ffffff";
  return (
    <div className="ds-field ds-color">
      <span className="ds-label">{label}</span>
      <input type="color" aria-label={label} value={hex6} onChange={(e) => onChange(e.target.value)} />
      <input className="ds-input" dir="ltr" aria-label={`${label} (hex)`} value={text} maxLength={11} onChange={(e) => setText(e.target.value)} onBlur={() => onChange(safeColor(text.trim(), value))} onKeyDown={(e) => e.key === "Enter" && onChange(safeColor(text.trim(), value))} />
    </div>
  );
}

function Num({ label, value, min, max, step = 1, onChange }: { label: string; value: number; min?: number; max?: number; step?: number; onChange: (v: number) => void }) {
  return (
    <label className="ds-field">
      <span className="ds-label">{label}</span>
      <input className="ds-input" dir="ltr" type="number" value={Math.round(value * 100) / 100} min={min} max={max} step={step} onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v)) onChange(min !== undefined || max !== undefined ? Math.max(min ?? -Infinity, Math.min(max ?? Infinity, v)) : v); }} />
    </label>
  );
}

const FONTS = ["Inter, system-ui, sans-serif", "Georgia, Times New Roman, serif", "Arial Black, Impact, sans-serif", "Courier New, monospace", "Trebuchet MS, sans-serif"];
const ALIGNS: Align[] = ["left", "hcenter", "right", "top", "vcenter", "bottom"];

export function DesignProps({ doc, pageId, selection, tokens, systems, systemId, focusText, onChange, onAssistSystem, onSelect }: Props) {
  const t = useT();
  const page = pageOf(doc, pageId);
  const sel = page.nodes.filter((n) => selection.includes(n.id));
  const textRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { if (focusText) textRef.current?.focus(); }, [focusText]);
  const set = (patch: Partial<DesignNode>) => onChange(updateNodes(doc, pageId, selection, patch));

  if (!sel.length) {
    const sys = systems.find((s) => s.id === systemId);
    return (
      <div className="ds-props">
        <h3 className="ds-h3">{t("design.props.page", { name: page.name })}</h3>
        <ColorField label={t("design.props.background")} value={page.background} onChange={(v) => onChange(setBackground(doc, pageId, v))} />
        <p className="ds-muted">{t("design.props.size", { w: doc.width, h: doc.height })}</p>
        <h3 className="ds-h3">{t("design.props.system")}</h3>
        {sys ? <p><strong>{sys.name}</strong>{sys.attribution && <><br /><small className="ds-muted">{sys.attribution}</small></>}</p> : <p className="ds-muted">{t("design.props.system.none")}</p>}
        <div className="ds-swatches" aria-hidden="true">{[tokens.bg, tokens.surface, tokens.fg, tokens.accent, tokens.muted].map((c, i) => <span key={i} style={{ background: c }} />)}</div>
        <button type="button" className="ds-btn" onClick={onAssistSystem}>{t("design.props.system.apply")}</button>
        <p className="ds-muted">{t("design.props.empty")}</p>
      </div>
    );
  }

  if (sel.length > 1) {
    return (
      <div className="ds-props">
        <h3 className="ds-h3">{tn("design.props.multi", sel.length)}</h3>
        <div className="ds-grid3">
          {ALIGNS.map((a) => <button key={a} type="button" className="ds-btn is-small" onClick={() => onChange(align(doc, pageId, selection, a))}>{t(`design.align.${a}` as Key)}</button>)}
        </div>
        <div className="ds-grid2">
          <button type="button" className="ds-btn is-small" disabled={sel.length < 3} onClick={() => onChange(distribute(doc, pageId, selection, "h"))}>{t("design.distribute.h")}</button>
          <button type="button" className="ds-btn is-small" disabled={sel.length < 3} onClick={() => onChange(distribute(doc, pageId, selection, "v"))}>{t("design.distribute.v")}</button>
        </div>
        <ColorField label={t("design.props.fill")} value={sel[0].fill} onChange={(v) => set({ fill: v })} />
      </div>
    );
  }

  const n = sel[0];
  return (
    <div className="ds-props">
      <label className="ds-field"><span className="ds-label">{t("design.props.name")}</span><input className="ds-input" value={n.name} maxLength={60} onChange={(e) => set({ name: e.target.value })} /></label>
      {n.locked && <p className="ds-pill is-warn">{t("design.props.locked")}</p>}
      <div className="ds-grid2">
        <button type="button" className="ds-btn is-small" onClick={() => onChange(reorder(doc, pageId, n.id, "up"))} aria-keyshortcuts="]">↑ {t("design.order.up")}</button>
        <button type="button" className="ds-btn is-small" onClick={() => onChange(reorder(doc, pageId, n.id, "down"))} aria-keyshortcuts="[">↓ {t("design.order.down")}</button>
      </div>
      <div className="ds-grid2">
        <Num label="X" value={n.x} onChange={(v) => set({ x: v })} />
        <Num label="Y" value={n.y} onChange={(v) => set({ y: v })} />
        <Num label={t("design.props.w")} value={n.w} min={1} onChange={(v) => set({ w: v })} />
        <Num label={t("design.props.h")} value={n.h} min={1} onChange={(v) => set({ h: v })} />
        <Num label={t("design.props.rotation")} value={n.rotation} min={-180} max={180} onChange={(v) => set({ rotation: v })} />
        <Num label={t("design.props.opacity")} value={Math.round(n.opacity * 100)} min={0} max={100} onChange={(v) => set({ opacity: v / 100 })} />
      </div>
      <div className="ds-grid3">
        {ALIGNS.map((a) => <button key={a} type="button" className="ds-btn is-small" onClick={() => onChange(align(doc, pageId, selection, a))}>{t(`design.align.${a}` as Key)}</button>)}
      </div>
      {n.type !== "image" && <ColorField label={n.type === "line" ? t("design.props.color") : t("design.props.fill")} value={n.type === "line" ? n.stroke : n.fill} onChange={(v) => set(n.type === "line" ? { stroke: v } : { fill: v })} />}
      {(n.type === "rect" || n.type === "ellipse" || n.type === "polygon") && (
        <>
          <label className="ds-check"><input type="checkbox" checked={!!n.fill2} onChange={(e) => set(e.target.checked ? { fill2: tokens.accent, gradientAngle: 90 } : { fill2: undefined })} />{t("design.props.gradient")}</label>
          {n.fill2 && <><ColorField label={t("design.props.fill2")} value={n.fill2} onChange={(v) => set({ fill2: v })} /><Num label={t("design.props.angle")} value={n.gradientAngle ?? 90} min={-360} max={360} onChange={(v) => set({ gradientAngle: v })} /></>}
        </>
      )}
      {n.type !== "line" && <><ColorField label={t("design.props.stroke")} value={n.stroke} onChange={(v) => set({ stroke: v })} /><Num label={t("design.props.strokeWidth")} value={n.strokeWidth} min={0} max={200} onChange={(v) => set({ strokeWidth: v })} /></>}
      {n.type === "line" && <Num label={t("design.props.strokeWidth")} value={n.strokeWidth} min={1} max={200} onChange={(v) => set({ strokeWidth: v })} />}
      {(n.type === "rect" || n.type === "image") && <Num label={t("design.props.radius")} value={n.radius} min={0} onChange={(v) => set({ radius: v })} />}
      {n.type === "image" && n.src && !n.locked && <DesignMagicLayers doc={doc} pageId={pageId} node={n} onChange={onChange} onSelect={onSelect} />}
      {n.type === "polygon" && <Num label={t("design.props.sides")} value={n.sides ?? 6} min={3} max={12} onChange={(v) => set({ sides: Math.round(v) })} />}
      {n.type === "text" && (
        <>
          <label className="ds-field"><span className="ds-label">{t("design.props.text")}</span><textarea ref={textRef} className="ds-input" rows={3} maxLength={4000} value={n.text ?? ""} onChange={(e) => set({ text: e.target.value })} /></label>
          <div className="ds-grid2">
            <Num label={t("design.props.fontSize")} value={n.fontSize ?? 32} min={4} max={800} onChange={(v) => set({ fontSize: v })} />
            <label className="ds-field"><span className="ds-label">{t("design.props.weight")}</span>
              <select className="ds-input" value={n.fontWeight ?? 400} onChange={(e) => set({ fontWeight: Number(e.target.value) })}>{[300, 400, 500, 600, 700, 800, 900].map((w) => <option key={w} value={w}>{w}</option>)}</select>
            </label>
          </div>
          <label className="ds-field"><span className="ds-label">{t("design.props.font")}</span>
            <select className="ds-input" value={n.fontFamily} onChange={(e) => set({ fontFamily: e.target.value })}>
              {[...new Set([n.fontFamily ?? "", tokens.fontDisplay, tokens.fontBody, ...FONTS])].filter(Boolean).map((f) => <option key={f} value={f}>{f.split(",")[0]}</option>)}
            </select>
          </label>
          <div className="ds-seg" role="group" aria-label={t("design.props.textAlign")}>
            {(["start", "middle", "end"] as const).map((a) => <button key={a} type="button" className="ds-btn is-small" aria-pressed={(n.align ?? "start") === a} onClick={() => set({ align: a })}>{t(`design.props.align.${a}` as Key)}</button>)}
          </div>
        </>
      )}
      <label className="ds-field"><span className="ds-label">{t("design.props.anim")}</span>
        <select className="ds-input" value={n.anim ?? "none"} onChange={(e) => set({ anim: e.target.value as DesignNode["anim"], animDelay: n.animDelay ?? 0, animDuration: n.animDuration ?? 0.8 })}>
          {(["none", "fade", "rise", "zoom", "spin", "pulse"] as const).map((a) => <option key={a} value={a}>{t(`design.anim.${a}` as Key)}</option>)}
        </select>
      </label>
      {n.anim && n.anim !== "none" && <div className="ds-grid2"><Num label={t("design.props.delay")} value={n.animDelay ?? 0} min={0} max={30} step={0.1} onChange={(v) => set({ animDelay: v })} /><Num label={t("design.props.duration")} value={n.animDuration ?? 0.8} min={0.1} max={30} step={0.1} onChange={(v) => set({ animDuration: v })} /></div>}
    </div>
  );
}
