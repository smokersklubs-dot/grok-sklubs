import { useId, useState } from "react";
export type UpstreamFields = { label: string; fields: { path: string; type: string; sample: string }[] }[];
type Props={kind:"trigger"|"action";config?:Record<string,unknown>;disabled:boolean;onApply:(config:Record<string,unknown>)=>void;upstream?:UpstreamFields};
type Op=Record<string,unknown>;
const KINDS:[string,string][]=[["select","Prendre un champ"],["filter","Filtrer la liste"],["map","Extraire des champs"],["set","Modifier / ajouter des champs"],["split","Séparer une liste (Split Out)"],["sort","Trier"],["limit","Limiter"],["unique","Retirer les doublons"],["summarize","Résumer / regrouper"],["format","Mettre en forme (tableau, liste, texte)"],["merge","Fusionner des listes"],["condition","Condition (vrai / faux)"]];
const kinds=KINDS.map(k=>k[0]);
const initial=(kind:Props["kind"],config?:Record<string,unknown>)=>JSON.stringify(kind==="trigger"?config?.input??{}:config?.operation??{kind:"select",path:""},null,2);
const toLines=(o:unknown)=>o&&typeof o==="object"?Object.entries(o as Record<string,unknown>).map(([k,v])=>`${k}=${String(v)}`).join("\n"):"";
const fromLines=(t:string)=>Object.fromEntries(t.split("\n").map(l=>l.trim()).filter(Boolean).map(l=>{const i=l.indexOf("=");return i<1?[l,""]:[l.slice(0,i).trim(),l.slice(i+1).trim()];}));
const aggLines=(a:unknown)=>Array.isArray(a)?a.map(x=>{const o=x as Op;return `${o.name}=${o.fn}${o.path?":"+o.path:""}`;}).join("\n"):"";
const fromAgg=(t:string)=>t.split("\n").map(l=>l.trim()).filter(Boolean).map(l=>{const [n,rest=""]=l.split("=");const [fn,path]=rest.split(":");return {name:(n??"").trim(),fn:(fn??"").trim(),...(path?{path:path.trim()}:{})};});
export function WorkflowDataEditor({kind,config,disabled,onApply,upstream=[]}:Props){
 const [raw,setRaw]=useState(initial(kind,config));
 const [error,setError]=useState("");
 const [notice,setNotice]=useState("");
 let op:Op|null=null;try{const p=JSON.parse(raw) as unknown;if(p&&typeof p==="object"&&!Array.isArray(p))op=p as Op;}catch{/* edited as text */}
 const set=(patch:Op)=>{if(!op)return;const next={...op,...patch};for(const k of Object.keys(next))if(next[k]===undefined||next[k]==="")delete next[k];setRaw(JSON.stringify(next,null,2));setNotice("");};
 const fields=upstream.flatMap(u=>u.fields.map(f=>({...f,from:u.label})));
 const id="wf-fields-"+useId().replace(/:/g,"");
 function apply(){
  setError("");setNotice("");
  try{
   if(raw.length>32000)throw Error("JSON trop volumineux.");
   const parsed:unknown=JSON.parse(raw);
   if(kind==="action"&&(!parsed||typeof parsed!=="object"||Array.isArray(parsed)||!kinds.includes(String((parsed as Record<string,unknown>).kind))))throw Error("Opération inconnue pour ce bloc.");
   onApply(kind==="trigger"?{input:parsed}:{operation:parsed});
   setNotice("Paramètres appliqués au brouillon. Enregistre le workflow.");
  }catch(e){setError(e instanceof Error?e.message:"JSON invalide.");}
 }
 const path=(label:string,key:string,hint="/champ")=><label className="wf-connection-controls">{label}<input className="input" list={id} placeholder={hint} value={String(op?.[key]??"")} onChange={e=>set({[key]:e.target.value})}/></label>;
 const lines=(label:string,key:string,hint:string,rows=3)=><label className="wf-connection-controls">{label}<textarea className="input" rows={rows} placeholder={hint} value={toLines(op?.[key])} onChange={e=>set({[key]:fromLines(e.target.value)})}/></label>;
 const k=String(op?.kind??"");
 const test=(op?.test&&typeof op.test==="object"?op.test:{}) as Op;
 return <fieldset className="wf-agent-picker wf-connections" disabled={disabled}>
  <legend>{kind==="trigger"?"Données initiales · JSON":"Traitement des données"}</legend>
  {kind==="action"&&op&&<>
   <label className="wf-connection-controls">Opération<select className="input" value={k} onChange={e=>setRaw(JSON.stringify(e.target.value==="select"?{kind:"select",path:""}:{kind:e.target.value},null,2))}>{KINDS.map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>
   <datalist id={id}>{fields.map(f=><option key={f.from+f.path} value={f.path}>{f.from} · {f.type} · {f.sample}</option>)}</datalist>
   {(k==="select"||k==="split"||k==="sort"||k==="unique")&&path(k==="split"?"Liste à séparer":k==="unique"?"Champ de comparaison (vide = tout)":"Champ",k==="unique"?"path":"path",k==="select"?"/chemin (vide = tout)":"/liste")}
   {k==="sort"&&<label className="wf-connection-controls">Ordre<select className="input" value={String(op.order??"asc")} onChange={e=>set({order:e.target.value})}><option value="asc">Croissant</option><option value="desc">Décroissant</option></select></label>}
   {k==="limit"&&<><label className="wf-connection-controls">Nombre d’éléments<input className="input" type="number" min={1} max={1000} value={Number(op.count??1)} onChange={e=>set({count:Number(e.target.value)})}/></label><label className="wf-connection-controls">Garder<select className="input" value={String(op.from??"start")} onChange={e=>set({from:e.target.value})}><option value="start">les premiers</option><option value="end">les derniers</option></select></label></>}
   {k==="split"&&lines("Champs du parent à garder (nom=/chemin, un par ligne)","keep","commande=/id")}
   {k==="map"&&lines("Champs à extraire (nom=/chemin, un par ligne)","fields","client=/client\ntotal=/total",4)}
   {k==="set"&&<>{lines("Champs à ajouter ou renommer (nom=/chemin)","fields","nom=/client")}{lines("Valeurs fixes (nom=texte)","constants","source=boutique",2)}<label><input type="checkbox" checked={op.keep!==false} onChange={e=>set({keep:e.target.checked?undefined:false})}/> Garder aussi les autres champs</label></>}
   {k==="summarize"&&<>{path("Regrouper par (vide = tout)","groupBy","/pays")}<label className="wf-connection-controls">Calculs (nom=fonction:/chemin — count, sum, avg, min, max)<textarea className="input" rows={3} placeholder={"commandes=count\ntotal=sum:/total"} value={aggLines(op.aggregates)} onChange={e=>set({aggregates:fromAgg(e.target.value)})}/></label></>}
   {k==="format"&&<><label className="wf-connection-controls">Présentation<select className="input" value={String(op.mode??"table")} onChange={e=>set({mode:e.target.value})}><option value="table">Tableau</option><option value="list">Liste</option><option value="text">Texte (modèle)</option></select></label>
     {(op.mode??"table")==="table"&&lines("Colonnes (Titre=/chemin ; vide = toutes)","columns","Client=/client\nTotal=/total",3)}
     {op.mode==="text"&&<label className="wf-connection-controls">Modèle ({"{{/champ}}"})<textarea className="input" rows={2} value={String(op.template??"")} onChange={e=>set({template:e.target.value})}/></label>}</>}
   {k==="filter"&&<><label className="wf-connection-controls">Garder si le champ<input className="input" list={id} placeholder="/champ" value={String(test.path??"")} onChange={e=>set({test:{...test,path:e.target.value}})}/></label>
     <label className="wf-connection-controls">est<select className="input" value={String(test.op??"eq")} onChange={e=>set({test:{...test,op:e.target.value}})}><option value="eq">égal à</option><option value="ne">différent de</option><option value="gt">supérieur à</option><option value="gte">supérieur ou égal à</option><option value="lt">inférieur à</option><option value="lte">inférieur ou égal à</option><option value="exists">présent</option></select></label>
     {test.op!=="exists"&&<label className="wf-connection-controls">Valeur (texte, nombre, true/false)<input className="input" value={String(test.value??"")} onChange={e=>{const t=e.target.value;set({test:{...test,value:t==="true"?true:t==="false"?false:t!==""&&!Number.isNaN(Number(t))?Number(t):t}});}}/></label>}</>}
   {(k==="merge"||k==="condition")&&<p>Ce bloc se règle dans le JSON ci-dessous.</p>}
   {fields.length>0?<details><summary>Champs disponibles ({fields.length}, dernière exécution)</summary><div className="wf-table-wrap" tabIndex={0}><table className="wf-table"><thead><tr><th scope="col">Chemin</th><th scope="col">Type</th><th scope="col">Exemple</th></tr></thead><tbody>{fields.map(f=><tr key={f.from+f.path}><td><code>{f.path || "(tout)"}</code></td><td>{f.type}</td><td>{f.sample}</td></tr>)}</tbody></table></div><p>Dans un appel à un service, {"{{@Nom de l’étape/chemin}}"} lit n’importe quelle étape déjà exécutée.</p></details>:<p className="wf-http-note">Lance le workflow une fois : les champs de l’étape précédente apparaîtront ici et dans les listes de saisie.</p>}
  </>}
  <details open={kind==="trigger"||!op}><summary>{kind==="trigger"?"Valeur d’entrée":"Avancé · JSON de l’opération"}</summary>
   <label className="wf-connection-controls">{kind==="trigger"?"Valeur d’entrée":"Opération déterministe"}
    <textarea className="input" rows={4} maxLength={32000} value={raw} onChange={e=>{setRaw(e.target.value);setNotice("");}}/>
   </label>
  </details>
  {kind==="action"&&<p>Aucun connecteur, aucun appel réseau, aucune exécution de code : des règles fixes, bornées à 1000 éléments.</p>}
  <button type="button" className="btn btn-small" onClick={apply}>Appliquer les paramètres</button>
  {notice&&<p role="status">{notice}</p>}{error&&<p role="alert">{error}</p>}
 </fieldset>;
}
