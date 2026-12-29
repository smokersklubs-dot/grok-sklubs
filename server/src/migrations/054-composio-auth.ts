import { DatabaseSync } from "node:sqlite";
/** Separate private connection evidence; never a general purpose connector or credentials store. */
export function composioAuthSchema(db:DatabaseSync){
 db.exec(`CREATE TABLE IF NOT EXISTS composio_auth_attempts (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  toolkit TEXT NOT NULL, config_hash TEXT NOT NULL, provider_user TEXT NOT NULL,
  auth_config TEXT NOT NULL, account_id TEXT, status TEXT NOT NULL CHECK(status IN ('starting','pending','completing','verified','uncertain','revoked_locally')),
  created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, verified_at INTEGER,
  UNIQUE(config_hash,account_id)
 );
 CREATE UNIQUE INDEX IF NOT EXISTS composio_auth_one_attempt ON composio_auth_attempts(user_id) WHERE status IN ('starting','pending','completing','uncertain');
 CREATE UNIQUE INDEX IF NOT EXISTS composio_auth_one_verified ON composio_auth_attempts(user_id,toolkit) WHERE status='verified';`);
}
const objects=(db:DatabaseSync)=>db.prepare("SELECT name,type,tbl_name,sql FROM sqlite_master WHERE lower(tbl_name)='composio_auth_attempts' OR lower(name) IN ('composio_auth_attempts','composio_auth_one_attempt','composio_auth_one_verified') ORDER BY name").all();
export function assertComposioAuthSchema(db:DatabaseSync,version:number){
 const actual=objects(db), fail=()=>{throw Error(`Database schema lineage mismatch at version ${version}: Composio connection evidence. No database changes were made.`);};
 if(version<54){if(actual.length)fail();return;}
 const ref=new DatabaseSync(":memory:");try{composioAuthSchema(ref);if(JSON.stringify(actual)!==JSON.stringify(objects(ref)))fail();}finally{ref.close();}
}
