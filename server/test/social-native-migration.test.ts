import assert from "node:assert/strict";
import { test } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { MIGRATIONS,LATEST_VERSION,migrate } from "../src/migrations/index.js";
import { socialStudio } from "../src/migrations/social-studio-candidate.js";
const v45=MIGRATIONS.filter(m=>m.version<=45);
const v46=MIGRATIONS.filter(m=>m.version<=46);
const stamp=(db:DatabaseSync)=>db.prepare("PRAGMA user_version").get()?.user_version;
const ddl=(db:DatabaseSync)=>db.prepare("SELECT name,type,sql FROM sqlite_master ORDER BY name").all();
test("canonical native V45 gains V46 social schema, preserves rows and old SM01 drafts, no publication queued",()=>{
 const db=new DatabaseSync(":memory:");try{
  migrate(db,":memory:",v45);
  db.exec("CREATE TABLE fixture_preserve(id TEXT PRIMARY KEY,payload TEXT); INSERT INTO fixture_preserve VALUES('old','keep'); CREATE TABLE social_drafts(owner_id TEXT,id TEXT,json TEXT,PRIMARY KEY(owner_id,id)); INSERT INTO social_drafts VALUES('old','draft','opaque');");
  const prior=ddl(db);
  assert.deepEqual(migrate(db,":memory:").applied,["46-unified-social-schema","47-unified-design-schema","48-missions-creations","49-native-push","50-paddle-subscriptions","51-subscription-account-usage","52-telephony","53-private-design-systems","54-composio-auth"]);
  assert.equal(stamp(db),LATEST_VERSION);assert.equal(LATEST_VERSION,54);
  for(const row of prior){
   // V50 adds this exact account hold column; all other historical DDL stays identical.
   const expected={...row};
   if(row.name==="subscriptions")expected.sql=String(row.sql).replace(/\)$/,", operator_hold INTEGER NOT NULL DEFAULT 0 CHECK(operator_hold IN (0,1)))");
   assert.deepEqual({...db.prepare("SELECT name,type,sql FROM sqlite_master WHERE name=?").get(String(row.name))},expected,String(row.name));
  }
  assert.equal(db.prepare("SELECT payload FROM fixture_preserve").get()?.payload,"keep");
  assert.equal(db.prepare("SELECT json FROM social_drafts").get()?.json,"opaque");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM social_deliveries").get()?.n,0);
  assert.equal(migrate(db,":memory:").applied.length,0);
  assert.equal(db.prepare("PRAGMA integrity_check").get()?.integrity_check,"ok");
  assert.equal(db.prepare("PRAGMA foreign_key_check").all().length,0);
 }finally{db.close();}
});
test("foreign/partially created Social Studio is not adopted before V46, even if its schema matches",()=>{
 for(const create of [(db:DatabaseSync)=>db.exec("CREATE TABLE social_posts(id TEXT)"),socialStudio]){
  const db=new DatabaseSync(":memory:");try{
   migrate(db,":memory:",v45);create(db);const prior=ddl(db);
   assert.throws(()=>migrate(db,":memory:"),/Social schema already present before native V46/);
   assert.equal(stamp(db),45);assert.deepEqual(ddl(db),prior);
  }finally{db.close();}
 }
});
test("false V46 stamp and divergent social objects refuse before writes",()=>{
 for(const change of [(db:DatabaseSync)=>db.exec("PRAGMA user_version=46"),(db:DatabaseSync)=>{migrate(db,":memory:",v46);db.exec("CREATE INDEX unexpected_social ON social_posts(title)");}]){
  const db=new DatabaseSync(":memory:");try{
   migrate(db,":memory:",v45);change(db);const prior=ddl(db);
   assert.throws(()=>migrate(db,":memory:"),/Social schema (missing|mismatch)/);
   assert.equal(stamp(db),46);assert.deepEqual(ddl(db),prior);
  }finally{db.close();}
 }
});
