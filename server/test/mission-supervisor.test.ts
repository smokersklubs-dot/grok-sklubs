import test, { after } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
const dataDir=mkdtempSync(join(tmpdir(),"ollobu-mission-supervisor-"));
process.env.DATA_DIR=dataDir;process.env.DB_PATH=":memory:";
after(()=>rmSync(dataDir,{recursive:true,force:true}));
const {missionPlans}=await import("../src/migrations/040-mission-plans.js");
const {createMissionPlanStore,validateMissionPlan}=await import("../src/agent/mission-supervisor.js");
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

test("accepted evidence invalidated by a later blocker survives reopening and cannot dispatch dependents", async t=>{
 const {missionBoards}=await import("../src/migrations/039-mission-boards.js"),{createMissionBoards}=await import("../src/agent/mission-board.js");
 const dir=mkdtempSync(join(tmpdir(),"ollobu-supervisor-late-")),path=join(dir,"db");let db=new DatabaseSync(path),now=100;
 t.after(()=>{try{db.close();}catch{}rmSync(dir,{recursive:true,force:true});});
 db.exec("PRAGMA foreign_keys=ON; CREATE TABLE users(id TEXT PRIMARY KEY); CREATE TABLE bots(id TEXT PRIMARY KEY); INSERT INTO users VALUES('u'),('v'); INSERT INTO bots VALUES('lead'),('x'),('y'),('z'); CREATE TABLE bot_queue(id INTEGER PRIMARY KEY,bot_id TEXT,status TEXT)");
 missionBoards(db);missionPlans(db);
 let boards=createMissionBoards(db,()=>true,()=>now),s=createMissionPlanStore(db,()=>now);
 const lead={owner:"u",bot:"lead",generation:1},x={owner:"u",bot:"x",generation:1},y={owner:"u",bot:"y",generation:1};
 const m=boards.create(lead,"Qualification",[x,y,{owner:"u",bot:"z",generation:1}]);
 s.create(m.id,[{id:"a",bot:"x",message:"prepare",dependsOn:[]},{id:"b",bot:"y",message:"review",dependsOn:["a"]},{id:"c",bot:"z",message:"deliver",dependsOn:["b"]}],m.participants,m.participants[0]);
 const finish=(task:string,bot:string,qid:number)=>{assert.equal(s.claim(m.id,task),true);db.prepare("INSERT INTO bot_queue VALUES(?,?,'pending')").run(qid,bot);s.queued(m.id,task,qid);db.prepare("UPDATE bot_queue SET status='done' WHERE id=?").run(qid);};
 finish("a","x",1);now++;const first=boards.post(x,m.id,"first","result","[Task ID: a] fixture result",false);s.review(m.id,"a",first.seq,true);
 finish("b","y",2);now++;const second=boards.post(y,m.id,"second","result","[Task ID: b] reviewed",false);s.review(m.id,"b",second.seq,true);
 assert.deepEqual(s.ready(m.id).map(t=>t.id),["c"]);
 assert.throws(()=>boards.post({...x,owner:"v"},m.id,"fake","blocker","[Task ID: a] foreign",false));
 now++;boards.post(x,m.id,"late","blocker","[Task ID: a] fixture result invalid",false);
 db.close();db=new DatabaseSync(path);db.exec("PRAGMA foreign_keys=ON");boards=createMissionBoards(db,()=>true,()=>now);s=createMissionPlanStore(db,()=>now);
 assert.deepEqual(s.ready(m.id),[]);assert.equal(s.claim(m.id,"c"),false);assert.equal(s.status(m.id).tasks[0].state,"uncertain");assert.equal(s.status(m.id).tasks[1].state,"uncertain");
 // The old evidence must not be re-used. A new review can correct the record, never replay the old task.
 assert.throws(()=>s.review(m.id,"a",first.seq,true));now++;const corrected=boards.post(x,m.id,"corrected","result","[Task ID: a] corrected fixture",false);s.review(m.id,"a",corrected.seq,true);
 assert.deepEqual(s.ready(m.id),[]);assert.throws(()=>s.review(m.id,"b",second.seq,true));now++;const rechecked=boards.post(y,m.id,"rechecked","result","[Task ID: b] reviewed corrected fixture",false);s.review(m.id,"b",rechecked.seq,true);
 assert.deepEqual(s.ready(m.id).map(t=>t.id),["c"]);assert.equal(db.prepare("SELECT count(*) n FROM bot_queue").get()?.n,2);
});

test("already queued work is fenced before wake and completed plan no longer falsely allAccepted",t=>{
 const {db,s}=setup();t.after(()=>db.close());
 s.create("m",[{id:"a",bot:"x",message:"prepare",dependsOn:[]},{id:"b",bot:"y",message:"deliver",dependsOn:["a"]}],["lead","x","y"],"lead");
 s.claim("m","a");db.exec("INSERT INTO bot_queue VALUES(1,'x','pending')");s.queued("m","a",1);
 db.exec("UPDATE bot_queue SET status='done'; INSERT INTO ma03_entries VALUES(1,'m','x','result','[Task ID: a] first result',101)");s.review("m","a",1,true);
 assert.equal(s.claim("m","b"),true);db.exec("INSERT INTO bot_queue VALUES(2,'y','pending')");s.queued("m","b",2);
 assert.equal(s.dependenciesCurrent("m","b"),true);
 db.exec("INSERT INTO ma03_entries VALUES(2,'m','x','blocker','[Task ID: a] correction needed',102)");
 assert.equal(s.dependenciesCurrent("m","b"),false);assert.equal(s.linked("m","b","y",2),true);assert.equal(s.holdLinked("m","b","y",2),true);
 assert.equal(s.status("m").tasks[1].state,"uncertain");assert.equal(s.status("m").allAccepted,false);
});

test("completed plan detects a replacement result and permits explicit new review after queue pruning",t=>{
 const {db,s}=setup();t.after(()=>db.close());
 s.create("m",[tasks[0]],["lead","x"],"lead");s.claim("m","a");db.exec("INSERT INTO bot_queue VALUES(1,'x','pending')");s.queued("m","a",1);db.exec("UPDATE bot_queue SET status='done'; INSERT INTO ma03_entries VALUES(1,'m','x','result','[Task ID: a] first result',101)");s.review("m","a",1,true);
 assert.equal(s.status("m").allAccepted,true);db.exec("DELETE FROM bot_queue; INSERT INTO ma03_entries VALUES(2,'m','x','result','[Task ID: a] replacement result',102)");
 assert.equal(s.status("m").allAccepted,false);assert.equal(s.status("m").tasks[0].reviewStale,true);assert.throws(()=>s.review("m","a",1,true));
 assert.equal(s.review("m","a",2,true).state,"accepted");assert.equal(s.status("m").allAccepted,true);assert.equal(db.prepare("SELECT count(*) n FROM bot_queue").get()?.n,0);
});

test("ambiguous or marker-only later reports invalidate earlier evidence until reviewed",t=>{
 const {db,s}=setup();t.after(()=>db.close());
 s.create("m",[tasks[0],{...tasks[1],dependsOn:["a"]}],["lead","x","y"],"lead");
 s.claim("m","a");db.exec("INSERT INTO bot_queue VALUES(1,'x','pending')");s.queued("m","a",1);
 db.exec("UPDATE bot_queue SET status='done'; INSERT INTO ma03_entries VALUES(1,'m','x','result','[Task ID: a] first result',101)");
 s.review("m","a",1,true);assert.equal(s.dependenciesCurrent("m","b"),true);
 db.exec("INSERT INTO ma03_entries VALUES(2,'m','x','blocker','[Task ID: a] [Task ID: b]',102)");
 assert.equal(s.dependenciesCurrent("m","b"),false);assert.equal(s.claim("m","b"),false);
 assert.throws(()=>s.review("m","a",2,true));
 db.exec("INSERT INTO ma03_entries VALUES(3,'m','x','result','[Task ID: a] rechecked',103)");
 s.review("m","a",3,true);assert.equal(s.dependenciesCurrent("m","b"),true);
});

test("critical path takes the shared worker before a leaf, then remains exclusive",t=>{
 const {db,s}=setup();t.after(()=>db.close());
 const plan=[
  {id:"leaf",bot:"x",message:"short",dependsOn:[]},
  {id:"start",bot:"x",message:"long",dependsOn:[]},
  {id:"mid",bot:"y",message:"check",dependsOn:["start"]},
  {id:"end",bot:"z",message:"finish",dependsOn:["mid"]},
 ];
 s.create("m",plan,["lead","x","y","z"],"lead");
 assert.deepEqual(s.ready("m").map(x=>x.id),["start"]);
 assert.equal(s.claim("m","leaf"),false);
 assert.equal(s.claim("m","start"),true);
 assert.deepEqual(s.ready("m"),[]);
 assert.equal(s.claim("m","mid"),false);
});

test("critical branch is not lost behind the eight-worker window",t=>{
 const {db,s}=setup();t.after(()=>db.close());
 const roots=Array.from({length:10},(_,i)=>({id:"r"+i,bot:"bot"+i,message:"run",dependsOn:[] as string[]}));
 s.create("m",[...roots,{id:"last",bot:"bot0",message:"finish",dependsOn:["r9"]}],roots.map(r=>r.bot),"lead");
 assert.deepEqual(s.ready("m").map(r=>r.id),["r9","r0","r1","r2","r3","r4","r5","r6"]);
});
