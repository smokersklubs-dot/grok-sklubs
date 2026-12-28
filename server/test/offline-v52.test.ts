import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { MIGRATIONS, LATEST_VERSION, migrate, reconcileV52Copy, NewerDatabaseError } from "../src/migrations/index.js";
import { missionBoards } from "../src/migrations/039-mission-boards.js";
import { missionPlans } from "../src/migrations/040-mission-plans.js";
import { missionReporting } from "../src/migrations/041-mission-reporting.js";
import { missionReportReceipts } from "../src/migrations/042-mission-report-receipts.js";
import { creativeDirector } from "../src/migrations/046-creative-director.js";
import { creativeJobs } from "../src/migrations/047-creative-jobs.js";
import { creativeDeliveries } from "../src/migrations/048-creative-deliveries.js";
import { gameProjects } from "../src/migrations/049-game-projects.js";
import { gameAssetBytes } from "../src/migrations/050-game-asset-bytes.js";
import { gameCheckpoints } from "../src/migrations/051-game-checkpoints.js";
import { computeDeliveries } from "../src/migrations/052-compute-deliveries.js";
import { convertDetachedV52 } from "../src/migrations/offline-v52.js";

const sourceSteps = [
  ...MIGRATIONS.filter(m => m.version <= 41),
  ...[missionBoards, missionPlans, missionReporting, missionReportReceipts, creativeDirector, creativeJobs, creativeDeliveries, gameProjects, gameAssetBytes, gameCheckpoints, computeDeliveries].map((up,i)=>({version:42+i,name:"source-v52-"+i,up})),
];
function fixture(t: {after(fn:()=>void):unknown}, modify: (db:DatabaseSync)=>void = ()=>{}) {
  const dir = mkdtempSync(join(tmpdir(),"fin03-v52-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const src=join(dir,"source.fin03-v52-copy.sqlite"), dst=join(dir,"native.fin03-v45-copy.sqlite");
  const db=new DatabaseSync(src);
  try {
    migrate(db,src,sourceSteps);
    db.exec("INSERT INTO users(id,email,name,pass_hash,created_at) VALUES('u','fixture@example.test','Fixture','hash',1)");
    db.exec("INSERT INTO bots(id,user_id,name,shape,color,created_at,updated_at) VALUES('b','u','Fixture','pebble','indigo',1,1)");
    db.exec("INSERT INTO native_terminal_sessions(bot_id,user_id,session_id,state,profile_id,created_at,observed_at) VALUES('b','u','s','closed',NULL,1,1)");
    db.exec("INSERT INTO ma03_boards(id,owner,lead,title,created) VALUES('m','u','b','Fixture',1)");
    db.exec("INSERT INTO creative_director_projects VALUES('c','u','b',1,0,1,'opaque',1,1)");
    db.exec("INSERT INTO agent_ask_receipts(user_id,ask_id,asker_id,responder_id,asker_generation,responder_generation,disposition,created_at) VALUES('u','ask','b','b',1,1,'no_reply',1)");
    db.exec("INSERT INTO ma03_members VALUES('m','b',1)");
    db.exec("INSERT INTO ma03_plan VALUES('m',1)");
    db.exec("INSERT INTO ma03_tasks VALUES('m','t','b','Task','[]','ready',NULL,NULL,NULL)");
    db.exec("INSERT INTO ma03_report_batches VALUES('r','m','b',1,0,1,1,NULL,'done')");
    db.exec("INSERT INTO ma03_report_receipts VALUES('r',1)");
    db.exec("INSERT INTO creative_jobs VALUES('j','u','b',1,0,'worker',1,'opaque-job',1,1)");
    db.exec("INSERT INTO creative_deliveries VALUES('j','digest',1,'image','report',1)");
    db.exec("INSERT INTO creative_game_projects VALUES('g','u','b',1,0,1,'opaque-game',1,1)");
    db.exec("INSERT INTO creative_game_asset_bytes VALUES('g','a','digest',28,'opaque-bytes')");
    db.exec("INSERT INTO creative_game_checkpoints VALUES('g',1,'digest','opaque-snapshot',1)");
    db.exec("INSERT INTO cm07_deliveries VALUES('d','u','b',1,0,'digest',1,1)");
    modify(db);
  } finally {db.close();}
  return {src,dst,original:readFileSync(src)};
}
const unchanged=(f:ReturnType<typeof fixture>)=>assert.deepEqual(readFileSync(f.src),f.original);

test("detached V52 candidate converts to canonical native V45 without touching source",t=>{
  const f=fixture(t);
  const old=new DatabaseSync(f.src,{readOnly:true});
  const records = new Map<string, Record<string, unknown>[]>();
  try {
    // Native V52 is telephony now (052-telephony.ts): startup refuses this foreign V52 by its lineage, before any write.
    assert.throws(()=>migrate(old,f.src),/Database schema lineage mismatch at version 52/);
    for(const row of old.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all()) {
      const name=String(row.name);
      records.set(name,old.prepare('SELECT * FROM "'+name.replaceAll('"','""')+'"').all());
    }
  } finally {old.close();}
  assert.deepEqual(reconcileV52Copy(f.src,f.dst),{sourceVersion:52,targetVersion:45,destination:f.dst});
  unchanged(f);
  const db=new DatabaseSync(f.dst);
  try {
    assert.equal(LATEST_VERSION,54);
    assert.equal(db.prepare("PRAGMA user_version").get()?.user_version,45);
    assert.equal(db.prepare("SELECT launch_binding FROM native_terminal_sessions").get()?.launch_binding,null);
    assert.equal(db.prepare("SELECT title FROM ma03_boards").get()?.title,"Fixture");
    assert.equal(db.prepare("SELECT state_enc FROM creative_director_projects").get()?.state_enc,"opaque");
    for(const [name,prior] of records) {
      const current=db.prepare('SELECT * FROM "'+name.replaceAll('"','""')+'"').all();
      if(name==="native_terminal_sessions") for(const row of current) {assert.equal(row.launch_binding,null);delete row.launch_binding;}
      assert.deepEqual(current,prior,"preserve rows of "+name);
    }
    assert.equal(db.prepare("PRAGMA integrity_check").get()?.integrity_check,"ok");
    assert.deepEqual(migrate(db,f.dst).applied,["46-unified-social-schema","47-unified-design-schema","48-missions-creations","49-native-push","50-paddle-subscriptions","51-subscription-account-usage","52-telephony","53-private-design-systems","54-composio-auth"]);
    assert.equal(db.prepare("PRAGMA user_version").get()?.user_version,54);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM native_push_devices").get()?.n,0);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM paddle_subscriptions").get()?.n,0);
    assert.equal(db.prepare("PRAGMA integrity_check").get()?.integrity_check,"ok");
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM social_posts").get()?.n,0);
    assert.equal(migrate(db,f.dst).applied.length,0);
    assert.equal(db.prepare("PRAGMA foreign_key_check").all().length,0);
  }finally{db.close();}
  unchanged(f);
});
test("unknown V52 DDL or false stamp refuses without publishing",t=>{
  const f=fixture(t,db=>db.exec("CREATE TABLE unexpected_extension(id TEXT)"));
  assert.throws(()=>reconcileV52Copy(f.src,f.dst),/Unrecognized offline database schema/);
  assert.equal(existsSync(f.dst),false);unchanged(f);
});
test("wrong version refuses without publishing",t=>{
  const f=fixture(t,db=>db.exec("PRAGMA user_version=51"));
  assert.throws(()=>reconcileV52Copy(f.src,f.dst),/Expected V52/);
  assert.equal(existsSync(f.dst),false);unchanged(f);
});
test("detached copy is mandatory and destination cannot be overwritten",t=>{
  const f=fixture(t);
  writeFileSync(f.src+"-wal","synthetic");
  assert.throws(()=>reconcileV52Copy(f.src,f.dst),/sidecar/);
  rmSync(f.src+"-wal");writeFileSync(f.dst,"preserve");
  assert.throws(()=>reconcileV52Copy(f.src,f.dst),/new V45/);
  assert.equal(readFileSync(f.dst,"utf8"),"preserve");unchanged(f);
});
test("conversion error or row loss never publishes the candidate",t=>{
  const f=fixture(t);
  const source=sourceSteps.map(m=>m.up), native=MIGRATIONS.filter(m=>m.version<=45).map(m=>m.up);
  assert.throws(()=>convertDetachedV52(f.src,f.dst,source,native,db=>{
    db.exec("ALTER TABLE native_terminal_sessions ADD COLUMN launch_binding TEXT");
    throw Error("synthetic failure");
  }),/synthetic failure/);
  assert.equal(existsSync(f.dst),false);unchanged(f);
  assert.throws(()=>convertDetachedV52(f.src,f.dst,source,native,db=>{
    db.exec("ALTER TABLE native_terminal_sessions ADD COLUMN launch_binding TEXT");
    db.exec("DELETE FROM ma03_boards");
  }),/Row counts/);
  assert.equal(existsSync(f.dst),false);unchanged(f);
});

test("foreign key violations in detached V52 refuse conversion without publication",t=>{
  const f=fixture(t,db=>db.exec("PRAGMA foreign_keys=OFF; INSERT INTO ma03_members VALUES('missing','b',1)"));
  assert.throws(()=>reconcileV52Copy(f.src,f.dst),/Offline database integrity check failed/);
  assert.equal(existsSync(f.dst),false);unchanged(f);
});
