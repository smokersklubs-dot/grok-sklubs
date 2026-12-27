import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {mkdtempSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {test} from "node:test";

const dir=()=>mkdtempSync(join(tmpdir(),"ollobu-terminal-outbox-"));
function life(data:string,mode:string,scenario:string,exit=0){
 const p=spawnSync(process.execPath,["--import","tsx","test/fixtures/wf-terminal-outbox-child.ts",mode,scenario],
 {env:{...process.env,DATA_DIR:data},encoding:"utf8",timeout:60_000});
 assert.equal(p.status,exit,p.stderr.slice(-800));
 if(exit)return;
 const line=p.stdout.split("\n").find(x=>x.startsWith("RESULT "));assert(line,p.stderr.slice(-500));
 return JSON.parse(line.slice(7));
}
test("process exits after native terminal commit before listeners: durable pending targets recover exactly once",()=>{
 const data=dir();life(data,"boundary","normal",77);
 const before=life(data,"inspect","normal");
 assert.equal(before.status,"done");assert.equal(before.eventReceipts,1);assert.equal(before.childDone,0);assert.equal(before.triggerFired,0);
 assert.deepEqual(before.states.map((r:any)=>r.state),["pending","pending","pending"]);
 const after=life(data,"dispatch","normal");
 assert.equal(after.events,1);assert.equal(after.childDone,1);assert.equal(after.triggerFired,1);
 assert.deepEqual(after.states.map((r:any)=>r.state),["admitted","admitted","admitted"]);
 const again=life(data,"dispatch","normal");assert.equal(again.events,0);assert.equal(again.childDone,1);assert.equal(again.triggerFired,1);
});
test("process exits after downstream claim: uncertainty is explicit and that action is not replayed",()=>{
 const data=dir();life(data,"boundary","claimed",77);life(data,"claim","claimed",78);
 const after=life(data,"dispatch","claimed");
 assert.equal(after.childDone,0);assert.equal(after.triggerFired,1);
 assert.equal(after.states.find((r:any)=>r.kind==="chain")?.state,"uncertain");
 const again=life(data,"dispatch","claimed");assert.equal(again.childDone,0);assert.equal(again.triggerFired,1);
 assert.deepEqual(again.states,after.states);
});
test("disabled targets at recovery are cancelled; original terminal receipt remains",()=>{
 const data=dir();life(data,"boundary","disabled",77);
 const after=life(data,"edit","disabled");
 assert.equal(after.childDone,0);assert.equal(after.triggerFired,0);assert.equal(after.eventReceipts,1);
 assert.equal(after.states.find((r:any)=>r.kind==="chain")?.state,"cancelled");
 assert.equal(after.states.find((r:any)=>r.kind==="trigger")?.state,"cancelled");
});

test("changed target instructions after terminal commit cannot receive the old approval",()=>{
 const data=dir();life(data,"boundary","changed",77);
 const after=life(data,"changed","changed");
 assert.equal(after.status,"done");assert.equal(after.childDone,0);assert.equal(after.triggerFired,0);
 assert.equal(after.states.find((r:any)=>r.kind==="chain")?.state,"cancelled");
 assert.equal(after.states.find((r:any)=>r.kind==="trigger")?.state,"cancelled");
});
test("a terminal event whose original native run state no longer matches is cancelled",()=>{
 const data=dir();life(data,"boundary","source",77);
 const after=life(data,"wrong-source","source");
 assert.equal(after.childDone,0);assert.equal(after.triggerFired,0);assert.equal(after.events,0);
 assert.deepEqual(after.states.map((r:any)=>r.state),["cancelled","cancelled","cancelled"]);
});
