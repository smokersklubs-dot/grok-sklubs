import { DatabaseSync } from "node:sqlite";
import { socialStudio } from "./social-studio-candidate.js";

type SchemaRow = { name:string; type:string; tbl_name:string; sql:string };
const objects=(db:DatabaseSync)=>db.prepare(
 "SELECT name,type,tbl_name,sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' AND (substr(lower(name),1,7)='social_' OR substr(lower(tbl_name),1,7)='social_') AND lower(tbl_name) NOT IN ('social_drafts','social_draft_revisions') ORDER BY name"
).all() as SchemaRow[];
const normalize=(sql:string)=>sql.replace(/\s+/g," ").trim();
/** FIN03: never adopt another branch's advanced social queue or approval data implicitly. Old SM01 draft-only tables are not touched. */
export function assertSocialSchema(db:DatabaseSync,complete:boolean):void {
 const actual=objects(db);
 if(!complete){
  if(actual.length)throw new Error("Social schema already present before native V46: reviewed detached migration required. No database changes were made.");
  return;
 }
 const scratch=new DatabaseSync(":memory:");let expected:SchemaRow[];
 try{socialStudio(scratch);expected=objects(scratch);}finally{scratch.close();}
 const wanted=new Map(expected.map(x=>[x.name,x]));
 for(const row of actual){
  const known=wanted.get(row.name);
  if(!known||row.type!==known.type||row.tbl_name!==known.tbl_name||normalize(row.sql)!==normalize(known.sql))throw new Error("Social schema mismatch: "+row.name);
 }
 const have=new Set(actual.map(x=>x.name));
 for(const row of expected)if(!have.has(row.name))throw new Error("Social schema missing: "+row.name);
}
export function unifiedSocialSchema(db:DatabaseSync):void{
 assertSocialSchema(db,false);
 socialStudio(db);
 assertSocialSchema(db,true);
}
