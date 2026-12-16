import assert from "node:assert/strict";
import { test } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { assertDesignSchema, unifiedDesignSchema } from "../src/migrations/047-unified-design-schema.js";

test("V47 is additive, owner-scoped by foreign keys and leaves existing studio data alone",()=>{
 const db=new DatabaseSync(":memory:");
 try{
  db.exec("PRAGMA foreign_keys=ON; PRAGMA user_version=46; CREATE TABLE users(id TEXT PRIMARY KEY); INSERT INTO users VALUES('a'),('b'); CREATE TABLE design_journal(id TEXT PRIMARY KEY); INSERT INTO design_journal VALUES('keep');");
  db.exec("BEGIN IMMEDIATE");unifiedDesignSchema(db);db.exec("PRAGMA user_version=47; COMMIT");
  assertDesignSchema(db,true);
  const put=db.prepare("INSERT INTO design_docs(id,user_id,title,studio,data,created_at,updated_at) VALUES(?,?, 'T','graphic','{}',1,1)");
  put.run("da","a");put.run("db","b");assert.throws(()=>put.run("dx","unknown"));
  db.exec("INSERT INTO design_versions(doc_id,n,data,created_at) VALUES('da',1,'{}',1),('db',1,'{}',1); INSERT INTO design_proposals(id,doc_id,base_version,page_id,ops,summary,author,created_at) VALUES('pa','da',1,'p','[]','s','a',1),('pb','db',1,'p','[]','s','b',1); DELETE FROM users WHERE id='a'");
  assert.deepEqual(db.prepare("SELECT id FROM design_docs").all().map(r=>r.id),["db"]);
  assert.deepEqual(db.prepare("SELECT doc_id FROM design_versions").all().map(r=>r.doc_id),["db"]);
  assert.deepEqual(db.prepare("SELECT id FROM design_proposals").all().map(r=>r.id),["pb"]);
  assert.equal(db.prepare("SELECT id FROM design_journal").get()?.id,"keep");
  assert.equal(db.prepare("PRAGMA integrity_check").get()?.integrity_check,"ok");
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(),[]);
 }finally{db.close();}
});
test("V47 refuses unexpected or unstamped schema before modifying it",()=>{
 const db=new DatabaseSync(":memory:");
 try{
  db.exec("PRAGMA user_version=46; CREATE TABLE design_docs(id TEXT PRIMARY KEY); INSERT INTO design_docs VALUES('keep')");
  assert.throws(()=>unifiedDesignSchema(db),/reviewed detached migration/);
  assert.equal(db.prepare("SELECT id FROM design_docs").get()?.id,"keep");
  assert.equal(db.prepare("PRAGMA user_version").get()?.user_version,46);
  assert.throws(()=>assertDesignSchema(db,true),/mismatch|missing/);
 }finally{db.close();}
});
test("V47 DDL rolls back with the migration transaction and a stamped incomplete schema is refused",()=>{
 const db=new DatabaseSync(":memory:");
 try{
  db.exec("CREATE TABLE users(id TEXT PRIMARY KEY); BEGIN IMMEDIATE");
  unifiedDesignSchema(db);db.exec("ROLLBACK");
  assertDesignSchema(db,false);
  assert.throws(()=>assertDesignSchema(db,true),/missing/);
 }finally{db.close();}
});
