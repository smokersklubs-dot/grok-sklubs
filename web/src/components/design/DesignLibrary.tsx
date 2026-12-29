/**
 * Design Studio — the design-systems library: the account's brand kit (or « à configurer » with where to write it),
 * the house look and the Open Design systems imported by DS01. Each card shows its colours and fonts; « Lire » opens its
 * DESIGN.md (the guidance agents follow). The attribution and the Apache-2.0 licence text are one click away.
 */
import { useMemo, useState } from "react";
import { useT } from "../../i18n";
import { BrandKitSection } from "../BrandKit";
import { DesignSystemImport } from "./DesignSystemImport";
import { useDesignApi, errText, type DesignSystem } from "./designApi";

export function DesignLibrary({ systems,onChanged }: { systems: DesignSystem[];onChanged?:()=>void }) {
  const t = useT();
  const designApi=useDesignApi();
  const [brandOpen,setBrandOpen]=useState(false);
  const [q, setQ] = useState("");
  const [local,setLocal]=useState<DesignSystem[]>([]);
  const [removed,setRemoved]=useState<string[]>([]);
  const [error,setError]=useState("");
  const [shownCount,setShownCount]=useState(60);
  const [reading, setReading] = useState<DesignSystem | null>(null);
  const [licence, setLicence] = useState<{ license: string; notice: string } | null>(null);
  const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const all=useMemo(()=>[...local.filter(s=>!systems.some(x=>x.id===s.id)),...systems].filter(s=>!removed.includes(s.id)),[local,systems,removed]);
  const list = useMemo(() => all.filter((s) => fold(`${s.name} ${s.category} ${s.description}`).includes(fold(q))), [all, q]);
  const brand = systems.some((s) => s.source === "brand");

  return (
    <section className="ds-section" aria-labelledby="ds-lib-h">
      <div className="ds-section-head">
        <h2 id="ds-lib-h" className="ds-h2">{t("design.lib.title")} <span className="ds-count">{all.length}</span></h2>
        <label className="ds-search"><span className="ds-sr">{t("design.lib.search")}</span><input className="ds-input" type="search" placeholder={t("design.lib.search")} value={q} onChange={(e) => setQ(e.target.value)} /></label>
      </div>
      <DesignSystemImport onImported={system=>{setLocal(old=>[system,...old.filter(s=>s.id!==system.id)]);setRemoved(old=>old.filter(id=>id!==system.id));setReading(system);onChanged?.();}}/>
      {error&&<p role="alert" className="ds-note is-error">{error}</p>}
      <button type="button" className="ds-btn" aria-expanded={brandOpen} onClick={()=>setBrandOpen(v=>!v)}>{t("brand.title")}</button>
      {brandOpen && <BrandKitSection onChanged={onChanged}/>}
      {!brand && !brandOpen && <p className="ds-note is-warn">{t("design.lib.brandMissing")}</p>}
      <ul className="ds-systems">
        {list.slice(0, shownCount).map((s) => (
          <li key={s.id} className="ds-system">
            <div className="ds-system-art" style={{ background: s.tokens.bg }} aria-hidden="true">
              <span style={{ background: s.tokens.surface }} /><span style={{ background: s.tokens.accent }} /><span style={{ background: s.tokens.fg }} />
              <b style={{ color: s.tokens.fg, fontFamily: s.tokens.fontDisplay }}>Aa</b>
            </div>
            <h3>{s.name}</h3>
            <p className="ds-muted">{s.source === "brand" ? t("design.lib.brand") : s.source === "sklubot" ? t("design.lib.house") : s.source==="private-import"?t("design.lib.import"):s.category}</p>
            {s.attribution && <p className="ds-attrib">{t("design.lib.from")}</p>}
            {(s.source === "open-design"||s.source==="private-import") && <button type="button" className="ds-btn is-small" onClick={async () => {try{setReading(await designApi.system(s.id));setError("");}catch(e){setError(errText(t,e));}}}>{t("design.lib.read")}</button>}
            {s.source==="private-import"&&<button type="button" className="ds-btn is-small" onClick={async()=>{if(!window.confirm(t("design.home.deleteConfirm",{title:s.name})))return;try{await designApi.removeSystem(s.id);setRemoved(old=>[...old,s.id]);setLocal(old=>old.filter(x=>x.id!==s.id));if(reading?.id===s.id)setReading(null);setError("");onChanged?.();}catch(e){setError(errText(t,e));}}}>{t("common.delete")}</button>}
          </li>
        ))}
      </ul>
      {list.length>shownCount&&<button type="button" className="ds-btn" onClick={()=>setShownCount(n=>n+60)}>{t("design.lib.more")}</button>}
      <p className="ds-muted">
        {t("design.lib.credit")}{" "}
        <button type="button" className="ds-link" onClick={async () => setLicence(licence ? null : await designApi.attribution())} aria-expanded={!!licence}>{licence ? t("design.lib.hideLicence") : t("design.lib.showLicence")}</button>
      </p>
      {licence && <pre className="ds-licence" tabIndex={0}>{licence.notice}{"\n\n"}{licence.license}</pre>}
      {reading && (
        <div className="ds-reader" role="region" aria-labelledby="ds-reader-h">
          <div className="ds-section-head"><h3 id="ds-reader-h">{reading.name} — DESIGN.md</h3><button type="button" className="ds-btn is-small" onClick={() => setReading(null)}>{t("design.close")}</button></div>
          <p className="ds-attrib">{reading.attribution}</p>
          <pre tabIndex={0}>{reading.design}</pre>
        </div>
      )}
    </section>
  );
}
