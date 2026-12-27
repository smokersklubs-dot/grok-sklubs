import { useId, useMemo, useState } from "react";
import { useT, useLocale } from "../i18n";
import { FONTS, cropPixels, type GraphicDoc, type Layer } from "../lib/creative-graphics/document";
import { TEMPLATES, templateDoc, type Template } from "../lib/creative-graphics/templates";
import { aiModelLabel, thumbUrl, type AiStatus, type BrandKit } from "../lib/creative-graphics/designapi";
import type { DesignInfo } from "../lib/creative-graphics/useDesignSync";
import { gradientPoints } from "../lib/creative-graphics/compose";
import { PRINT_FORMATS, printDefaults, pdfPageGeometry, DEFAULT_PRINT_OPTIONS, type PrintOptions, type PrintDpi } from "../lib/creative-graphics/pdf";

// The other screens of the Design Studio: library, new design (formats and templates), brand kit, download.
// They only show and ask; the editor (DesignStudio.tsx) owns the document and does the work.

const FORMATS: [string, number, number][] = [["cvx.format.square", 1080, 1080], ["cvx.format.story", 1080, 1920], ["cvx.format.landscape", 1920, 1080], ["cvx.format.portrait", 1080, 1350], ...PRINT_FORMATS.map(p=>[p.name,p.width,p.height] as [string,number,number])];
const when = (ms: number) => new Date(ms).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });

/** A small drawing of a design (templates, version previews): shapes and the first words of each text. */
export function MiniPage({ doc, label }: { doc: Pick<GraphicDoc, "width" | "height" | "background" | "layers">; label: string }) {
  const prefix=useId().replace(/[^\w-]/g,"");
  const clip = (l: Layer) => `mp-${prefix}-${l.id}`;
  return (
    <svg className="ds-mini" viewBox={`0 0 ${doc.width} ${doc.height}`} role="img" aria-label={label} preserveAspectRatio="xMidYMid meet">
      <rect width={doc.width} height={doc.height} style={{ fill: doc.background }} />
      {doc.layers.filter((l) => l.visible).map((l) => {
        const o = { opacity: l.opacity, mixBlendMode:l.blendMode&&l.blendMode!=="source-over"?l.blendMode:"normal" as const };
        if (l.type === "rect"||l.type==="ellipse"){
          const g=l.gradient?gradientPoints(l,l.gradient):null, id=clip(l)+"-gradient", ox=l.x+(l.type==="ellipse"?l.width/2:0),oy=l.y+(l.type==="ellipse"?l.height/2:0),fill=g?`url(#${id})`:l.fill;
          return <g key={l.id} transform={`rotate(${l.rotation} ${l.x} ${l.y})`} style={o}>{g&&<defs><linearGradient id={id} gradientUnits="userSpaceOnUse" x1={ox+g.start.x} y1={oy+g.start.y} x2={ox+g.end.x} y2={oy+g.end.y}>{l.gradient!.stops.map((v,i)=><stop key={i} offset={v.offset} style={{stopColor:v.color}} />)}</linearGradient></defs>}{l.type==="rect"?<rect x={l.x} y={l.y} width={l.width} height={l.height} style={{fill}} />:<ellipse cx={ox} cy={oy} rx={l.width/2} ry={l.height/2} style={{fill}} />}</g>;
        }
        if (l.type === "text") {
          const ty=l.typography, align=ty?.align, x=l.x+(align==="center"?l.width/2:align==="right"?l.width:0);
          return <g key={l.id} transform={`rotate(${l.rotation} ${l.x} ${l.y})`}><clipPath id={clip(l)}><rect x={l.x} y={l.y} width={l.width} height={l.height} /></clipPath><text x={x} y={l.y+(l.fontSize??40)} textAnchor={align==="center"?"middle":align==="right"?"end":"start"} fontSize={l.fontSize} clipPath={`url(#${clip(l)})`} style={{fill:l.fill,fontFamily:l.fontFamily??"Inter, system-ui, sans-serif",fontWeight:ty?.weight??"normal",fontStyle:ty?.style??"normal",letterSpacing:ty?.letterSpacing,textDecoration:ty?.decoration, ...o}}>{(l.text??"").split("\n")[0].slice(0,28)}</text></g>;
        }
        const crop = cropPixels(l.crop,100,100);
        return <svg key={l.id} x={l.x} y={l.y} width={l.width} height={l.height} viewBox={`${crop.x} ${crop.y} ${crop.width} ${crop.height}`} preserveAspectRatio="none" style={{...o,overflow:"hidden"}}>{l.mask&&<defs><mask id={clip(l)+"-alpha"} style={{maskType:"alpha"}} maskUnits="userSpaceOnUse" x={0} y={0} width={100} height={100}><image href={l.mask} width={100} height={100} preserveAspectRatio="none"/></mask></defs>}<image href={l.src} width={100} height={100} preserveAspectRatio="none" mask={l.mask?`url(#${clip(l)}-alpha)`:undefined}/></svg>;
      })}
    </svg>
  );
}

export function DesignLibrary({ list, currentId, botName, onOpen, onCopy, onTemplate, onDelete, onNew }: {
  list: DesignInfo[]; currentId: string; botName: (id: string) => string;
  onOpen: (id: string) => void; onCopy: (id: string) => void; onTemplate: (id: string) => void; onDelete: (id: string) => void; onNew: () => void;
}) {
  const t = useT();
  const [q, setQ] = useState(""), [armed, setArmed] = useState("");
  const shown = useMemo(() => { const n = q.trim().toLowerCase(); return n ? list.filter((d) => d.title.toLowerCase().includes(n)) : list; }, [list, q]);
  return (
    <section className="ds-screen" data-testid="design-library" aria-label={t("cvx.library")}>
      <div className="ds-screen-head">
        <h2>{t("cvx.library")}</h2>
        <input className="ds-search" type="search" aria-label={t("cvx.searchDesigns")} placeholder={t("cvx.searchDesigns")} value={q} onChange={(e) => setQ(e.target.value)} />
        <button className="btn btn-accent" onClick={onNew}>{t("cvx.new")}</button>
      </div>
      {!list.length ? <p className="ds-hint">{t("cvx.libraryEmpty")}</p> : !shown.length ? <p className="ds-hint">{t("cvx.libraryNoMatch")}</p> : (
        <ul className="ds-cards">
          {shown.map((d) => (
            <li key={d.id} className={`ds-card ${d.id === currentId ? "on" : ""}`}>
              <button className="ds-card-pic" onClick={() => onOpen(d.id)} aria-label={`${t("cvx.openDesign")} · ${d.title}`}>
                {d.thumb ? <img src={thumbUrl(d)} alt="" loading="lazy" width={160} height={160} /> : <span className="ds-card-blank">{d.width}×{d.height}</span>}
              </button>
              <strong className="ds-card-title" title={d.title}>{d.title}</strong>
              <span className="ds-card-meta">{d.width}×{d.height} · {t("cvx.pagesCount", { n: d.pages ?? 1 })} · {when(d.updatedAt)}</span>
              {d.updatedBy?.startsWith("bot:") && <span className="ds-badge">{t("cvx.lastEditBy", { name: botName(d.updatedBy.slice(4)) })}</span>}
              <span className="ds-row ds-card-actions">
                <button className="btn compact" onClick={() => onCopy(d.id)}>{t("cvx.duplicate")}</button>
                <button className="btn compact" onClick={() => onTemplate(d.id)}>{t("cvx.keepAsTemplate")}</button>
                <button className={`btn compact ${armed === d.id ? "is-armed" : "btn-ghost-danger"}`} onClick={() => { if (armed !== d.id) { setArmed(d.id); setTimeout(() => setArmed(""), 4000); } else { setArmed(""); onDelete(d.id); } }}>{armed === d.id ? t("cvx.confirmDelete") : t("cvx.delete")}</button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function DesignNew({ templates, onBlank, onBuiltin, onUser, onRemoveTemplate }: {
  templates: DesignInfo[]; onBlank: (w: number, h: number) => void; onBuiltin: (doc: GraphicDoc, name: string) => void; onUser: (id: string) => void; onRemoveTemplate: (id: string) => void;
}) {
  const t = useT();
  const [w, setW] = useState(1080), [h, setH] = useState(1080);
  const text = (k: string) => t(k as never);
  const ok = Number.isInteger(w) && Number.isInteger(h) && w >= 1 && h >= 1 && w <= 8000 && h <= 8000 && w * h <= 16_000_000;
  const built = useMemo(() => TEMPLATES.map((tp: Template) => ({ tp, doc: templateDoc(tp, (k) => t(k as never)) })), [t]);
  return (
    <section className="ds-screen" data-testid="design-new" aria-label={t("cvx.newDesign")}>
      <div className="ds-screen-head"><h2>{t("cvx.newDesign")}</h2></div>
      <h3>{t("cvx.chooseFormat")}</h3>
      <div className="ds-formats">
        {FORMATS.map(([k, fw, fh]) => <button key={k} className="ds-format-card" onClick={() => onBlank(fw, fh)}><span className="ds-fmt-box" style={{ aspectRatio: `${fw} / ${fh}` }} /><strong>{k.startsWith("cvx.")?text(k):k}</strong><span>{fw}×{fh}</span></button>)}
        <form className="ds-custom" onSubmit={(e) => { e.preventDefault(); if (ok) onBlank(w, h); }}>
          <strong>{t("cvx.customSize")}</strong>
          <span className="ds-row"><input type="number" aria-label={t("cvx.w")} value={w} min={1} max={8000} onChange={(e) => setW(Number(e.target.value))} />×<input type="number" aria-label={t("cvx.h")} value={h} min={1} max={8000} onChange={(e) => setH(Number(e.target.value))} /></span>
          <button className="btn compact" type="submit" disabled={!ok}>{t("cvx.create")}</button>
        </form>
      </div>
      <h3>{t("cvx.templates")}</h3>
      <ul className="ds-cards ds-tpls" data-testid="design-templates">
        {built.map(({ tp, doc }) => (
          <li key={tp.id} className="ds-card">
            <button className="ds-card-pic" onClick={() => onBuiltin(doc, text(`cvx.tpl.${tp.id}`))} aria-label={`${t("cvx.useTemplate")} · ${text(`cvx.tpl.${tp.id}`)}`}><MiniPage doc={doc} label={text(`cvx.tpl.${tp.id}`)} /></button>
            <strong className="ds-card-title">{text(`cvx.tpl.${tp.id}`)}</strong>
            <span className="ds-card-meta">{tp.width}×{tp.height}</span>
          </li>
        ))}
      </ul>
      <h3>{t("cvx.myTemplates")}</h3>
      {!templates.length ? <p className="ds-hint">{t("cvx.myTemplatesEmpty")}</p> : (
        <ul className="ds-cards ds-tpls" data-testid="design-my-templates">
          {templates.map((d) => (
            <li key={d.id} className="ds-card">
              <button className="ds-card-pic" onClick={() => onUser(d.id)} aria-label={`${t("cvx.useTemplate")} · ${d.title}`}>{d.thumb ? <img src={thumbUrl(d)} alt="" loading="lazy" width={160} height={160} /> : <span className="ds-card-blank">{d.width}×{d.height}</span>}</button>
              <strong className="ds-card-title" title={d.title}>{d.title}</strong>
              <span className="ds-card-meta">{d.width}×{d.height} · {t("cvx.pagesCount", { n: d.pages ?? 1 })}</span>
              <button className="btn compact btn-ghost-danger" onClick={() => onRemoveTemplate(d.id)}>{t("cvx.delete")}</button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const HEX = /^#[0-9a-f]{6}$/i;
export function DesignBrand({ brand, onSave, onError }: { brand: BrandKit; onSave: (b: BrandKit) => Promise<void>; onError: (m: string) => void }) {
  const t = useT();
  const [b, setB] = useState<BrandKit>(brand), [busy, setBusy] = useState(false), [saved, setSaved] = useState(false);
  const [cName, setCName] = useState(""), [cVal, setCVal] = useState("#7a3cff");
  const set = (p: Partial<BrandKit>) => { setB((x) => ({ ...x, ...p })); setSaved(false); };
  const logo = (f: File) => {
    if (!/^image\/(png|jpeg|webp)$/.test(f.type) || f.size > 1_000_000) { onError(t("cvx.logoRules")); return; }
    const r = new FileReader(); r.onload = () => set({ logo: String(r.result) }); r.readAsDataURL(f);
  };
  const toggleFont = (f: string) => set({ fonts: b.fonts.includes(f) ? b.fonts.filter((x) => x !== f) : b.fonts.length < 4 ? [...b.fonts, f] : b.fonts });
  return (
    <section className="ds-screen" data-testid="design-brand" aria-label={t("cvx.brand")}>
      <div className="ds-screen-head"><h2>{t("cvx.brand")}</h2><button className="btn btn-accent" disabled={busy} onClick={async () => { setBusy(true); try { await onSave(b); setSaved(true); } catch (e) { onError((e as Error).message); } finally { setBusy(false); } }}>{busy ? t("cvx.saving") : saved ? t("cvx.brandSaved") : t("cvx.saveBrand")}</button></div>
      <p className="ds-hint">{t("cvx.brandHint")}</p>
      <div className="ds-brand-grid">
        <div className="ds-panel">
          <label><span className="ds-lbl">{t("cvx.brandName")}</span><input value={b.name} maxLength={60} onChange={(e) => set({ name: e.target.value })} /></label>
          <div><span className="ds-lbl">{t("cvx.logo")}</span>
            <div className="ds-logo">{b.logo ? <img src={b.logo} alt={t("cvx.logo")} /> : <span className="ds-hint">{t("cvx.noLogo")}</span>}</div>
            <span className="ds-row"><label className="btn compact">{t("cvx.chooseLogo")}<input type="file" hidden accept="image/png,image/jpeg,image/webp" onChange={(e) => { const f = e.target.files?.[0]; if (f) logo(f); e.target.value = ""; }} /></label>{b.logo && <button className="btn compact btn-ghost-danger" onClick={() => set({ logo: null })}>{t("cvx.removeLogo")}</button>}</span>
          </div>
        </div>
        <div className="ds-panel">
          <span className="ds-lbl">{t("cvx.brandColors")} · {b.colors.length}/12</span>
          <ul className="ds-brand-colors">
            {b.colors.map((c, i) => <li key={c.value + i}><span className="ds-chipcolor" style={{ background: c.value }} /><span>{c.name || c.value}</span><code>{c.value}</code><button className="ds-ico" aria-label={`${t("cvx.delete")} · ${c.name || c.value}`} onClick={() => set({ colors: b.colors.filter((_, k) => k !== i) })}>×</button></li>)}
            {!b.colors.length && <li className="ds-hint">{t("cvx.noBrandColors")}</li>}
          </ul>
          {b.colors.length < 12 && <span className="ds-row"><input type="color" aria-label={t("cvx.colour")} value={cVal} onChange={(e) => setCVal(e.target.value)} /><input aria-label={t("cvx.colorName")} placeholder={t("cvx.colorName")} maxLength={30} value={cName} onChange={(e) => setCName(e.target.value)} /><button className="btn compact" disabled={!HEX.test(cVal)} onClick={() => { set({ colors: [...b.colors, { name: cName.trim(), value: cVal.toLowerCase() }] }); setCName(""); }}>{t("cvx.addColor")}</button></span>}
        </div>
        <div className="ds-panel">
          <span className="ds-lbl">{t("cvx.brandFonts")} · {b.fonts.length}/4</span>
          <ul className="ds-fonts">{FONTS.map((f) => <li key={f}><label className="ds-grant"><input type="checkbox" checked={b.fonts.includes(f)} onChange={() => toggleFont(f)} /><span style={{ fontFamily: f }}>{f} — Aa 123</span></label></li>)}</ul>
        </div>
      </div>
    </section>
  );
}

export type ExportKind = "png" | "jpg" | "pdf" | "webm" | "json";
export function DesignExport({ pages, current, dimensions = [], hasAnim, busy, onExport }: { pages: number; current: number; dimensions?: {width:number;height:number}[]; hasAnim: boolean; busy: boolean; onExport: (kind: ExportKind, scope: "page" | "all", options?:PrintOptions) => void }) {
  const t = useT(), locale=useLocale();
  const labels=locale==="fr"?{dpi:"Résolution d’impression (dpi)",bleed:"Fond perdu déjà dessiné (par côté)",size:"Taille du document",trim:"Taille après coupe",note:"PDF raster RVB : ces réglages ne créent pas de nouveaux pixels. Le fond perdu est une zone déjà dessinée, pas une marge ajoutée. Pas de conversion CMJN, de tracés vectoriels ni de traits de coupe.",invalid:"Impossible avec ce fond perdu ou ces dimensions."}:locale==="zh"?{dpi:"打印分辨率 (dpi)",bleed:"已绘制的出血（每边）",size:"完整尺寸",trim:"裁切后尺寸",note:"RGB 位图 PDF 不增加图像像素。出血必须已绘制，不会自动延伸。不转换 CMYK、不矢量化、不添加裁切标记。",invalid:"该出血或尺寸不可用。"}:{dpi:"Print resolution (dpi)",bleed:"Already drawn bleed (each side)",size:"Full size",trim:"Trimmed size",note:"Raster RGB PDF: no extra pixels are created. Bleed must already be drawn, not extended by this export. No CMYK conversion, vectors or crop marks.",invalid:"This bleed or page size is not possible."};
  const [kind, setKind] = useState<ExportKind>("png"), [scope, setScope] = useState<"page" | "all">("page");
  const [print,setPrint]=useState<PrintOptions>(()=>dimensions[current]?printDefaults(dimensions[current].width,dimensions[current].height):{...DEFAULT_PRINT_OPTIONS});
  const printPages=(scope==="all"?dimensions.map((d,i)=>({d,i})):dimensions[current]?[{d:dimensions[current],i:current}]:[]).map(({d,i})=>{try{return {d,i,geometry:pdfPageGeometry(d.width,d.height,print)}}catch{return {d,i,geometry:null}}});
  const printInvalid=kind==="pdf"&&printPages.some(p=>!p.geometry);
  const mm=(n:number)=>new Intl.NumberFormat(locale,{maximumFractionDigits:2}).format(n);
  const KINDS: [ExportKind, string, string][] = [["png", "PNG", "cvx.exportPngHint"], ["jpg", "JPG", "cvx.exportJpgHint"], ["pdf", "PDF", "cvx.exportPdfHint"], ["webm", "WebM", "cvx.exportWebmHint"], ["json", "JSON", "cvx.exportJsonHint"]];
  const video = kind === "webm", json = kind === "json";
  return (
    <section className="ds-screen" data-testid="design-export" aria-label={t("cvx.download")}>
      <div className="ds-screen-head"><h2>{t("cvx.download")}</h2></div>
      <div className="ds-formats" role="radiogroup" aria-label={t("cvx.fileFormat")}>
        {KINDS.map(([k, name, hint]) => <button key={k} role="radio" aria-checked={kind === k} className={`ds-format-card ${kind === k ? "on" : ""}`} onClick={() => setKind(k)}><strong>{name}</strong><span>{t(hint as never)}</span></button>)}
      </div>
      {pages > 1 && !video && !json && (
        <div className="ds-row" role="radiogroup" aria-label={t("cvx.whichPages")}>
          <label className="ds-grant"><input type="radio" name="scope" checked={scope === "page"} onChange={() => setScope("page")} /><span>{t("cvx.currentPage", { n: current + 1 })}</span></label>
          <label className="ds-grant"><input type="radio" name="scope" checked={scope === "all"} onChange={() => setScope("all")} /><span>{t("cvx.allPages", { n: pages })}</span></label>
        </div>
      )}
      {kind==="pdf" && <div className="ds-field" data-testid="pdf-print-options">
        <label>{labels.dpi}<select aria-label={labels.dpi} value={print.dpi} onChange={e=>setPrint(p=>({...p,dpi:Number(e.target.value) as PrintDpi}))} disabled={busy}>{[96,150,300].map(n=><option key={n} value={n}>{n} dpi</option>)}</select></label>
        <label>{labels.bleed}<select aria-label={labels.bleed} value={print.bleedMm} disabled={busy} onChange={e=>setPrint(p=>({...p,bleedMm:Number(e.target.value) as 0|3}))}><option value={0}>0 mm</option><option value={3}>3 mm</option></select></label>
        {printPages.map(({d,i,geometry:g})=><p key={i} className="ds-hint">{t("cvx.currentPage",{n:i+1})} · {d.width}×{d.height} px · {g?<>{labels.size}: {mm(g.widthMm)}×{mm(g.heightMm)} mm{print.bleedMm>0&&<> · {labels.trim}: {mm(g.trimWidthMm)}×{mm(g.trimHeightMm)} mm</>}</>:labels.invalid}</p>)}
        <p className="ds-hint">{labels.note}</p>
      </div>}
      {video && !hasAnim && <p className="ds-hint" role="status">{t("cvx.noAnimation")}</p>}
      <button className="btn btn-accent" disabled={busy || printInvalid || (video && !hasAnim)} onClick={() => onExport(kind, video || json ? "page" : scope,kind==="pdf"?print:undefined)}>{busy ? t("cvx.exporting") : t("cvx.downloadNow")}</button>
    </section>
  );
}

/** Generate a picture with the server's picture service (Nano Banana 3 when configured): prompt, companion the cost is booked under, price confirmation. */
export function DesignGenerate({ status, bots, onGenerate, onBack }: {
  status: AiStatus | null; bots: { id: string; name: string }[]; onBack: () => void;
  onGenerate: (prompt: string, botId: string, acceptUsd: number) => Promise<void>;
}) {
  const t = useT();
  const [prompt, setPrompt] = useState(""), [botId, setBotId] = useState(bots[0]?.id ?? ""), [confirm, setConfirm] = useState(false), [busy, setBusy] = useState(false);
  const priced = !!status && status.cost.known && status.cost.usd > 0;
  const ready = !!status?.configured && bots.length > 0 && prompt.trim().length > 0;
  return (
    <section className="ds-screen" data-testid="design-generate" aria-label={t("cvx.ai.title")}>
      <div className="ds-screen-head"><h2>{t("cvx.ai.title")}</h2><button className="btn" onClick={onBack}>{t("cvx.ai.back")}</button></div>
      {!status?.configured ? <p className="ds-hint" data-testid="ai-unavailable">{t("cvx.ai.unavailable")}</p> : <>
        <p className="ds-hint">{t("cvx.ai.model", { model: aiModelLabel(status.model) })}</p>
        <label className="ds-field">{t("cvx.ai.prompt")}
          <textarea rows={4} maxLength={1500} value={prompt} disabled={busy} onChange={(e) => { setPrompt(e.target.value); setConfirm(false); }} placeholder={t("cvx.ai.promptHint")} />
        </label>
        {bots.length === 0 ? <p className="ds-hint">{t("cvx.ai.noBot")}</p> : (
          <label className="ds-field">{t("cvx.ai.bot")}
            <select value={botId} disabled={busy} onChange={(e) => setBotId(e.target.value)}>{bots.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
          </label>
        )}
        <p className="ds-hint">{priced ? t("cvx.ai.price", { usd: status.cost.usd }) : status.cost.free ? t("cvx.ai.free") : t("cvx.ai.priceUnknown")}</p>
        <div className="ds-screen-actions">
          <button className="btn btn-accent" disabled={!ready || busy} onClick={async () => {
            if (priced && !confirm) { setConfirm(true); return; }
            setBusy(true);
            try { await onGenerate(prompt.trim(), botId, status.cost.usd); } finally { setBusy(false); setConfirm(false); }
          }}>{busy ? t("cvx.ai.generating") : confirm ? t("cvx.ai.confirm", { usd: status.cost.usd }) : t("cvx.ai.generate")}</button>
        </div>
      </>}
    </section>
  );
}
