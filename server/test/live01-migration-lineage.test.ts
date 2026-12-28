import assert from "node:assert/strict";
import { test } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { MIGRATIONS, LATEST_VERSION, migrate } from "../src/migrations/index.js";
import { nativePushSchema } from "../src/migrations/049-native-push.js";

const upto=(n:number)=>MIGRATIONS.filter(m=>m.version<=n);
const ddl=(db:DatabaseSync)=>db.prepare("SELECT type,name,sql FROM sqlite_master ORDER BY name").all();
const stamp=(db:DatabaseSync)=>db.prepare("PRAGMA user_version").get()?.user_version;
test("canonical main V48 remains Missions/Creations; LIVE01 V49, paddle V50, subscription V51 and telephony V52 are additive",()=>{
  assert.equal(LATEST_VERSION,54);
  assert.equal(MIGRATIONS.find(m=>m.version===48)?.name,"missions-creations");
  assert.equal(MIGRATIONS.find(m=>m.version===49)?.name,"native-push");
  assert.equal(MIGRATIONS.find(m=>m.version===50)?.name,"paddle-subscriptions");
  assert.equal(MIGRATIONS.find(m=>m.version===51)?.name,"subscription-account-usage");
  assert.equal(MIGRATIONS.find(m=>m.version===52)?.name,"telephony");
  const db=new DatabaseSync(":memory:");try {
    migrate(db,":memory:",upto(48));
    db.exec("INSERT INTO users(id,email,name,pass_hash,created_at) VALUES('u','fixture@example.test','Fixture','hash',1)");
    db.exec("INSERT INTO missions(id,user_id,created_by,title,created_at,updated_at) VALUES('m','u','u','Keep mission',1,1)");
    db.exec("INSERT INTO work_events(object_kind,object_id,rev,actor_kind,actor_id,kind,at) VALUES('mission','m',1,'user','u','created',1)");
    const before=ddl(db), missions=db.prepare("SELECT * FROM missions").all(), events=db.prepare("SELECT * FROM work_events").all();
    assert.deepEqual(migrate(db,":memory:").applied,["49-native-push","50-paddle-subscriptions","51-subscription-account-usage","52-telephony","53-private-design-systems","54-composio-auth"]);
    for(const entry of before){const expected={...entry};if(entry.name==="subscriptions")expected.sql=String(entry.sql).replace(/\)$/, ", operator_hold INTEGER NOT NULL DEFAULT 0 CHECK(operator_hold IN (0,1)))");assert.deepEqual({...db.prepare("SELECT type,name,sql FROM sqlite_master WHERE name=?").get(String(entry.name))},expected);}
    assert.deepEqual(db.prepare("SELECT * FROM missions").all(),missions);
    assert.deepEqual(db.prepare("SELECT * FROM work_events").all(),events);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM native_push_devices").get()?.n,0);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM subscription_account_usage").get()?.n,0);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM subscription_bot_usage").get()?.n,0);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM phone_log").get()?.n,0);
    assert.equal(stamp(db),54);
    assert.equal(db.prepare("PRAGMA integrity_check").get()?.integrity_check,"ok");
    assert.equal(db.prepare("PRAGMA foreign_key_check").all().length,0);
    assert.deepEqual(migrate(db,":memory:",upto(54)).applied,[]);
    assert.deepEqual(migrate(db,":memory:").applied,[]);
    assert.equal(stamp(db),54);
    assert.deepEqual(db.prepare("SELECT * FROM missions").all(),missions);
    assert.deepEqual(db.prepare("SELECT * FROM work_events").all(),events);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM paddle_subscriptions").get()?.n,0);
    assert.equal(db.prepare("PRAGMA integrity_check").get()?.integrity_check,"ok");
    assert.equal(db.prepare("PRAGMA foreign_key_check").all().length,0);
    assert.deepEqual(migrate(db,":memory:").applied,[]);
  }finally{db.close();}
});
test("unreleased LIVE01 V48 cannot masquerade as canonical main V48",()=>{
  const db=new DatabaseSync(":memory:");try {
    migrate(db,":memory:",upto(47));nativePushSchema(db);db.exec("PRAGMA user_version=48");
    const before=ddl(db);
    assert.throws(()=>migrate(db,":memory:"),/native push table already present before canonical V49/);
    assert.equal(stamp(db),48);assert.deepEqual(ddl(db),before);
  }finally{db.close();}
});
test("false V48 and false V49 stamps fail read-only before migrations",()=>{
  for(const n of [48,49]){
    const db=new DatabaseSync(":memory:");try{
      migrate(db,":memory:",upto(n-1));db.exec(`PRAGMA user_version=${n}`);const before=ddl(db);
      assert.throws(()=>migrate(db,":memory:"),/Database schema lineage mismatch/);
      assert.equal(stamp(db),n);assert.deepEqual(ddl(db),before);
    }finally{db.close();}
  }
});

test("foreign subscription tables before V51, false V51 and weaker account DDL refuse without writes",()=>{
  for (const mode of ["early","missing","weaker"] as const) {
    const db=new DatabaseSync(":memory:");try {
      migrate(db,":memory:",upto(mode==="weaker"?51:49));
      if(mode==="early") db.exec("CREATE TABLE subscription_account_usage(id TEXT PRIMARY KEY)");
      if(mode==="missing") db.exec("PRAGMA user_version=51");
      if(mode==="weaker") db.exec("DROP TABLE subscription_bot_usage; CREATE TABLE subscription_bot_usage(user_id TEXT,bot_id TEXT,engine TEXT,account_id TEXT,at INTEGER)");
      const before=ddl(db), from=stamp(db);
      assert.throws(()=>migrate(db,":memory:"),/divergent subscription account schema/);
      assert.equal(stamp(db),from);assert.deepEqual(ddl(db),before);
    }finally{db.close();}
  }
});
