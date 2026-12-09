import {countExportSecretMatches} from "../../../server/src/rich-export-secrets";
import {useEffect,useRef,useState,type ReactNode} from "react";
import {useStore} from "../store";
import type {RichResponse} from "./contract";
import {createExchange,importExchange,serializeExchange,reportSections,sectionCsv,staticReportHtml,EXCHANGE_MAX_BYTES,type Exchange} from "./exchange";
export function ExchangePanel({response,renderImported}:{response:RichResponse;renderImported:(r:RichResponse)=>ReactNode}){
 const [title,setTitle]=useState("SKLUBOT response"),[imported,setImported]=useState<Exchange|null>(null),[view,setView]=useState(false),[error,setError]=useState(""),[section,setSection]=useState(""),[tables,setTables]=useState<ReturnType<typeof reportSections>>([]);
 const file=useRef<HTMLInputElement>(null),generation=useRef(0);
 const [officeBusy,setOfficeBusy]=useState(false);const officeLock=useRef(false);
 const accountId=useStore(s=>s.user?.id);const flight=useRef<AbortController|null>(null);
 useEffect(()=>()=>{flight.current?.abort();generation.current++;},[accountId]);
 function download(name:string,data:string,type:string){const url=URL.createObjectURL(new Blob([data],{type}));const a=document.createElement("a");a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000);}
 function run(kind:"json"|"html"|"tables"|"csv"){try{const e=createExchange(title,response);if(kind!=="tables"&&countExportSecretMatches(e))throw new Error("Identifiants ou secrets possibles détectés. Retirer les données sensibles avant export.");if(kind==="json")download("sklubot-response.json",serializeExchange(e),"application/json");else if(kind==="html")download("sklubot-report.html",staticReportHtml(e),"text/html;charset=utf-8");else if(kind==="tables"){setTables(reportSections(e).filter(s=>s.columns&&s.rows));setSection("");}else{const t=reportSections(e).filter(s=>s.columns&&s.rows)[Number(section)];if(!section||!t)throw new Error("Choose a table");download("sklubot-table-"+(Number(section)+1)+".csv",sectionCsv(t),"text/csv;charset=utf-8");}setError("");}catch(e){setError(e instanceof Error?e.message:"Export failed");}}
 async function office(format:"docx"|"xlsx"){
 if(officeLock.current||!accountId||useStore.getState().user?.id!==accountId)return;officeLock.current=true;setOfficeBusy(true);setError("");
 const ctl=new AbortController();flight.current=ctl;const current=()=>!ctl.signal.aborted&&useStore.getState().user?.id===accountId;
 try{
 const e=createExchange(title,response),sections=reportSections(e);
 if(countExportSecretMatches(e))throw new Error("Identifiants ou secrets possibles détectés. Retirer les données sensibles avant export.");
 const body=JSON.stringify({title:e.title,sections});if(new TextEncoder().encode(body).byteLength>1000000)throw new Error("Rapport trop volumineux pour cet export.");
 const res=await fetch("/api/rich-response/export/"+format,{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json","X-Sklubot-Account":accountId},body,signal:ctl.signal});
 if(!current())return;
 if(!res.ok)throw new Error("Export Office refusé ("+res.status+"). Vérifier les limites et la connexion.");
 const expected=format==="docx"?"application/vnd.openxmlformats-officedocument.wordprocessingml.document":"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
 if(!res.headers.get("content-type")?.startsWith(expected))throw new Error("Format Office inattendu.");
 const blob=await res.blob();if(!current())return;if(blob.size>12000000)throw new Error("Limite de téléchargement.");
 const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download="sklubot-report."+format;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000);
 }catch(e){if(current())setError(e instanceof Error?e.message:"Export Office indisponible");}finally{if(flight.current===ctl){flight.current=null;officeLock.current=false;if(current())setOfficeBusy(false);}}
 }
 async function read(f:File|undefined){const ticket=++generation.current;setImported(null);setView(false);if(!f)return;try{if(f.size>EXCHANGE_MAX_BYTES)throw new Error("Import size limit");const next=importExchange(await f.text());if(ticket!==generation.current)return;setImported(next);setError("");}catch(e){if(ticket===generation.current)setError(e instanceof Error?e.message:"Import failed");}}
 return <details><summary>Exporter / importer la réponse</summary>
 <p>Les exports utilisent la définition initiale validée, pas les modifications locales des widgets. Le JSON peut contenir des données privées et les réponses correctes des quiz. Vérifier avant tout partage. Aucun envoi automatique. Les exports de ce panneau sont bloqués si le détecteur reconnaît un secret potentiel ; ce contrôle ne garantit pas l’absence de données privées.</p>
 <label>Titre <input maxLength={200} value={title} onChange={e=>setTitle(e.target.value)}/></label>
 <div style={{display:"flex",flexWrap:"wrap",gap:6}}><button type="button" onClick={()=>run("json")}>JSON réimportable</button><button type="button" onClick={()=>run("html")}>Rapport HTML imprimable</button><button type="button" onClick={()=>run("tables")}>Choisir un tableau CSV</button></div>
 <div style={{display:"flex",flexWrap:"wrap",gap:6}}><button type="button" disabled={officeBusy||!accountId} onClick={()=>void office("docx")}>Word DOCX</button><button type="button" disabled={officeBusy||!accountId} onClick={()=>void office("xlsx")}>Excel XLSX</button></div><p>Les boutons Office transmettent les sections du rapport au serveur SKLUBOT pour fabriquer le fichier, sans stockage ni publication prévus par cet export. Vérifier les données avant de cliquer.</p><p>Pour obtenir un PDF, ouvrir le rapport HTML téléchargé et utiliser l'impression PDF du navigateur. Les graphiques sont exportés sous forme de données lorsque disponibles.</p>
 {tables.length>0&&<><label>Tableau <select value={section} onChange={e=>setSection(e.target.value)}><option value="">Choisir</option>{tables.map((t,i)=><option key={i} value={i}>{t.title} ({t.rows?.length??0} lignes)</option>)}</select></label><button type="button" disabled={!section} onClick={()=>run("csv")}>Télécharger CSV</button></>}
 <fieldset><legend>Importer une création JSON</legend><input ref={file} type="file" accept=".json,application/json" onChange={e=>void read(e.target.files?.[0])}/><button type="button" onClick={()=>{generation.current++;setImported(null);setView(false);setError("");if(file.current)file.current.value="";}}>Effacer l'import</button>
 {imported&&<div><p>{imported.title} · {imported.response.blocks.length} blocs validés. Aperçu local indépendant ; la réponse originale reste inchangée.</p><button type="button" onClick={()=>setView(v=>!v)}>{view?"Fermer":"Afficher l'aperçu importé"}</button>{view&&renderImported(imported.response)}</div>}</fieldset><p role="status">{error}</p></details>;
}
