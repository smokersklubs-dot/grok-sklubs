/**
 * Design Studio — « Nouveau design » for one studio: its templates (drawn with the chosen design system, preview
 * shown), or a blank page of a common size, a title and the design system. Creating saves version 1 on the server and
 * opens the editor. A modal dialog (<dialog>): focus moves in, Escape closes, focus returns to the studio's button.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useT, type Key } from "../../i18n";
import { useDesignApi, errText, type DesignFull, type DesignSystem } from "./designApi";
import { blankDoc, HOUSE_TOKENS, TEMPLATES, type StudioId, type Texts } from "./designTemplates.ts";
import { pageSvg } from "./designSvg.ts";

const SIZES: Record<StudioId, [number, number][]> = {
  graphic: [[1080, 1350], [1080, 1080], [2480, 3508]], uiux: [[390, 844], [1440, 900]], web: [[1440, 2000], [1440, 900]],
  presentation: [[1920, 1080], [1280, 720]], motion: [[1080, 1080], [1080, 1920]], image: [[1080, 1080], [1600, 900]],
  brand: [[1600, 1000]], wallpaper: [[2560, 1440], [1170, 2532]],
};

export function useTemplateTexts(): Texts {
  const t = useT();
  return useMemo(() => ({ title: t("design.tpl.title"), subtitle: t("design.tpl.subtitle"), body: t("design.tpl.body"), cta: t("design.tpl.cta"), brand: t("design.tpl.brand"), slide: (n: number) => t("design.tpl.slide", { n }) }), [t]);
}

export function DesignNewDialog({ studio, systems, initialSystem, onClose, onCreated, onGraphicCreated }: { studio: StudioId; systems: DesignSystem[]; initialSystem: string; onClose: () => void; onCreated: (d: Pick<DesignFull,"id">) => void; onGraphicCreated?: (title:string,w:number,h:number)=>Promise<Pick<DesignFull,"id">> }) {
  const t = useT();
  const designApi=useDesignApi();
  const tx = useTemplateTexts();
  const ref = useRef<HTMLDialogElement>(null);
  const templates = TEMPLATES.filter((x) => x.studio === studio);
  const [choice, setChoice] = useState<string>(templates[0]?.id ?? "blank-0");
  const [systemId, setSystemId] = useState(initialSystem);
  const [title, setTitle] = useState(t(`design.studio.${studio}.name` as Key));
  const [busy, setBusy] = useState(false);
  const submitting=useRef(false), alive=useRef(true);
  useEffect(()=>{alive.current=true; return ()=>{alive.current=false;};},[]);
  const [msg, setMsg] = useState("");
  const tokens = systems.find((s) => s.id === systemId)?.tokens ?? HOUSE_TOKENS;

  useEffect(() => { const d = ref.current; if (d && !d.open) d.showModal(); return () => d?.close(); }, []);

  const build = (id: string) => {
    const tpl = templates.find((x) => x.id === id);
    if (tpl) return tpl.build(tokens, tx);
    const [w, h] = SIZES[studio][Number(id.split("-")[1]) || 0];
    return blankDoc(w, h, tokens.bg);
  };
  const previews = useMemo(() => Object.fromEntries([...templates.map((x) => x.id), ...SIZES[studio].map((_, i) => `blank-${i}`)].map((id) => [id, `data:image/svg+xml;charset=utf-8,${encodeURIComponent(pageSvg(build(id), 0))}`])), [systemId, tx]); // eslint-disable-line react-hooks/exhaustive-deps

  const create = async (graphic=false) => {
    if(submitting.current) return; submitting.current=true;
    setBusy(true); setMsg("");
    try { const name=title.trim() || t("design.untitled");if(graphic){if(!onGraphicCreated||!choice.startsWith("blank-"))throw new Error("design.err.generic");const d=build(choice);const created=await onGraphicCreated(name,d.width,d.height);if(alive.current)onCreated(created);}else{const created=await designApi.create({ title:name, studio, systemId, doc: build(choice) }); if(alive.current) onCreated(created);} }
    catch (e) { if(alive.current){setMsg(errText(t, e)); setBusy(false);} submitting.current=false; }
  };

  return (
    <dialog ref={ref} className="ds-dialog" aria-labelledby="ds-new-title" onCancel={(e) => { e.preventDefault(); if(!submitting.current)onClose(); }}>
      <form method="dialog" onSubmit={(e) => { e.preventDefault(); void create(); }}>
        <h2 id="ds-new-title">{t("design.new.title", { studio: t(`design.studio.${studio}.name` as Key) })}</h2>
        <label className="ds-field"><span className="ds-label">{t("design.title.label")}</span><input className="ds-input" value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} required /></label>
        <label className="ds-field"><span className="ds-label">{t("design.props.system")}</span>
          <select className="ds-input" value={systemId} onChange={(e) => setSystemId(e.target.value)}>
            {systems.map((s) => <option key={s.id} value={s.id}>{s.name}{s.source === "open-design" ? " · Open Design" : ""}</option>)}
          </select>
        </label>
        <fieldset className="ds-choices">
          <legend className="ds-label">{t("design.new.start")}</legend>
          {templates.map((x) => (
            <label key={x.id} className={`ds-choice${choice === x.id ? " is-on" : ""}`}>
              <input type="radio" name="tpl" value={x.id} checked={choice === x.id} onChange={() => setChoice(x.id)} className="ds-sr" />
              <img src={previews[x.id]} alt="" />
              <span>{t(`design.tpl.${x.key}` as Key)}</span>
            </label>
          ))}
          {SIZES[studio].map(([w, h], i) => (
            <label key={`blank-${i}`} className={`ds-choice${choice === `blank-${i}` ? " is-on" : ""}`}>
              <input type="radio" name="tpl" value={`blank-${i}`} checked={choice === `blank-${i}`} onChange={() => setChoice(`blank-${i}`)} className="ds-sr" />
              <img src={previews[`blank-${i}`]} alt="" />
              <span>{t("design.new.blank", { w, h })}</span>
            </label>
          ))}
        </fieldset>
        {msg && <p className="ds-note is-error" role="alert">{msg}</p>}
        <div className="ds-row-actions">
          <button type="button" className="ds-btn" disabled={busy} onClick={onClose}>{t("design.cancel")}</button>
          {onGraphicCreated&&(studio==="graphic"||studio==="image")&&choice.startsWith("blank-")&&<button type="button" className="ds-btn" disabled={busy} onClick={()=>void create(true)}>{t("design.home.advanced")}</button>}
          <button type="submit" className="ds-btn is-primary" disabled={busy} aria-busy={busy}>{t("design.new.create")}</button>
        </div>
      </form>
    </dialog>
  );
}
