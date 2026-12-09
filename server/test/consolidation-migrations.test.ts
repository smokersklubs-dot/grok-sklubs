import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { MIGRATIONS, LATEST_VERSION, migrate } from "../src/migrations/index.js";
import { nativeTerminalRegistry } from "../src/migrations/039-native-terminal-registry.js";
const has=(db:DatabaseSync,name:string)=>!!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name);
const version=(db:DatabaseSync)=>Number((db.prepare("PRAGMA user_version").get() as {user_version:number}).user_version);
const open=()=>new DatabaseSync(":memory:");
const upto=(n:number)=>MIGRATIONS.filter(m=>m.version<=n);
test("reconciliation preserves canonical main migrations, terminal registry and durable ask receipts",()=>{
 assert.ok(LATEST_VERSION>=40);
 assert.equal(MIGRATIONS.find(m=>m.version===39)?.name,"native-terminal-registry");
 assert.equal(MIGRATIONS.find(m=>m.version===40)?.name,"agent-ask-receipts");
 assert.deepEqual(MIGRATIONS.map(m=>m.version),Array.from({length:LATEST_VERSION},(_,i)=>i+1));
 for(const n of [36,37,38]){
  const db=open();try{
   migrate(db,":memory:",upto(n));
   const r=migrate(db,":memory:");
   assert.equal(r.to,LATEST_VERSION);
   for(const table of ["member_prefs","audience_holds","native_terminal_operations","native_terminal_sessions","agent_ask_receipts"])assert.ok(has(db,table),table);
   assert.equal(migrate(db,":memory:").applied.length,0);
   assert.equal((db.prepare("PRAGMA integrity_check").get() as {integrity_check:string}).integrity_check,"ok");
  }finally{db.close();}
 }
});
test("known terminal v37 and interruption at v38 recover without deleting terminal tables",()=>{
 for(const interrupted of [false,true]){
  const db=open();try{
   const steps=[...upto(36),{version:37,name:"legacy-native-terminal-registry",up:nativeTerminalRegistry}];
   migrate(db,":memory:",interrupted?[...steps,MIGRATIONS.find(m=>m.version===38)!]:steps);
   assert.equal(has(db,"member_prefs"),false);
   const before=db.prepare("SELECT sql FROM sqlite_master WHERE name='native_terminal_sessions'").get();
   migrate(db,":memory:");
   assert.equal(version(db),LATEST_VERSION);
   assert.ok(has(db,"agent_ask_receipts"));
   assert.ok(has(db,"member_prefs"));assert.ok(has(db,"audience_holds"));
   assert.deepEqual(db.prepare("SELECT sql FROM sqlite_master WHERE name='native_terminal_sessions'").get(),before);
  }finally{db.close();}
 }
});
test("unknown v33 lineage refuses without writing or stamping",()=>{
 const db=open();try{
  migrate(db,":memory:",upto(32));
  db.exec("PRAGMA user_version=33");
  assert.throws(()=>migrate(db,":memory:"),/Unrecognized database migration lineage/);
  assert.equal(version(db),33);assert.equal(has(db,"native_terminal_sessions"),false);
 }finally{db.close();}
});

test("canonical v41 upgrades to the MA03 schema without altering existing schema or receipt tables",()=>{
 const db=open();try{
  migrate(db,":memory:",upto(41));
  const before=db.prepare("SELECT name,sql FROM sqlite_master WHERE type='table' ORDER BY name").all();
  const r=migrate(db,":memory:");
  assert.deepEqual(r.applied,["42-mission-boards","43-mission-plans","44-mission-reporting","45-mission-report-receipts"]);
  assert.equal(version(db),45);
  for(const entry of before)assert.deepEqual(db.prepare("SELECT name,sql FROM sqlite_master WHERE type='table' AND name=?").get(String(entry.name)),entry);
  for(const table of ["ma03_boards","ma03_members","ma03_entries","ma03_plan","ma03_tasks","ma03_reporting","ma03_report_batches","ma03_report_receipts"])assert.ok(has(db,table),table);
  assert.equal(db.prepare("PRAGMA foreign_key_check").all().length,0);
  assert.equal(migrate(db,":memory:").applied.length,0);
 }finally{db.close();}
});
test("a database falsely stamped v45 without mission tables is refused without writes",()=>{
 const db=open();try{
  migrate(db,":memory:",upto(41));
  db.exec("PRAGMA user_version=45");
  const before=db.prepare("SELECT name,sql FROM sqlite_master ORDER BY name").all();
  assert.throws(()=>migrate(db,":memory:"),/Unrecognized database migration lineage.*ma03_boards/);
  assert.equal(version(db),45);
  assert.deepEqual(db.prepare("SELECT name,sql FROM sqlite_master ORDER BY name").all(),before);
 }finally{db.close();}
});
