import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { WORKFLOW_RUN_PRUNE_SQL } from "../src/workflow-run-retention.js";

test("workflow history prunes terminal rows, never active runs or receipts for a running owner routine",()=>{
  const db=new DatabaseSync(":memory:");
  try{
    db.exec(`
      CREATE TABLE bots(id TEXT PRIMARY KEY,user_id TEXT NOT NULL);
      CREATE TABLE routines(id TEXT PRIMARY KEY,bot_id TEXT NOT NULL);
      CREATE TABLE routine_runs(id TEXT PRIMARY KEY,routine_id TEXT NOT NULL,status TEXT NOT NULL);
      CREATE TABLE workflow_runs(id TEXT PRIMARY KEY,owner_id TEXT NOT NULL,draft_id TEXT NOT NULL,status TEXT NOT NULL,started_at INTEGER NOT NULL,routine_run_id TEXT);
      INSERT INTO bots VALUES('own-bot','owner'),('other-bot','other');
      INSERT INTO routines VALUES('own-routine','own-bot'),('other-routine','other-bot');
      INSERT INTO routine_runs VALUES('own-active','own-routine','running'),('own-done','own-routine','done'),('other-active','other-routine','running');
    `);
    const insert=db.prepare("INSERT INTO workflow_runs VALUES(?,?,?,?,?,?)");
    for(let i=0;i<60;i++)insert.run("recent-"+i,"owner","workflow","ok",100+i,null);
    insert.run("running","owner","workflow","running",1,null);
    insert.run("future-status","owner","workflow","future-pending",1,null);
    insert.run("waiting","owner","workflow","awaiting_approval",2,null);
    insert.run("native-evidence","owner","workflow","ok",3,"own-active");
    insert.run("native-failure","owner","workflow","error",4,"own-active");
    insert.run("native-finished","owner","workflow","ok",5,"own-done");
    insert.run("foreign-link","owner","workflow","error",6,"other-active");
    insert.run("just-finished","owner","workflow","ok",7,null);
    insert.run("other-owner","other","workflow","ok",1,null);
    insert.run("other-draft","owner","another","ok",1,null);
    const prune=db.prepare(WORKFLOW_RUN_PRUNE_SQL);
    const has=(id:string)=>!!db.prepare("SELECT 1 FROM workflow_runs WHERE id=?").get(id);
    prune.run("owner","workflow","just-finished","owner","workflow",50);
    for(const id of ["running","future-status","waiting","native-evidence","native-failure","just-finished","other-owner","other-draft"])assert.equal(has(id),true,id);
    for(const id of ["native-finished","foreign-link","recent-0","recent-9"])assert.equal(has(id),false,id);
    assert.equal(has("recent-10"),true);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM workflow_runs WHERE owner_id='owner' AND draft_id='workflow'").get()?.n,56);
    db.exec("UPDATE workflow_runs SET status='ok' WHERE id IN ('running','waiting','future-status'); UPDATE routine_runs SET status='done' WHERE id='own-active'");
    prune.run("owner","workflow","recent-59","owner","workflow",50);
    for(const id of ["running","future-status","waiting","native-evidence","native-failure","just-finished"])assert.equal(has(id),false,id);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM workflow_runs WHERE owner_id='owner' AND draft_id='workflow'").get()?.n,50);
  }finally{db.close();}
});
