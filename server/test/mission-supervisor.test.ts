import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {missionPlans} from "../src/migrations/040-mission-plans.js";
import {createMissionPlanStore,validateMissionPlan} from "../src/agent/mission-supervisor.js";
const tasks=[{id:"a",bot:"x",message:"research",dependsOn:[]},{id:"b",bot:"y",message:"check",dependsOn:[]},{id:"c",bot:"x",message:"combine",dependsOn:["a","b"]}];
function setup(){const db=new DatabaseSync(":memory:");db.exec("PRAGMA foreign_keys=ON; CREATE TABLE ma03_boards(id TEXT PRIMARY KEY); INSERT INTO ma03_boards VALUES('m'); CREATE TABLE ma03_entries(seq INTEGER PRIMARY KEY,board TEXT,author TEXT,kind TEXT,text TEXT,created INTEGER); CREATE TABLE bot_queue(id INTEGER PRIMARY KEY,bot_id TEXT,status TEXT);");missionPlans(db);return {db,s:createMissionPlanStore(db,()=>100)};}
test("reject cycles, foreign recipients and unknown dependencies",()=>{const p=["lead","x","y"];assert.equal(validateMissionPlan(tasks,p,"lead").length,3);for(const x of [[{...tasks[0],dependsOn:["a"]}],[{...tasks[0],bot:"other"}],[{...tasks[0],dependsOn:["missing"]}],[tasks[0],tasks[0]]])assert.throws(()=>validateMissionPlan(x,p,"lead"));});
test("ready wave overlaps independent tasks; exact durable queue and reviewed reports unlock dependencies",t=>{const {db,s}=setup();t.after(()=>db.close());s.create("m",tasks,["lead","x","y"],"lead");assert.deepEqual(s.ready("m").map(x=>x.id),["a","b"]);assert.equal(s.claim("m","a"),true);assert.equal(s.claim("m","a"),false);assert.equal(s.claim("m","b"),true);db.exec("INSERT INTO bot_queue VALUES(1,'x','pending'),(2,'y','pending'),(3,'y','pending')");assert.throws(()=>s.queued("m","a",3));s.queued("m","a",1);s.queued("m","b",2);db.exec("INSERT INTO ma03_entries VALUES(1,'m','x','result','[Task ID: a] evidence',101),(2,'m','y','result','[Task ID: b] evidence',101),(3,'m','y','result','[Task ID: a] wrong author',101)");assert.throws(()=>s.review("m","a",1,true));db.exec("UPDATE bot_queue SET status='done'");assert.throws(()=>s.review("m","a",3,true));s.review("m","a",1,true);assert.deepEqual(s.ready("m"),[]);s.review("m","b",2,true);assert.deepEqual(s.ready("m").map(x=>x.id),["c"]);assert.equal(s.status("m").allAccepted,false);});
test("uncertain dispatch never retries or frees a same-bot dependency; immutable plan",t=>{const {db,s}=setup();t.after(()=>db.close());s.create("m",tasks,["lead","x","y"],"lead");assert.throws(()=>s.create("m",tasks,["lead","x","y"],"lead"));s.claim("m","a");s.uncertain("m","a");assert.deepEqual(s.ready("m").map(x=>x.id),["b"]);assert.equal(s.status("m").tasks[0].state,"uncertain");db.exec("DELETE FROM ma03_boards WHERE id='m'");assert.equal(s.has("m"),false);assert.equal(s.status("m").tasks.length,0);});


test("linked assignment verifies exact receipt and quarantines only the matching task",t=>{const {db,s}=setup();t.after(()=>db.close());s.create("m",tasks,["lead","x","y"],"lead");assert.equal(s.claim("m","a"),true);db.exec("INSERT INTO bot_queue VALUES(1,'x','pending'),(2,'x','pending')");s.queued("m","a",1);assert.equal(s.linked("m","a","x",1),true);assert.equal(s.linked("m","a","x",2),false);assert.equal(s.linked("m","a","y",1),false);assert.equal(s.holdLinked("m","a","x",2),false);assert.equal(s.status("m").tasks[0].state,"queued");assert.equal(s.holdLinked("m","a","x",1),true);assert.equal(s.linked("m","a","x",1),false);assert.equal(s.status("m").tasks[0].state,"uncertain");assert.deepEqual(s.ready("m").map(x=>x.id),["b"]);});

test("supervisor rejects stale, ambiguous, empty and superseded assignment reports",t=>{
 const {db,s}=setup();t.after(()=>db.close());
 s.create("m",tasks,["lead","x","y"],"lead");
 s.claim("m","a");db.exec("INSERT INTO bot_queue VALUES(1,'x','pending')");s.queued("m","a",1);
 db.exec("UPDATE bot_queue SET status='done'; INSERT INTO ma03_entries VALUES(1,'m','x','result','[Task ID: a] stale',100),(2,'m','x','result','[Task ID: a] [Task ID: b] ambiguous',101),(3,'m','x','result','[Task ID: a]',102),(4,'m','x','result','[Task ID: a] old result',103),(5,'m','x','blocker','[Task ID: a] missing access',104)");
 for(const seq of [1,2,3,4,5])assert.throws(()=>s.review("m","a",seq,true));
 assert.equal(s.status("m").tasks[0].state,"queued");
 db.exec("INSERT INTO ma03_entries VALUES(6,'m','x','result','[Task ID: a] access restored, checks recorded',105)");
 assert.equal(s.review("m","a",6,true).state,"accepted");
 assert.throws(()=>s.review("m","a",6,true));
});


test("review candidate is read-only and rechecked at commit time",t=>{
 const {db,s}=setup();t.after(()=>db.close());
 s.create("m",tasks,["lead","x","y"],"lead");
 s.claim("m","a");db.exec("INSERT INTO bot_queue VALUES(1,'x','pending')");s.queued("m","a",1);
 db.exec("INSERT INTO ma03_entries VALUES(1,'m','x','result','[Task ID: a] [report](files/output.json)',101)");
 assert.throws(()=>s.reviewCandidate("m","a",1,true),"queue not finished");
 db.exec("UPDATE bot_queue SET status='done'");
 assert.deepEqual(s.reviewCandidate("m","a",1,true),{bot:"x",text:"[Task ID: a] [report](files/output.json)"});
 assert.equal(s.status("m").tasks[0].state,"queued");
 db.exec("INSERT INTO ma03_entries VALUES(2,'m','x','blocker','[Task ID: a] file changed',102)");
 assert.throws(()=>s.review("m","a",1,true),"late blocker keeps dependencies locked");
 assert.equal(s.status("m").tasks[0].state,"queued");
});
