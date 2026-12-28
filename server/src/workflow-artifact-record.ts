/** Native workflow record access. Reuses ART-10 records, revision CAS, quotas and live event bus.
 * No new storage or shared/guest grants; fixed owned private artifact and collection, key/value from input only. */
import { db, q } from "./db.js";
import { DATA_BYTES, NAME, RECORD_ID, getRecord, putRecord } from "./artifacts/data-store.js";
import { checkArtifactDataContent, serializeArtifactData } from "./artifacts/data-validation.js";
import { notifyArtifactData } from "./artifacts/live-sync.js";
import { boundedJson, evaluateWorkflowData, type Json } from "./workflow-data.js";
import type { WorkflowDraft } from "./workflow-draft.js";
export type ArtifactRecordOperation = { kind:"artifact_record";mode:"get"|"upsert"; pageToken:string;collection:string;keyPath:string;valuePath?:string;expectedRevisionPath?:string };
const bad = (m:string):never => { throw Error(`Données locales : ${m}`); };
function pointer(v:unknown):string {
 if(typeof v!=="string"||v.length>500||(v!==""&&!v.startsWith("/"))||/~(?![01])/.test(v)||v.split("/").length>25||v.split("/").some(s=>["constructor","__proto__","prototype"].includes(s)))return bad("chemin JSON invalide.");
 return v;
}
export function parseArtifactRecordOperation(raw:unknown):ArtifactRecordOperation {
 if(!raw||typeof raw!=="object"||Array.isArray(raw))return bad("opération invalide.");
 const op=raw as Record<string,unknown>;
 const keys=op.mode==="upsert"?["kind","mode","pageToken","collection","keyPath","valuePath","expectedRevisionPath"]:["kind","mode","pageToken","collection","keyPath"];
 if(op.kind!=="artifact_record"||(op.mode!=="get"&&op.mode!=="upsert")||Object.keys(op).some(k=>!keys.includes(k)))return bad("opération inconnue.");
 if(typeof op.pageToken!=="string"||!/^[A-Za-z0-9_-]{1,128}$/.test(op.pageToken)||typeof op.collection!=="string"||!NAME.test(op.collection))return bad("choisis un artefact privé et une collection fixe.");
 return {kind:"artifact_record",mode:op.mode,pageToken:op.pageToken,collection:op.collection,keyPath:pointer(op.keyPath),...(op.mode==="upsert"?{valuePath:pointer(op.valuePath),...(op.expectedRevisionPath!==undefined?{expectedRevisionPath:pointer(op.expectedRevisionPath)}:{})}:{})};
}
export function preflightArtifactRecord(ownerId:string,op:ArtifactRecordOperation) {
 // A token is not an authorization; ownership and private visibility must still hold at every dispatch.
 const row=q.get("SELECT 1 FROM pages WHERE token=? AND user_id=? AND visibility='private' AND path LIKE 'artifacts/%'",op.pageToken,ownerId);
 if(!row)return bad("artefact privé introuvable.");
}
/** An unattended write must be immediately preceded by the native human gate, on its actual successful path. */
export function localRecordGate(draft:WorkflowDraft,nodeId:string,successful:Record<string,Json>):boolean {
 const incoming=draft.edges.filter(e=>e.target===nodeId);
 if(incoming.length!==1)return false;
 const id=incoming[0]!.source;
 return draft.nodes.some(n=>n.id===id&&n.kind==="approval")&&Object.prototype.hasOwnProperty.call(successful,id);
}
const select=(input:Json,path:string)=>{
 try {return evaluateWorkflowData(input,{kind:"select",path});}catch {return bad("un champ obligatoire est absent ou invalide.");}
};
function canonical(v:Json):Json {
 if(Array.isArray(v))return v.map(canonical);
 if(v&&typeof v==="object")return Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k]!) ]));
 return v;
}
const same=(a:Json,b:Json)=>JSON.stringify(canonical(a))===JSON.stringify(canonical(b));
export function runArtifactRecord(ownerId:string,op:ArtifactRecordOperation,input:Json):Json {
 const id=select(input,op.keyPath);
 if(typeof id!=="string"||!RECORD_ID.test(id))return bad("la clé doit contenir 1 à 64 lettres, chiffres, tirets ou soulignés.");
 checkArtifactDataContent(id);
 const key={page:op.pageToken,principal:ownerId,scope:"personal" as const,collection:op.collection};
 if(op.mode==="get")return q.tx(()=>{
  preflightArtifactRecord(ownerId,op);
  const found=getRecord(db,key,id);
  return boundedJson({found:!!found,record:found});
 });
 const value=select(input,op.valuePath!);
 const payload=serializeArtifactData(value);
 if(Buffer.byteLength(payload)>DATA_BYTES)return bad("une entrée ne peut dépasser 64 Kio.");
 const expected=op.expectedRevisionPath===undefined?undefined:select(input,op.expectedRevisionPath);
 if(expected!==undefined&&(typeof expected!=="number"||!Number.isSafeInteger(expected)||expected<0))return bad("révision attendue invalide.");
 const outcome=q.tx(()=>{
  preflightArtifactRecord(ownerId,op);
  const existing=getRecord(db,key,id);
  // Identical JSON (regardless of object key order) is a no-op, even after an uncertain client retry.
  if(existing&&same(boundedJson(existing.value),value))return {found:true,changed:false,id,revision:existing.revision};
  // A new record is safe by default; changing an existing value requires a revision read explicitly.
  const revision=existing?.revision??0;
  if(expected!==undefined&&expected!==revision||existing&&expected===undefined)return bad("la clé existe ou sa révision a changé : relis-la avant de remplacer son contenu.");
  const written=putRecord(db,key,id,revision,payload);
  if(written.status==="quota")return bad("quota de l’artefact ou du compte atteint.");
  if(written.status!=="ok")return bad("révision modifiée : relis l’entrée.");
  return {found:true,changed:true,id,revision:written.revision};
 });
 if(outcome.changed)notifyArtifactData({token:op.pageToken,principal:ownerId,scope:"personal",collections:[op.collection],revision:outcome.revision});
 return outcome;
}
