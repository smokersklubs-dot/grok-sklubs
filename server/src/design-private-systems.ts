import { q } from "./db.js";
import { sections,newId,now } from "./store.js";
import { DesignDocError } from "./design-doc.js";
import type { DesignSystemView } from "./design-systems.js";
import { parseDesignImport, IMPORT_LIMITS, type ParsedDesignImport } from "./design-private-import-contract.js";
import type { SystemTokens } from "./design-ops.js";
type Row={id:string;name:string;design:string;tokens:string;provenance:string;ignored:number;fingerprint:string};
const scope=(ownerId:string,sectionId:string|null)=>{
 if(sectionId!==null&&!sections.owned(ownerId,sectionId))throw new DesignDocError("design.err.system");
 return [ownerId,sectionId] as const;
};
const view=(r:Row):DesignSystemView=>({id:r.id,name:r.name,category:"Private import",description:"",source:"private-import",attribution:r.provenance,tokens:JSON.parse(r.tokens) as SystemTokens});
export const privateSystems={
 list(ownerId:string,sectionId:string|null):DesignSystemView[]{
  return q.all<Row>("SELECT id,name,tokens,provenance,ignored,fingerprint FROM design_private_systems WHERE user_id=? AND section_id IS ? ORDER BY created_at DESC LIMIT ?",...scope(ownerId,sectionId),IMPORT_LIMITS.perOwner).map(view);
 },
 get(ownerId:string,sectionId:string|null,id:string){
  const r=q.get<Row>("SELECT * FROM design_private_systems WHERE user_id=? AND section_id IS ? AND id=?",...scope(ownerId,sectionId),id);
  return r?{...view(r),design:r.design,ignored:r.ignored}:null;
 },
 preview(raw:unknown):ParsedDesignImport{return parseDesignImport(raw);},
 add(ownerId:string,sectionId:string|null,raw:unknown){
  const p=parseDesignImport(raw),bound=scope(ownerId,sectionId);
  if((raw as Record<string,unknown>).previewFingerprint!==p.fingerprint)throw new DesignDocError("design.err.import");
  return q.tx(()=>{
   const prior=q.get<Row>("SELECT * FROM design_private_systems WHERE user_id=? AND section_id IS ? AND fingerprint=?",...bound,p.fingerprint);
   if(prior)return {...view(prior),design:prior.design,ignored:prior.ignored};
   if((q.get<{n:number}>("SELECT COUNT(*) AS n FROM design_private_systems WHERE user_id=?",ownerId)?.n??0)>=IMPORT_LIMITS.perOwner)throw new DesignDocError("design.err.importLimit");
   const id=newId("dsimp");
   q.run("INSERT INTO design_private_systems (id,user_id,section_id,name,design,tokens,provenance,ignored,fingerprint,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)",id,...bound,p.name,p.design,JSON.stringify(p.tokens),p.provenance,p.ignored,p.fingerprint,now());
   return privateSystems.get(ownerId,sectionId,id)!;
  });
 },
 remove(ownerId:string,sectionId:string|null,id:string){
  // A referenced saved design keeps its system usable; do not silently orphan it.
  const bound=scope(ownerId,sectionId);
  if(!privateSystems.get(ownerId,sectionId,id))return "missing" as const;
  if(q.get("SELECT 1 FROM design_docs WHERE user_id=? AND system_id=?",ownerId,id))return "in-use" as const;
  return q.run("DELETE FROM design_private_systems WHERE user_id=? AND section_id IS ? AND id=?",...bound,id).changes?"removed" as const:"missing" as const;
 }
};
