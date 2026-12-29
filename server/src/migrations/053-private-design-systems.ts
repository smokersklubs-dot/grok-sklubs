import { DatabaseSync } from "node:sqlite";
/** Additive private design-system library, no rewrite of existing documents or brand kits. */
export function privateDesignSystemsSchema(db:DatabaseSync){
 db.exec(`CREATE TABLE design_private_systems (
   id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
   section_id TEXT REFERENCES bot_sections(id) ON DELETE CASCADE, name TEXT NOT NULL, design TEXT NOT NULL,
   tokens TEXT NOT NULL, provenance TEXT NOT NULL, ignored INTEGER NOT NULL, fingerprint TEXT NOT NULL, created_at INTEGER NOT NULL
 )`);
 db.exec("CREATE UNIQUE INDEX design_private_systems_fingerprint ON design_private_systems(user_id, COALESCE(section_id,''), fingerprint)");
}
const objects=(db:DatabaseSync)=>db.prepare("SELECT name,type,tbl_name,sql FROM sqlite_master WHERE lower(name) IN ('design_private_systems','design_private_systems_fingerprint') OR lower(tbl_name)='design_private_systems' ORDER BY name").all();
export function assertPrivateDesignSystemsSchema(db:DatabaseSync,version:number){
 const got=objects(db), fail=()=>{throw Error("Database schema lineage mismatch at version "+version+": private design-system schema. No database changes were made.");};
 if(version<53){if(got.length)fail();return;}
 const ref=new DatabaseSync(":memory:");try{privateDesignSystemsSchema(ref);if(JSON.stringify(got)!==JSON.stringify(objects(ref)))fail();}finally{ref.close();}
}
