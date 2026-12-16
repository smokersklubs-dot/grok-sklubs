import { useState } from "react";
type Target={id:string;label:string};
type Props={config?:Record<string,unknown>;targets:Target[];disabled:boolean;onApply:(config:Record<string,unknown>)=>void};
const ops=["exists","eq","ne","gt","gte","lt","lte"];
const record=(v:unknown):Record<string,unknown>=>v&&typeof v==="object"&&!Array.isArray(v)?v as Record<string,unknown>:{};
export function WorkflowConditionEditor({config,targets,disabled,onApply}:Props){
 const test=record(config?.test),branches=record(config?.branches);
 const [path,setPath]=useState(typeof test.path==="string"?test.path:"");
 const [op,setOp]=useState(typeof test.op==="string"&&ops.includes(test.op)?test.op:"eq");
 const [value,setValue]=useState(JSON.stringify(test.value??null));
 const [yes,setYes]=useState(typeof branches.yes==="string"?branches.yes:"");
 const [no,setNo]=useState(typeof branches.no==="string"?branches.no:"");
 const [error,setError]=useState("");
 const [notice,setNotice]=useState("");
 function apply(){
  setError("");setNotice("");
  try{
   if(path.length>500||(path!==""&&!path.startsWith("/"))||/~(?![01])/.test(path)||path.split("/").some(k=>["__proto__","prototype","constructor"].includes(k)))throw Error("Chemin JSON invalide.");
   const parsed:unknown=op==="exists"?null:JSON.parse(value);
   if(parsed!==null&&!(["string","number","boolean"].includes(typeof parsed))||typeof parsed==="number"&&!Number.isFinite(parsed))throw Error("Valeur JSON scalaire requise.");
   if(["gt","gte","lt","lte"].includes(op)&&typeof parsed!=="number")throw Error("Valeur numérique requise.");
   if((yes||no)&&(targets.length!==2||yes===no||!targets.some(t=>t.id===yes)||!targets.some(t=>t.id===no)))throw Error("Choisis deux sorties distinctes parmi les deux connexions existantes.");
   onApply({test:{path,op,...(op==="exists"?{}:{value:parsed})},...(yes&&no?{branches:{yes,no}}:{})});
   setNotice("Paramètres appliqués au brouillon. Enregistre le workflow.");
  }catch(e){setError(e instanceof Error?e.message:"Configuration invalide.");}
 }
 return <fieldset className="wf-agent-picker wf-connections" disabled={disabled}>
  <legend>Condition déterministe</legend>
  <div className="wf-connection-controls">
   <label>Chemin JSON<input className="input" value={path} placeholder="/total" maxLength={500} onChange={e=>{setPath(e.target.value);setNotice("");}}/></label>
   <label>Comparaison<select className="input" value={op} onChange={e=>{setOp(e.target.value);setNotice("");}}>{ops.map(o=><option key={o} value={o}>{o}</option>)}</select></label>
   {op!=="exists"&&<label>Valeur JSON<input className="input" value={value} maxLength={4000} onChange={e=>{setValue(e.target.value);setNotice("");}}/></label>}
   <label>VRAI<select className="input" value={yes} onChange={e=>{setYes(e.target.value);setNotice("");}}><option value="">Sans branche</option>{targets.map(t=><option key={t.id} value={t.id}>{t.label}</option>)}</select></label>
   <label>FAUX<select className="input" value={no} onChange={e=>{setNo(e.target.value);setNotice("");}}><option value="">Sans branche</option>{targets.map(t=><option key={t.id} value={t.id}>{t.label}</option>)}</select></label>
   <button type="button" className="btn" onClick={apply}>Appliquer la condition</button>
  </div>
  <p>Sans sorties configurées, la condition renvoie un booléen. Avec deux sorties, elle transmet les données à la branche choisie. Aucun appel externe.</p>
  {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
 </fieldset>;
}
