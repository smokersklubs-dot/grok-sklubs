import {DatabaseSync} from "node:sqlite";
import {existsSync,mkdtempSync,renameSync} from "node:fs";
import {join} from "node:path";
import assert from "node:assert/strict";
import {digest,duplicate,durable,keep} from "./snapshot.mjs";
import {recoverPreprod} from "../scripts/intelligence/preprod-v50.mjs";
import {convertDetachedQuotaV50} from "../server/src/migrations/offline-quota-v50.ts";
import {assertDetachedQuotaV50} from "../server/src/migrations/guard-quota-v50.ts";
import {assertNativeMigrationLineage} from "../server/src/migrations/lineage-guard.ts";
import {MIGRATIONS,migrate} from "../server/src/migrations/index.ts";

const schema=db=>db.prepare("SELECT type,name,tbl_name,sql FROM sqlite_master WHERE name NOT GLOB 'sqlite_*' ORDER BY type,name").all();
function check(db,v){
  assert.equal(db.prepare("PRAGMA user_version").get().user_version,v);
  assert.equal(db.prepare("PRAGMA integrity_check").get().integrity_check,"ok");
  assert(!db.prepare("PRAGMA foreign_key_check").get());
}
const checkFile=f=>{for(const suffix of ["-wal","-shm","-journal"])assert(!existsSync(f+suffix))};
function fixture(steps){
  const mem=new DatabaseSync(":memory:");
  try{for(const m of steps)m.up(mem);return schema(mem)} finally{mem.close()}
}
const quote=s=>'"'+s.replaceAll('"','""')+'"';
function preserved(db,oldTables){
  // Use two-way relational comparison plus cardinalities for every original
  // table. Never export a row, identifier, business count or SQL error.
  for(const name of oldTables){
    const t=quote(name);
    const cols=db.prepare("SELECT name FROM pragma_table_info(?, 'original') ORDER BY cid").all(name).map(r=>quote(r.name)).join(",");
    assert(cols);
    const left="SELECT "+cols+" FROM original."+t, right="SELECT "+cols+" FROM main."+t;
    assert.equal(db.prepare("SELECT (SELECT count(*) FROM original."+t+")=(SELECT count(*) FROM main."+t+") ok").get().ok,1);
    assert(!db.prepare(left+" EXCEPT "+right+" LIMIT 1").get());
    assert(!db.prepare(right+" EXCEPT "+left+" LIMIT 1").get());
  }
}
export function verify(snap,vault,phase){
  const dir=mkdtempSync(join(vault,"trial-")),staging=join(dir,"working");
  phase("copy");
  duplicate(snap.out,staging,snap.sum);
  const file=join(staging,"sklubot.db");
  phase("sqlite-recovery");
  let db=new DatabaseSync(file);
  let rows;
  try{
    db.exec("PRAGMA trusted_schema=OFF; PRAGMA temp_store=MEMORY; PRAGMA foreign_keys=ON");
    db.exec("PRAGMA wal_checkpoint(TRUNCATE); PRAGMA journal_mode=DELETE");
    phase("integrity-v50");
    check(db,50);
    rows=schema(db);
    phase("quota-lineage");
    assertDetachedQuotaV50(db);
  }finally{db.close()}
  checkFile(file);
  const before=digest(file);
  const canonical=fixture([...MIGRATIONS.slice(0,49),MIGRATIONS[50]]);
  const exact=JSON.stringify(rows)===JSON.stringify(canonical);
  const tableNames=rows.filter(r=>r.type==="table").map(r=>r.name);
  const source=join(dir,exact?"review.preprod-v50-copy.sqlite":"review.quota-v50-copy.sqlite");
  renameSync(file,source);
  durable(source); durable(dir);
  phase(exact?"strict-v50":"extended-v50");
  assert.equal(digest(source),before);
  const result=exact?recoverPreprod(source,before):
    convertDetachedQuotaV50(source,join(dir,"review.native-v51-copy.sqlite"));
  assert.equal(result.targetVersion,51);
  const target=result.destination;
  checkFile(target);
  phase("native-v51");
  db=new DatabaseSync(target,{readOnly:true});
  try{
    db.exec("PRAGMA trusted_schema=OFF; PRAGMA temp_store=MEMORY; PRAGMA foreign_keys=ON; PRAGMA query_only=ON");
    check(db,51);
    assertNativeMigrationLineage(db,51);
    assert.deepEqual(migrate(db,target).applied,[]);
    if(exact)assert.deepEqual(schema(db),fixture(MIGRATIONS));
    assert(!db.prepare("SELECT 1 FROM subscriptions WHERE operator_hold <> (status='suspended') LIMIT 1").get());
    phase("row-preservation");
    db.prepare("ATTACH DATABASE ? AS original").run(source);
    preserved(db,tableNames);
    db.exec("DETACH DATABASE original");
  }finally{db.close()}
  phase("final-hashes");
  checkFile(source);checkFile(target);
  assert.equal(digest(source),before);
  snap.recheck();
  durable(target);
  const report={inputSha256:before,outputSha256:digest(target),method:exact?"strict":"extended",version:51,
    integrity:true,foreignKeys:true,unchangedRows:true,holds:true,nativeMigrationNoop:true,at:new Date().toISOString()};
  keep(join(dir,"verified.json"),report);durable(dir);durable(vault);
  return {method:report.method,dir};
}
