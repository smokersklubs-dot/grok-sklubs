/**
 * « Design Studio » (DS02, `?view=design`): the native creative studio of Ollobu, in the Premium Light X-Field set.
 * Header (Higgsfield art + its loop, title + pill, the assisting companion), real counters, the gallery of studios
 * (graphic design, UI/UX, web, presentations, motion, image, brand, wallpaper — each opens « Nouveau design » with its
 * templates and a working editor), the owner's designs, and the design-systems library (brand kit, house look and
 * the Open Design systems with their Apache-2.0 attribution). `&design=<id>` in the address opens that design.
 */
import { lazy,Suspense,useCallback, useEffect, useMemo, useState } from "react";
import { tn, useT, type Key } from "../../i18n";
import { DesignEditor } from "./DesignEditor";
import { DesignHero } from "./DesignHero";
import { DesignLibrary } from "./DesignLibrary";
import { DesignMascot } from "./DesignMascot";
import { DesignNewDialog } from "./DesignNewDialog";
import { DesignAccountContext, useDesignApi, errText, type DesignSummary, type DesignSystem, type ImageStatus } from "./designApi";
import { STUDIOS, type StudioId } from "./designTemplates.ts";
import "./DesignStudio.css";
import { useStore } from "../../store";
import { IconButton } from "../ui";
import { activeDesignId,combineDesignCatalog,isGraphicDesignId,designIdFromAddress, designSearch, isDesignAddress, mayLeaveDesign } from "../../lib/designRoute";

import { createDesignApi,thumbUrl } from "../../lib/creative-graphics/designapi";
import { createDoc } from "../../lib/creative-graphics/document";
import type { DesignInfo } from "../../lib/creative-graphics/useDesignSync";
const GraphicEditor=lazy(()=>import("../DesignStudio"));

const param = () => (typeof location !== "undefined" ? designIdFromAddress(location.search) : null);
function setParam(id: string | null) {
  const u = new URL(location.href);
  u.search = designSearch(id);
  history.replaceState(history.state, "", u);
}

export function DesignStudio() {
  const account=useStore(s=>s.user?.id);
  const t=useT();
  return account?<DesignAccountContext.Provider value={account}><section className="main ds-native-shell" key={account}><div className="only-mobile ds-mobile-menu"><IconButton icon="menu" label={t("common.openMenu")} onClick={()=>useStore.getState().setMobileNav(true)}/></div><AccountDesignStudio/></section></DesignAccountContext.Provider>:null;
}
function AccountDesignStudio(){
  const designApi=useDesignApi();
  const account=useStore(s=>s.user?.id);
  const graphicApi=useMemo(()=>createDesignApi(account),[account]);
  const t = useT();
  const [open, setOpen] = useState<string | null>(param);
  const [docs, setDocs] = useState<DesignSummary[] | null>(null);
  const [graphicDocs,setGraphicDocs]=useState<DesignInfo[]|null>(null);
  const [systems, setSystems] = useState<DesignSystem[]>([]);
  const [image, setImage] = useState<ImageStatus | null>(null);
  const modal=useStore(s=>s.modal?.kind);
  const [creating, setCreating] = useState<StudioId | null>(null);
  const [filter, setFilter] = useState<StudioId | "all">("all");
  const [msg, setMsg] = useState("");

  const refresh = useCallback(() => {
    setMsg("");
    designApi.list().then(setDocs).catch((e) => { setMsg(errText(t, e)); });
    graphicApi.api<{designs:DesignInfo[]}>("GET","/designs").then(r=>{if(useStore.getState().user?.id===account)setGraphicDocs(r.designs);}).catch(()=>{if(useStore.getState().user?.id===account){setGraphicDocs(null);setMsg(t("design.err.generic"));}});
    designApi.systems().then(setSystems).catch(() => setSystems([]));
    designApi.imageStatus().then(setImage).catch(() => setImage(null));
  }, [t, designApi,graphicApi,account]);
  useEffect(() => { if (!open && modal!=="designStudio") refresh(); }, [open, refresh,modal]);

  const go = (id: string | null) => { if(useStore.getState().view!=="design"||useStore.getState().user?.id!==account)return;setParam(id); setOpen(id); };
  useEffect(() => {
    const onPop = () => {
      if (!isDesignAddress(location.search) || useStore.getState().view !== "design") return;
      const id = param();
      const current=activeDesignId(account)??open;
      if (id === current) return;
      if (!mayLeaveDesign(account)) { setParam(current); return; }
      setOpen(id);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [open,account]);
  const catalog=useMemo(()=>combineDesignCatalog(docs??[],graphicDocs??[]),[docs,graphicDocs]);
  const shown = useMemo(() => catalog.filter((d) => filter === "all" || d.studio === filter), [catalog, filter]);
  const odCount = systems.filter((s) => s.source === "open-design").length;
  const brand = systems.some((s) => s.source === "brand");

  if(open&&isGraphicDesignId(open))return <Suspense fallback={<p role="status">{t("design.loading")}</p>}><GraphicEditor key={open} initialId={open} onClose={()=>go(null)}/></Suspense>;
  if (open) return <DesignEditor key={open} id={open} onClose={() => go(null)} />;

  return (
    <div className="ds-page">
      <DesignHero mascot={<DesignMascot mood={docs === null ? "working" : "idle"} text={t("design.home.mascot")} size={72} />}>
        <div className="ds-hero-title">
          <h1>{t("design.home.title")}</h1>
          <span className="ds-badge">{t("design.home.badge")}</span>
        </div>
        <p className="ds-hero-sub">{t("design.home.subtitle")}</p>
        <button type="button" className="ds-btn is-primary ds-hero-cta" onClick={() => setCreating("graphic")}>＋ {t("design.home.new")}</button>
      </DesignHero>

      {msg && <p className="ds-note is-error" role="alert">{msg} <button type="button" className="ds-btn" onClick={refresh}>{t("common.tryAgain")}</button></p>}

      <section className="ds-stats" aria-label={t("design.home.stats")}>
        <article className="ds-stat"><img src="/xfield/icons/design-96.webp" alt="" width={48} height={48} /><div><h2>{t("design.stat.designs")}</h2><strong>{docs===null||graphicDocs===null?"—":catalog.length}</strong></div></article>
        <article className="ds-stat"><img src="/xfield/icons/layers-96.webp" alt="" width={48} height={48} /><div><h2>{t("design.stat.systems")}</h2><strong>{systems.length || "—"}</strong><span className="ds-pill is-soft">{tn("design.stat.od", odCount)}</span></div></article>
        <article className="ds-stat"><img src="/xfield/icons/brand-96.webp" alt="" width={48} height={48} /><div><h2>{t("design.stat.brand")}</h2><strong className="ds-stat-word">{brand ? t("design.stat.brand.on") : t("design.stat.brand.off")}</strong>{!brand && <span className="ds-pill is-warn">{t("design.toConfigure")}</span>}</div></article>
        <article className="ds-stat"><img src="/xfield/icons/image-96.webp" alt="" width={48} height={48} /><div><h2>{t("design.stat.ai")}</h2><strong className="ds-stat-word">{image?.configured ? t("design.stat.ai.on") : t("design.stat.ai.off")}</strong><span className={`ds-pill ${image?.configured ? "is-ok" : "is-warn"}`}>{image?.configured ? t("design.image.optional") : t("design.toConfigure")}</span></div></article>
      </section>

      <section className="ds-section" aria-labelledby="ds-studios-h">
        <h2 id="ds-studios-h" className="ds-h2">{t("design.home.studios")} <span className="ds-count">{STUDIOS.length}</span></h2>
        <ul className="ds-studios">
          {STUDIOS.map((s, i) => (
            <li key={s.id} className="ds-studio" style={{ ["--i" as string]: i }}>
              <img className="ds-studio-icon" src={`/xfield/icons/${s.icon}-192.webp`} alt="" width={72} height={72} loading="lazy" />
              <h3>{t(`design.studio.${s.id}.name` as Key)}</h3>
              <p>{t(`design.studio.${s.id}.desc` as Key)}</p>
              <p className="ds-formats">{s.exports.map((f) => f.toUpperCase()).join(" · ")}</p>
              <button type="button" className="ds-btn" onClick={() => setCreating(s.id)} aria-label={t("design.home.newIn", { studio: t(`design.studio.${s.id}.name` as Key) })}>{t("design.home.open")}</button>
            </li>
          ))}
        </ul>
      </section>

      <section className="ds-section" aria-labelledby="ds-mine-h">
        <div className="ds-section-head">
          <h2 id="ds-mine-h" className="ds-h2">{t("design.home.mine")} <span className="ds-count">{docs===null||graphicDocs===null?"—":catalog.length}</span></h2>
          <div className="ds-chips" role="group" aria-label={t("design.home.filter")}>
            {(["all", ...STUDIOS.map((s) => s.id)] as const).map((f) => (
              <button key={f} type="button" className="ds-chip" aria-pressed={filter === f} onClick={() => setFilter(f)}>{f === "all" ? t("design.home.all") : t(`design.studio.${f}.name` as Key)}</button>
            ))}
          </div>
        </div>
        {!shown.length&&(docs === null || graphicDocs===null) ? <p className="ds-muted" role="status">{t("design.loading")}</p> : !shown.length ? (
          <div className="ds-empty"><img src="/xfield/icons/design-192.webp" alt="" width={96} height={96} /><p>{t("design.home.empty")}</p><button type="button" className="ds-btn is-primary" onClick={() => setCreating(filter === "all" ? "graphic" : filter)}>{t("design.home.new")}</button></div>
        ) : (
          <ul className="ds-docs">
            {shown.map((d) => (
              <li key={d.id} className="ds-doc">
                <button type="button" className="ds-doc-open" onClick={() => go(d.id)}>
                  {d.engine==="native"&&d.thumb && <img src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(d.thumb)}`} alt="" />}{d.engine==="graphic"&&graphicDocs?.find(x=>x.id===d.id)?.thumb&&<img src={thumbUrl(d)} alt="" />}
                  <span className="ds-doc-title">{d.title}</span>
                  <span className="ds-doc-meta">{t(`design.studio.${d.studio}.name` as Key)} · {t("design.version", { n: d.version })} · {new Date(d.updatedAt).toLocaleDateString()}</span>
                </button>
                {d.engine==="native"&&<button type="button" className="ds-mini" aria-label={t("design.home.delete", { title: d.title })} onClick={async () => { if (window.confirm(t("design.home.deleteConfirm", { title: d.title }))) { try{await designApi.remove(d.id); refresh();}catch(e){setMsg(errText(t,e));} } }}>✕</button>}
              </li>
            ))}
          </ul>
        )}
      </section>

      <DesignLibrary systems={systems} onChanged={refresh} />
      <section className="ds-section" aria-labelledby="ds-previous-h">
        <h2 className="ds-h2" id="ds-previous-h">{t("design.home.previous")}</h2>
        <p>{t("design.home.previousHelp")}</p>
        <button type="button" className="ds-btn" onClick={() => useStore.getState().openModal({ kind: "designStudio" })}>{t("design.home.previousOpen")}</button>
      </section>

      {creating && <DesignNewDialog studio={creating} systems={systems} initialSystem={brand ? "brand" : "sklubot"} onClose={() => setCreating(null)} onCreated={(d) => { setCreating(null); go(d.id); }} onGraphicCreated={async (title,w,h)=>{const r=await graphicApi.api<{design:DesignInfo}>("POST","/designs",{title,doc:createDoc(w,h,"#ffffff")});if(useStore.getState().user?.id!==account)throw new Error("design.err.generic");return {id:r.design.id};}} />}
    </div>
  );
}

export default DesignStudio;
