import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {mkdtempSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {test} from "node:test";

const dir=()=>mkdtempSync(join(tmpdir(),"ollobu-routine-wait-"));
function life(data:string,mode:string,scenario:string,...args:string[]){
 const p=spawnSync(process.execPath,["--import","tsx","test/fixtures/wf-routine-wait-child.ts",mode,scenario,...args],
  {env:{...process.env,DATA_DIR:data},encoding:"utf8",timeout:60_000});
 assert.equal(p.status,0,p.stderr.slice(-800));
 const line=p.stdout.split("\n").find(x=>x.startsWith("RESULT "));assert(line,p.stderr.slice(-500));
 return JSON.parse(line.slice(7));
}
function args(a:any){return[a.owner,a.parent,a.child,a.approval,a.nativeRun];}
test("native workflow waits across restart, survives retention, then emits one success and one chained routine only",()=>{
 const data=dir(),a=life(data,"setup","approve");
 assert.equal(a.parentStatus,"running","waiting is not a successful native routine");
 assert.equal(a.successEvents,0);assert.equal(a.childDone,0);assert.equal(a.activeAfterWait,true);assert.equal(a.retained,true);
 const b=life(data,"approve","approve",...args(a));
 assert.equal(b.parentStatus,"done");assert.equal(b.successEvents,1);assert.equal(b.failureEvents,0);assert.equal(b.childDone,1);
 const c=life(data,"check","approve",...args(a));
 assert.equal(c.parentStatus,"done");assert.equal(c.successEvents,0);assert.equal(c.childDone,1);
});
test("native refusal ends in error once, no success or chained run or automatic retry",()=>{
 const data=dir(),a=life(data,"setup","refuse");
 assert.equal(a.parentStatus,"running");assert.equal(a.childDone,0);
 const b=life(data,"refuse","refuse",...args(a));assert.equal(b.parentStatus,"error");
 assert.equal(b.successEvents,0);assert.equal(b.failureEvents,1);assert.equal(b.childDone,0);assert.equal(b.retry,null);
 const c=life(data,"check","refuse",...args(a));assert.equal(c.failureEvents,0);assert.equal(c.childDone,0);
});
test("native expired gate reconciles without UI or approval callback and never reports success",()=>{
 const data=dir(),a=life(data,"setup","expire");
 assert.equal(a.parentStatus,"running");assert.equal(a.childDone,0);
 const b=life(data,"expire","expire",...args(a));assert.equal(b.parentStatus,"error");
 assert.equal(b.successEvents,0);assert.equal(b.failureEvents,1);assert.equal(b.childDone,0);assert.equal(b.retry,null);
});

test("a foreign workflow receipt cannot complete another account's native run",()=>{
 const data=dir(),a=life(data,"setup","foreign");
 assert.equal(a.parentStatus,"running");assert.equal(a.childDone,0);
 const b=life(data,"foreign","foreign",...args(a));
 assert.equal(b.parentStatus,"running");assert.equal(b.successEvents,0);assert.equal(b.childDone,0);
 const c=life(data,"approve","foreign",...args(a));
 assert.equal(c.parentStatus,"done");assert.equal(c.successEvents,1);assert.equal(c.childDone,1);
});
