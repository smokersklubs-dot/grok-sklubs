import { DatabaseSync } from "node:sqlite";

// Original Design Studio DDL, moved out of module initialization.
export function designStudioSchema(db: DatabaseSync): void {
  db.exec(`CREATE TABLE IF NOT EXISTS design_docs (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, title TEXT NOT NULL, studio TEXT NOT NULL,
    system_id TEXT NOT NULL DEFAULT '', bot_id TEXT, data TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)`);
  db.exec("CREATE INDEX IF NOT EXISTS design_docs_by_user ON design_docs (user_id, updated_at)");
  db.exec(`CREATE TABLE IF NOT EXISTS design_versions (
    id INTEGER PRIMARY KEY AUTOINCREMENT, doc_id TEXT NOT NULL REFERENCES design_docs(id) ON DELETE CASCADE, n INTEGER NOT NULL,
    data TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', author TEXT NOT NULL DEFAULT 'owner', creation_id TEXT, created_at INTEGER NOT NULL)`);
  db.exec("CREATE INDEX IF NOT EXISTS design_versions_by_doc ON design_versions (doc_id, n)");
  db.exec(`CREATE TABLE IF NOT EXISTS design_proposals (
    id TEXT PRIMARY KEY, doc_id TEXT NOT NULL REFERENCES design_docs(id) ON DELETE CASCADE, base_version INTEGER NOT NULL,
    page_id TEXT NOT NULL, ops TEXT NOT NULL, summary TEXT NOT NULL, author TEXT NOT NULL, author_bot TEXT,
    status TEXT NOT NULL DEFAULT 'pending', created_at INTEGER NOT NULL, decided_at INTEGER)`);
}
type Row = { name:string; type:string; tbl_name:string; sql:string };
const objects = (db:DatabaseSync) => db.prepare(
  "SELECT name,type,tbl_name,sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' AND (lower(name) IN ('design_docs','design_versions','design_proposals','design_docs_by_user','design_versions_by_doc') OR lower(tbl_name) IN ('design_docs','design_versions','design_proposals')) ORDER BY name"
).all() as Row[];
const normalize = (s:string) => s.replace(/\s+/g," ").trim();
export function assertDesignSchema(db:DatabaseSync,complete:boolean):void {
  const actual=objects(db);
  if(!complete){
    if(actual.length)throw new Error("Design schema already present before native V47: reviewed detached migration required. No database changes were made.");
    return;
  }
  const scratch=new DatabaseSync(":memory:");let expected:Row[];
  try{designStudioSchema(scratch);expected=objects(scratch);}finally{scratch.close();}
  const wanted=new Map(expected.map(x=>[x.name,x]));
  for(const row of actual){
    const known=wanted.get(row.name);
    if(!known||row.type!==known.type||row.tbl_name!==known.tbl_name||normalize(row.sql)!==normalize(known.sql))
      throw new Error("Design schema mismatch: "+row.name);
  }
  const have=new Set(actual.map(x=>x.name));
  for(const row of expected)if(!have.has(row.name))throw new Error("Design schema missing: "+row.name);
}
export function unifiedDesignSchema(db:DatabaseSync):void{
  assertDesignSchema(db,false);
  designStudioSchema(db);
  assertDesignSchema(db,true);
}
