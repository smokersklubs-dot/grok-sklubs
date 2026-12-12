import assert from "node:assert/strict";
import { test } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { socialStudio } from "../src/migrations/social-studio-candidate.js";

/** Only detached/synthetic databases. This does not register a migration or start a publisher. */
test("Social candidate DDL is additive, repeatable and leaves the existing version and rows intact",()=>{
 const db=new DatabaseSync(":memory:");
 try {
  db.exec("PRAGMA foreign_keys=ON; PRAGMA user_version=45; CREATE TABLE users(id TEXT PRIMARY KEY); INSERT INTO users VALUES('a'),('b'); CREATE TABLE native_fixture(id TEXT PRIMARY KEY, payload TEXT); INSERT INTO native_fixture VALUES('keep','unchanged');");
  db.exec("BEGIN IMMEDIATE");socialStudio(db);db.exec("COMMIT");
  const schema=()=>db.prepare("SELECT name,sql FROM sqlite_master WHERE name LIKE 'social_%' ORDER BY name").all();
  const first=schema();assert.ok(first.length>10);
  socialStudio(db);assert.deepEqual(schema(),first);
  assert.equal(db.prepare("PRAGMA user_version").get()?.user_version,45);
  assert.deepEqual(db.prepare("SELECT payload FROM native_fixture WHERE id='keep'").get()?.payload,"unchanged");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM users").get()?.n,2);
  assert.equal(db.prepare("PRAGMA integrity_check").get()?.integrity_check,"ok");
  assert.equal(db.prepare("PRAGMA foreign_key_check").all().length,0);
 }finally{db.close();}
});
test("Social candidate schema can be rolled back with the surrounding migration transaction",()=>{
 const db=new DatabaseSync(":memory:");
 try{
  db.exec("PRAGMA foreign_keys=ON; PRAGMA user_version=45; CREATE TABLE users(id TEXT PRIMARY KEY); BEGIN IMMEDIATE");
  socialStudio(db);db.exec("ROLLBACK");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name LIKE 'social_%'").get()?.n,0);
  assert.equal(db.prepare("PRAGMA user_version").get()?.user_version,45);
 }finally{db.close();}
});
test("Social candidate accounts and campaigns respect owner foreign keys and cascade cleanup",()=>{
 const db=new DatabaseSync(":memory:");
 try{
  db.exec("PRAGMA foreign_keys=ON; CREATE TABLE users(id TEXT PRIMARY KEY); INSERT INTO users VALUES('a'),('b');");
  socialStudio(db);
  const put=db.prepare("INSERT INTO social_campaigns(id,owner_id,name,created_at,updated_at) VALUES(?,?,?,?,?)");
  put.run("ca","a","A",1,1);put.run("cb","b","B",1,1);
  assert.throws(()=>put.run("cx","unknown","X",1,1));
  db.exec("DELETE FROM users WHERE id='a'");
  assert.deepEqual(db.prepare("SELECT id FROM social_campaigns ORDER BY id").all().map(row=>row.id),["cb"]);
  assert.equal(db.prepare("PRAGMA foreign_key_check").all().length,0);
 }finally{db.close();}
});
