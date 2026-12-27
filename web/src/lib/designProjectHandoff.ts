import { matchesHandoffRevision, projectHandoffCard, type ProjectHandoff } from "../../../server/src/clientshared/projecthandoff.ts";
import { parseDoc, serializeDoc, type GraphicDoc } from "./creative-graphics/document.ts";
import type { DesignInfo } from "./creative-graphics/useDesignSync";
export interface HandoffDesign extends DesignInfo {doc:GraphicDoc}
export type DesignHandoffResult={kind:"ready";design:HandoffDesign}|{kind:"changed"|"obsolete"|"unavailable"|"draft"};
export function designMatches(project:ProjectHandoff,owner:string|undefined,d:HandoffDesign):boolean{
 return !!d&&d.kind==="design"&&typeof d.title==="string"&&Array.isArray(d.doc?.layers)&&
  matchesHandoffRevision(project,owner,{id:d.id,revision:d.version})&&project.studio==="design";
}
export async function resolveDesignHandoff(project:ProjectHandoff,currentOwner:()=>string|undefined,read:(id:string,owner:string)=>Promise<{design:HandoffDesign}>):Promise<DesignHandoffResult>{
 const valid=projectHandoffCard(project);
 if(!valid||project.studio!=="design"||project.version.kind!=="revision")return {kind:"unavailable"};
 if(currentOwner()!==project.ownerId)return {kind:"obsolete"};
 try{
  const {design}=await read(project.projectId,project.ownerId);
  if(currentOwner()!==project.ownerId)return {kind:"obsolete"};
  if(!design||design.id!==project.projectId||design.kind!=="design"||!Array.isArray(design.doc?.layers))return {kind:"unavailable"};
  // Reject malformed documents before handing them to the editor.
  serializeDoc(design.doc);
  return designMatches(project,currentOwner(),design)?{kind:"ready",design}:{kind:"changed"};
 }catch{return {kind:currentOwner()!==project.ownerId?"obsolete":"unavailable"};}
}
/** A local fallback with unknown provenance is not safe to discard. Empty or server-identical drafts are safe. */
export function safeDesignFallback(raw:string|null,saved:GraphicDoc):boolean {
 if(raw===null)return true;
 try{
  const d=parseDoc(raw);
  return (d.revision===0&&d.layers.length===0&&!(d.pages?.length))||serializeDoc(d)===serializeDoc(saved);
 }catch{return false;}
}
export async function prepareDesignHandoff(project:ProjectHandoff,currentOwner:()=>string|undefined,read:(id:string,owner:string)=>Promise<{design:HandoffDesign}>,readDraft:()=>string|null,latest:(owner:string)=>Promise<{design:HandoffDesign}|null>):Promise<DesignHandoffResult>{
 try{
  const raw=readDraft(),initial=await resolveDesignHandoff(project,currentOwner,read);
  if(initial.kind!=="ready")return initial;
  if(!safeDesignFallback(raw,initial.design.doc)){
   const existing=await latest(project.ownerId);
   if(currentOwner()!==project.ownerId)return {kind:"obsolete"};
   if(!existing||!safeDesignFallback(raw,existing.design.doc))return {kind:"draft"};
   // A previous saved design was read; recheck the requested version after that asynchronous lookup.
   const again=await resolveDesignHandoff(project,currentOwner,read);
   if(again.kind!=="ready")return again;
   if(readDraft()!==raw)return {kind:"draft"};
   return again;
  }
  return readDraft()===raw?initial:{kind:"draft"};
 }catch{return {kind:currentOwner()!==project.ownerId?"obsolete":"unavailable"};}
}
