import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { quarantineLinkedMission } from "../src/agent/mission-interruption.js";

function fixture(t: {after: (fn:()=>void)=>void}) {
 const db=new DatabaseSync(":memory:");t.after(()=>db.close());
 db.exec(`CREATE TABLE ma03_tasks(bot TEXT,queue_id INTEGER,state TEXT,evidence INTEGER);
 CREATE TABLE ma03_report_batches(lead TEXT,queue_id INTEGER,state TEXT);
 CREATE TABLE ma03_report_receipts(batch TEXT,loaded_at INTEGER);
 INSERT INTO ma03_tasks VALUES('a',1,'queued',null),('b',2,'queued',null),('a',3,'accepted',99);
 INSERT INTO ma03_report_batches VALUES('a',4,'queued'),('b',5,'queued');
 INSERT INTO ma03_report_receipts VALUES('batch-a',123);`);
 return db;
}
test("exact linked task quarantined; no other task or report is changed",t=>{
 const db=fixture(t);
 assert.equal(quarantineLinkedMission(db,"b",1),false);
 assert.equal(quarantineLinkedMission(db,"a",1),true);
 assert.equal(quarantineLinkedMission(db,"a",1),true);
 assert.equal(db.prepare("SELECT state FROM ma03_tasks WHERE queue_id=1").get()?.state,"uncertain");
 assert.equal(db.prepare("SELECT state FROM ma03_tasks WHERE queue_id=2").get()?.state,"queued");
 assert.equal(db.prepare("SELECT state FROM ma03_report_batches WHERE queue_id=4").get()?.state,"queued");
});
test("interrupted report stays uncertain, preserves receipt, and accepted task stays accepted",t=>{
 const db=fixture(t);
 assert.equal(quarantineLinkedMission(db,"a",4),true);
 assert.equal(db.prepare("SELECT state FROM ma03_report_batches WHERE queue_id=4").get()?.state,"uncertain");
 assert.equal(db.prepare("SELECT loaded_at FROM ma03_report_receipts").get()?.loaded_at,123);
 assert.equal(quarantineLinkedMission(db,"a",3),true);
 assert.equal(db.prepare("SELECT evidence FROM ma03_tasks WHERE queue_id=3").get()?.evidence,99);
 assert.equal(db.prepare("SELECT state FROM ma03_tasks WHERE queue_id=3").get()?.state,"accepted");
 assert.equal(quarantineLinkedMission(db,"a",99),false);
 assert.equal(quarantineLinkedMission(db,"a",-1),false);
});
test("outer rollback restores all task state; no hidden commit",t=>{
 const db=fixture(t);
 db.exec("BEGIN IMMEDIATE");
 assert.equal(quarantineLinkedMission(db,"a",1),true);
 db.exec("ROLLBACK");
 assert.equal(db.prepare("SELECT state FROM ma03_tasks WHERE queue_id=1").get()?.state,"queued");
});
