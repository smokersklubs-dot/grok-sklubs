import {DatabaseSync} from "node:sqlite";
import {mkdtempSync,mkdirSync,rmSync,linkSync,writeFileSync,readFileSync,appendFileSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {test} from "node:test";
import assert from "node:assert/strict";
import {MIGRATIONS} from "../server/src/migrations/index.ts";
import {snapshot,digest} from "./snapshot.mjs";
import {verify} from "./verify.mjs";
function fixture(t,options={}){
  const dir=mkdtempSync(join(tmpdir(),"review-fixture-")),vault=join(dir,"vault"),src=join(dir,"source");
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  mkdirSync(src);mkdirSync(vault);
  const p=join(src,"sklubot.db"),d=new DatabaseSync(p);
  for(const s of [...MIGRATIONS.slice(0,49),MIGRATIONS[options.paddle?49:50]])s.up(d);
  d.exec("PRAGMA user_version=50");
  if(options.extra)d.exec("CREATE TABLE custom_runtime (id INTEGER PRIMARY KEY,note TEXT); INSERT INTO custom_runtime VALUES (1,'test')");
  if(options.wal) {
    d.exec("PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0; CREATE TABLE test_wal (id INTEGER PRIMARY KEY, payload BLOB); INSERT INTO test_wal VALUES (1,X'FF00')");
    t.after(()=>d.close());
  } else d.close();
  return {p,vault,src};
}
for(const opt of [{},{extra:true},{wal:true}])test("detached V50 and untouched input "+JSON.stringify(opt),t=>{
  const {p,vault,src}=fixture(t,opt);
  const start=digest(p),snap=snapshot(src,vault);
  const r=verify(snap,vault,()=>{});
  assert.equal(digest(p),start);
  assert.equal(r.method,opt.extra||opt.wal?"extended":"strict");
  if(opt.wal){
    const c=new DatabaseSync(join(r.dir,"review.native-v51-copy.sqlite"),{readOnly:true});
    assert.equal(c.prepare("SELECT hex(payload) val FROM test_wal").get().val,"FF00");
    c.close();
  }
  assert.equal(JSON.parse(readFileSync(join(r.dir,"verified.json"),"utf8")).version,51);
  assert.deepEqual(snapshot(src,vault).sum,snap.sum);
});
test("reject unrelated lineage",t=>{const {src,vault}=fixture(t,{paddle:true});assert.throws(()=>verify(snapshot(src,vault),vault,()=>{}));});
test("reject changed archive and preserve it",t=>{const {src,vault}=fixture(t);const s=snapshot(src,vault);appendFileSync(join(s.out,"sklubot.db"),"damage");assert.throws(()=>snapshot(src,vault));});
test("reject source changes",t=>{const {src,p,vault}=fixture(t);const s=snapshot(src,vault);appendFileSync(p,"change");assert.throws(s.recheck);assert.throws(()=>snapshot(src,vault))});
test("reject linked files",t=>{const {src,p,vault}=fixture(t);linkSync(p,p+"-journal");assert.throws(()=>snapshot(src,vault))});
