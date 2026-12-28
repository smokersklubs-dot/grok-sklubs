import {useState} from "react";
import {useT} from "../../i18n";
import {useDesignApi,errText,type DesignImportInput,type DesignImportPreview,type DesignSystem} from "./designApi";

export function DesignSystemImport({onImported}:{onImported:(system:DesignSystem)=>void}){
 const t=useT(),api=useDesignApi();
 const [open,setOpen]=useState(false),[design,setDesign]=useState<File|null>(null),[css,setCss]=useState<File|null>(null);
 const [source,setSource]=useState(""),[rights,setRights]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const [pending,setPending]=useState<{input:DesignImportInput;preview:DesignImportPreview}|null>(null);
 function reset(){setPending(null);setError("");}
 async function preview(){
  if(!design||!css||!rights||!source.trim()||busy)return;
  setBusy(true);setError("");
  try{
   if(design.size>48_000||css.size>24_000)throw Error("design.err.import");
   const input:DesignImportInput={design:await design.text(),tokensCss:await css.text(),provenance:source.trim(),confirmRights:true};
   setPending({input,preview:await api.previewImport(input)});
  }catch(e){setError(errText(t,e));}finally{setBusy(false);}
 }
 async function save(){
  if(!pending||busy)return;setBusy(true);setError("");
  try{const added=await api.importSystem({...pending.input,previewFingerprint:pending.preview.fingerprint});setPending(null);setOpen(false);setDesign(null);setCss(null);setSource("");setRights(false);onImported(added);}
  catch(e){setError(errText(t,e));}finally{setBusy(false);}
 }
 return <div className="ds-note">
  <button className="ds-btn is-small" type="button" disabled={busy} aria-expanded={open} onClick={()=>{setOpen(!open);reset();}}>{t("design.lib.import")}</button>
  {open&&<form onSubmit={e=>{e.preventDefault();void (pending?save():preview());}}>
   <p>{t("design.lib.importHint")}</p>
   <label>DESIGN.md <input type="file" accept=".md,text/markdown,text/plain" disabled={busy} onChange={e=>{setDesign(e.target.files?.[0]??null);reset();}}/></label><br/>
   <label>tokens.css <input type="file" accept=".css,text/css" disabled={busy} onChange={e=>{setCss(e.target.files?.[0]??null);reset();}}/></label><br/>
   <label>{t("design.lib.importSource")} <input className="ds-input" value={source} maxLength={160} disabled={busy} onChange={e=>{setSource(e.target.value);reset();}}/></label><br/>
   <label><input type="checkbox" checked={rights} disabled={busy} onChange={e=>{setRights(e.target.checked);reset();}}/> {t("design.lib.importRights")}</label>
   {pending&&<div role="status"><h3>{pending.preview.name}</h3>
    <div className="ds-system-art" style={{background:pending.preview.tokens.bg}}><span style={{background:pending.preview.tokens.surface}}/><span style={{background:pending.preview.tokens.accent}}/><span style={{background:pending.preview.tokens.fg}}/><b style={{color:pending.preview.tokens.fg,fontFamily:pending.preview.tokens.fontDisplay}}>Aa</b></div>
    <p>{t("design.lib.importPreview",{n:pending.preview.ignored})}</p>
   </div>}
   {error&&<p role="alert" className="ds-note is-error">{error}</p>}
   <button type="submit" className="ds-btn is-primary" disabled={busy||!design||!css||!rights||!source.trim()}>{busy?t("design.loading"):pending?t("design.save"):t("design.preview")}</button>
   <button type="button" className="ds-btn" disabled={busy} onClick={()=>{setOpen(false);reset();}}>{t("design.cancel")}</button>
  </form>}
 </div>;
}
