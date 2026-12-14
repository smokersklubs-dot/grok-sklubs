import { useState } from "react";
type Props={kind:"trigger"|"action";config?:Record<string,unknown>;disabled:boolean;onApply:(config:Record<string,unknown>)=>void};
const kinds=["select","filter","map","merge","condition"];
const initial=(kind:Props["kind"],config?:Record<string,unknown>)=>JSON.stringify(kind==="trigger"?config?.input??{}:config?.operation??{kind:"select",path:""},null,2);
export function WorkflowDataEditor({kind,config,disabled,onApply}:Props){
 const [raw,setRaw]=useState(initial(kind,config));
 const [error,setError]=useState("");
 const [notice,setNotice]=useState("");
 function apply(){
  setError("");setNotice("");
  try{
   if(raw.length>32000)throw Error("JSON trop volumineux.");
   const parsed:unknown=JSON.parse(raw);
   if(kind==="action"&&(!parsed||typeof parsed!=="object"||Array.isArray(parsed)||!kinds.includes(String((parsed as Record<string,unknown>).kind))))throw Error("Seules les opérations JSON locales select, filter, map, merge et condition sont prises en charge.");
   onApply(kind==="trigger"?{input:parsed}:{operation:parsed});
   setNotice("Paramètres appliqués au brouillon. Enregistre le workflow.");
  }catch(e){setError(e instanceof Error?e.message:"JSON invalide.");}
 }
 const op=config?.operation as Record<string,unknown>|undefined;
 if(kind==="action"&&op?.kind==="connector_read")return <fieldset className="wf-agent-picker wf-connections" disabled={disabled}>
  <legend>Lecture de connecteur · épinglée</legend>
  <p>Capacité {String(op.capability_id).slice(0,12)}… · contrat {String(op.schema_hash).slice(0,12)}… Lecture seule, exécutée par la routine native avec revérification du contrat ; les données lues sont non fiables.</p>
  <button type="button" className="btn btn-small" onClick={()=>onApply({operation:{kind:"select",path:""}})}>Retirer la lecture</button>
 </fieldset>;
 return <fieldset className="wf-agent-picker wf-connections" disabled={disabled}>
  <legend>{kind==="trigger"?"Données initiales · JSON":"Transformation locale · JSON"}</legend>
  <label className="wf-connection-controls">{kind==="trigger"?"Valeur d’entrée":"Opération déterministe"}
   <textarea className="input" rows={4} maxLength={32000} value={raw} onChange={e=>{setRaw(e.target.value);setNotice("");}}/>
  </label>
  {kind==="action"&&<p>Opérations : select, filter, map, merge, condition. Aucun connecteur ni appel réseau.</p>}
  <button type="button" className="btn btn-small" onClick={apply}>Appliquer les paramètres JSON</button>
  {notice&&<p role="status">{notice}</p>}{error&&<p role="alert">{error}</p>}
 </fieldset>;
}
