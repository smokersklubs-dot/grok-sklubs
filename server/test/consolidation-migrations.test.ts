import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { MIGRATIONS, LATEST_VERSION, migrate, NewerDatabaseError } from "../src/migrations/index.js";
import { nativeTerminalRegistry } from "../src/migrations/039-native-terminal-registry.js";
import { missionBoards } from "../src/migrations/039-mission-boards.js";
const has=(db:DatabaseSync,name:string)=>!!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name);
const version=(db:DatabaseSync)=>Number((db.prepare("PRAGMA user_version").get() as {user_version:number}).user_version);
const open=()=>new DatabaseSync(":memory:");
const upto=(n:number)=>MIGRATIONS.filter(m=>m.version<=n);
const schema=(db:DatabaseSync)=>db.prepare("SELECT name,type,sql FROM sqlite_master ORDER BY name").all();
const assertPreservedSchema=(db:DatabaseSync,before:ReturnType<typeof schema>)=>{
 for(const entry of before){
  // V50 adds this exact account hold column; all other historical DDL stays identical.
  const expected={...entry};
  if(entry.name==="subscriptions")expected.sql=String(entry.sql).replace(/\)$/,", operator_hold INTEGER NOT NULL DEFAULT 0 CHECK(operator_hold IN (0,1)))");
  assert.deepEqual({...db.prepare("SELECT name,type,sql FROM sqlite_master WHERE name=?").get(String(entry.name))},expected,String(entry.name));
 }
};
const missions=["ma03_boards","ma03_members","ma03_entries","ma03_plan","ma03_tasks","ma03_reporting","ma03_report_batches","ma03_report_receipts"];
const creative=["creative_director_projects","creative_jobs","creative_deliveries","creative_game_projects","creative_game_asset_bytes","creative_game_checkpoints","cm07_deliveries"];
// Preserve the previously qualified native V39–44 numbering, and converge the existing MA03 DDL at V45.
test("canonical native migrations and terminal/ask tables remain intact",()=>{
 assert.equal(LATEST_VERSION,54);
 assert.equal(MIGRATIONS.find(m=>m.version===39)?.name,"native-terminal-registry");
 assert.equal(MIGRATIONS.find(m=>m.version===40)?.name,"agent-ask-receipts");
 assert.equal(MIGRATIONS.find(m=>m.version===44)?.name,"unified-current-creative-schema");
 assert.equal(MIGRATIONS.find(m=>m.version===50)?.name,"paddle-subscriptions");
 assert.deepEqual(MIGRATIONS.map(m=>m.version),Array.from({length:LATEST_VERSION},(_,i)=>i+1));
 for(const n of [36,37,38]){
  const db=open();try{
   migrate(db,":memory:",upto(n));assert.equal(migrate(db,":memory:").to,LATEST_VERSION);
   for(const table of ["member_prefs","audience_holds","native_terminal_operations","native_terminal_sessions","agent_ask_receipts","paddle_subscription_checkouts","paddle_subscriptions",...missions,...creative])assert.ok(has(db,table),table);
   assert.equal(migrate(db,":memory:").applied.length,0);
   assert.equal(db.prepare("PRAGMA integrity_check").get()?.integrity_check,"ok");
  }finally{db.close();}
 }
});
test("known terminal v37 and interruption at v38 recover without deleting terminal tables",()=>{
 for(const interrupted of [false,true]){
  const db=open();try{
   const steps=[...upto(36),{version:37,name:"legacy-native-terminal-registry",up:nativeTerminalRegistry}];
   migrate(db,":memory:",interrupted?[...steps,MIGRATIONS.find(m=>m.version===38)!]:steps);
   assert.equal(has(db,"member_prefs"),false);
   const before=db.prepare("PRAGMA table_info(native_terminal_sessions)").all().map(row=>row.name);
   migrate(db,":memory:");assert.equal(version(db),LATEST_VERSION);
   const columns=db.prepare("PRAGMA table_info(native_terminal_sessions)").all().map(row=>row.name);
   assert.ok(before.every(name=>columns.includes(name)));assert.ok(columns.includes("launch_binding"));
   assert.ok(has(db,"agent_ask_receipts"));assert.ok(has(db,"member_prefs"));assert.ok(has(db,"audience_holds"));
  }finally{db.close();}
 }
});
test("unknown v33 lineage refuses without writing or stamping",()=>{
 const db=open();try{
  migrate(db,":memory:",upto(32));db.exec("PRAGMA user_version=33");const before=schema(db);
  assert.throws(()=>migrate(db,":memory:"),/Database schema lineage mismatch at version 33/);
  assert.equal(version(db),33);assert.deepEqual(schema(db),before);
 }finally{db.close();}
});
test("native V44 gains all mission tables and the V50 hold column without other prior DDL or data changes",()=>{
 const db=open();try{
  migrate(db,":memory:",upto(44));
  db.exec("CREATE TABLE fixture_preserve(id TEXT PRIMARY KEY,payload TEXT); INSERT INTO fixture_preserve VALUES('old','keep')");
  const before=schema(db);assert.deepEqual(migrate(db,":memory:").applied,["45-unified-mission-schema","46-unified-social-schema","47-unified-design-schema","48-missions-creations","49-native-push","50-paddle-subscriptions","51-subscription-account-usage","52-telephony","53-private-design-systems","54-composio-auth"]);
  assert.equal(version(db),LATEST_VERSION);
  assertPreservedSchema(db,before);
  for(const table of [...missions,...creative])assert.ok(has(db,table),table);
  assert.equal(db.prepare("SELECT payload FROM fixture_preserve").get()?.payload,"keep");
  assert.equal(db.prepare("PRAGMA foreign_key_check").all().length,0);
  assert.equal(migrate(db,":memory:").applied.length,0);
 }finally{db.close();}
});
test("false V45 without mission tables refuses before writes",()=>{
 const db=open();try{
  migrate(db,":memory:",upto(44));db.exec("PRAGMA user_version=45");const before=schema(db);
  assert.throws(()=>migrate(db,":memory:"),/Mission schema missing/);
  assert.equal(version(db),45);assert.deepEqual(schema(db),before);
 }finally{db.close();}
});
test("incompatible mission table at V44 refuses before writes",()=>{
 const db=open();try{
  migrate(db,":memory:",upto(44));db.exec("CREATE TABLE ma03_boards(id TEXT); INSERT INTO ma03_boards VALUES('keep')");
  const before=schema(db);assert.throws(()=>migrate(db,":memory:"),/Mission schema mismatch: ma03_boards/);
  assert.equal(version(db),44);assert.deepEqual(schema(db),before);
  assert.equal(db.prepare("SELECT id FROM ma03_boards").get()?.id,"keep");
 }finally{db.close();}
});
test("exact existing partial mission DDL converges without replacement",()=>{
 const db=open();try{
  migrate(db,":memory:",upto(44));missionBoards(db);const before=schema(db);
  assert.deepEqual(migrate(db,":memory:").applied,["45-unified-mission-schema","46-unified-social-schema","47-unified-design-schema","48-missions-creations","49-native-push","50-paddle-subscriptions","51-subscription-account-usage","52-telephony","53-private-design-systems","54-composio-auth"]);
  assertPreservedSchema(db,before);
  assert.equal(migrate(db,":memory:").applied.length,0);
 }finally{db.close();}
});
test("unexpected index on a mission table refuses convergence",()=>{
 const db=open();try{
  migrate(db,":memory:",upto(44));missionBoards(db);db.exec("CREATE INDEX unexpected ON ma03_boards(title)");
  const before=schema(db);assert.throws(()=>migrate(db,":memory:"),/Mission schema mismatch: unexpected/);
  assert.deepEqual(schema(db),before);assert.equal(version(db),44);
 }finally{db.close();}
});
// Native V52 is now telephony (052-telephony.ts): a foreign V52 is refused by the lineage preflight instead of as « newer »,
// still before any write; a stamp above the latest native version is still a NewerDatabaseError.
test("foreign V52 is refused rather than silently restamped as native V45",()=>{
 const db=open();try{
  migrate(db,":memory:",upto(44));db.exec("PRAGMA user_version=52");const before=schema(db);
  assert.throws(()=>migrate(db,":memory:"),/Database schema lineage mismatch at version 52/);
  assert.equal(version(db),52);assert.deepEqual(schema(db),before);
  db.exec(`PRAGMA user_version=${LATEST_VERSION+1}`);
  assert.throws(()=>migrate(db,":memory:"),NewerDatabaseError);
  assert.equal(version(db),LATEST_VERSION+1);assert.deepEqual(schema(db),before);
 }finally{db.close();}
});
